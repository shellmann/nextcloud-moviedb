// Playwright fixtures for the MovieDB e2e tests.
//
//   test('…', async ({ admin, as, library }) => { … })
//
// - `as(user)` opens a page in the user's own browser context (stored session)
//   with an API client; sessions are cached per test and closed afterwards.
// - `library` creates a fresh library owned by admin, makes it the active one
//   for every page opened afterwards, and deletes it after the test. Tests do
//   not depend on each other or on the order they run in.
import AxeBuilder from '@axe-core/playwright'
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test'
import { authFile, basicAuth, type UserName } from './env'

const APP = '/index.php/apps/moviedb'
const LIBRARY_KEY = 'moviedb_activeLibraryId'

export class Api {
	private token: string | null = null

	/**
	 * `basicAuth`: the request context authenticates with basic auth (no session cookie, no CSRF
	 * token). Preferred: a cookie session is locked by PHP while the user's page has a request
	 * open, which once blocked a call for 15 minutes.
	 */
	constructor(readonly request: APIRequestContext, private readonly basicAuth = false) {}

	private async headers(): Promise<Record<string, string>> {
		if (this.basicAuth) return { 'OCS-APIREQUEST': 'true', Accept: 'application/json' }
		if (this.token === null) {
			const res = await this.request.get('/index.php/csrftoken')
			expect(res.ok(), 'csrftoken').toBeTruthy()
			this.token = (await res.json()).token as string
		}
		return { requesttoken: this.token, 'OCS-APIREQUEST': 'true', Accept: 'application/json' }
	}

	/** Calls the MovieDB API; fails the test on an unexpected status. */
	async call<T = any>(method: string, path: string, data?: unknown, expected?: number): Promise<T> {
		const res = await this.request.fetch(`${APP}/api${path}`, { method, data, headers: await this.headers() })
		const body = await res.text()
		if (expected !== undefined) {
			expect(res.status(), `${method} ${path}: ${body}`).toBe(expected)
		} else {
			expect(res.ok(), `${method} ${path} → ${res.status()}: ${body}`).toBeTruthy()
		}
		return body ? JSON.parse(body) : (undefined as T)
	}

	/** Calls the API and returns only the HTTP status (for permission checks). */
	async status(method: string, path: string, data?: unknown): Promise<number> {
		const res = await this.request.fetch(`${APP}/api${path}`, { method, data, headers: await this.headers() })
		return res.status()
	}

	async libraries(): Promise<any[]> {
		return (await this.get('/libraries')).libraries
	}

	get = <T = any>(path: string) => this.call<T>('GET', path)
	post = <T = any>(path: string, data?: unknown) => this.call<T>('POST', path, data)
	put = <T = any>(path: string, data?: unknown) => this.call<T>('PUT', path, data)
	del = <T = any>(path: string, data?: unknown) => this.call<T>('DELETE', path, data)

	async createLibrary(name: string): Promise<number> {
		return (await this.post('/libraries', { name })).library.id
	}

	async addMember(libraryId: number, userId: string, canEdit: boolean): Promise<void> {
		await this.post(`/libraries/${libraryId}/members`, { userId, canEdit })
	}

	async addMovie(libraryId: number, movie: Record<string, unknown>): Promise<any> {
		return (await this.post('/movies', { libraryId, ...movie })).movie
	}

	async addWatchlist(libraryId: number, item: Record<string, unknown>): Promise<any> {
		return (await this.post('/watchlist', { libraryId, ...item })).item
	}

	async addSeries(libraryId: number, series: Record<string, unknown>): Promise<any> {
		return (await this.post('/series', { libraryId, ...series })).series
	}

	async settings(): Promise<any> {
		return this.get('/settings')
	}
}

export type Session = { user: UserName; page: Page; api: Api }

/**
 * Opens the app at a hash route (e.g. '/movies') and waits for the navigation. Within an
 * open app this is a hash change and keeps the stores; `reload` forces a fresh page load.
 */
export async function openApp(page: Page, route = '/', { reload = false } = {}): Promise<void> {
	await page.goto(`${APP}/#${route}`)
	if (reload) await page.reload()
	await expect(page.getByRole('link', { name: 'Dashboard' }).first()).toBeVisible()
}

/** Makes `libraryId` the active library for every later page load in this page's context. */
export async function useLibrary(page: Page, libraryId: number | null): Promise<void> {
	await page.context().addInitScript(([key, id]) => {
		if (id === null) {
			window.localStorage.removeItem(key as string)
		} else {
			window.localStorage.setItem(key as string, String(id))
		}
	}, [LIBRARY_KEY, libraryId])
}

/**
 * WCAG 2.2 AA scan of the app content (the Nextcloud shell is not ours to fix).
 * `known` lists rule ids of open, recorded bugs (see KNOWN_BUGS.md in tests/e2e); every
 * other violation fails the test.
 */
export async function expectNoAxeViolations(page: Page, { include = '#content-vue', known = [] as string[] } = {}): Promise<void> {
	// Dialogs fade in: colours measured mid-animation give false contrast failures.
	// Only finite animations (a loading spinner runs forever), and never longer than 2 s.
	await page.evaluate(() => Promise.race([
		Promise.all(document.getAnimations()
			.filter((a) => a.effect?.getComputedTiming().iterations !== Infinity)
			.map((a) => a.finished.catch(() => undefined))),
		new Promise((resolve) => setTimeout(resolve, 2000)),
	]))
	await page.waitForTimeout(300)
	const results = await new AxeBuilder({ page })
		.include(include)
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze()
	const summary = results.violations
		.filter((v) => !known.includes(v.id))
		.map((v) => `${v.id} (${v.impact}): ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`)
	expect(summary, 'axe violations').toEqual([])
}

type Fixtures = {
	instance: string
	as: (user: UserName) => Promise<Session>
	admin: Session
	library: { id: number; name: string }
}

export const test = base.extend<Fixtures>({
	instance: async ({}, use, testInfo) => {
		await use(testInfo.project.metadata.instance as string)
	},

	as: async ({ browser, playwright, instance, baseURL }, use) => {
		const sessions = new Map<UserName, Session>()
		const requests: APIRequestContext[] = []
		await use(async (user) => {
			const cached = sessions.get(user)
			if (cached) return cached
			const context = await browser.newContext({ storageState: authFile(instance, user), baseURL })
			const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: basicAuth(user) } })
			requests.push(request)
			const session = { user, page: await context.newPage(), api: new Api(request, true) }
			sessions.set(user, session)
			return session
		})
		// Never let a stuck request turn the teardown into a long hang.
		const capped = (p: Promise<unknown>) => Promise.race([p, new Promise((resolve) => setTimeout(resolve, 15_000))])
		for (const s of sessions.values()) await capped(s.page.context().close())
		for (const r of requests) await capped(r.dispose())
	},

	admin: async ({ as }, use) => {
		await use(await as('admin'))
	},

	library: async ({ admin }, use, testInfo) => {
		// Short names: long option texts get split by the select's word wrapping.
		const name = `E2E ${testInfo.workerIndex}-${Date.now().toString(36)}`
		const id = await admin.api.createLibrary(name)
		await useLibrary(admin.page, id)
		await use({ id, name })
		await admin.api.call('DELETE', `/libraries/${id}`).catch(() => undefined)
	},
})

export { expect }
