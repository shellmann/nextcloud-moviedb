// Accessibility sweep (WCAG 2.2 AA is a release requirement): axe on every main view in light and
// dark mode, plus keyboard checks that the flows don't cover.
import { expect, expectNoAxeViolations, type KnownViolation, openApp, test } from '../helpers/fixtures'
import { seedBasics } from '../helpers/seed'

// Rules of open, recorded bugs (KNOWN_BUGS.md); everything else fails.
const KNOWN: Record<string, KnownViolation[]> = {}

for (const scheme of ['light', 'dark'] as const) {
	test(`axe on every main view (${scheme})`, async ({ admin, library }) => {
		test.setTimeout(240_000) // twelve views, each scanned after the network settles
		const { inception } = await seedBasics(admin.api, library.id)
		const { page } = admin
		await page.emulateMedia({ colorScheme: scheme })
		for (const route of ['/', '/movies', `/movies/${inception.id}`, '/movies/add', '/tv', '/tv/add', '/watchlist', '/watchlist/add', '/import', '/quiz', '/libraries', '/settings']) {
			await test.step(route, async () => {
				await openApp(page, route)
				await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible()
				await page.waitForLoadState('networkidle')
				await expectNoAxeViolations(page, { known: KNOWN[route] ?? [] })
			})
		}
	})
}

// The wiki (flow 38) says title, then heart; the tiles put the heart first in the DOM, so Tab goes heart → title.
test('keyboard: Tab moves from the tile heart to its title; Enter toggles; focus is visible', async ({ admin, library }) => {
	await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/movies')
	const main = page.getByRole('main')
	const title = main.getByRole('button', { name: 'Inception', exact: true })
	const heart = main.getByRole('button', { name: 'Favorite: Inception' })
	await heart.focus()
	await page.keyboard.press('Tab')
	await expect(title).toBeFocused()
	await page.keyboard.press('Shift+Tab')
	await expect(heart).toBeFocused()
	const pressed = await heart.getAttribute('aria-pressed')
	// Wait for the save, too: on SQLite it can lock the database while the library is deleted after the test.
	const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/movies/'))
	await page.keyboard.press('Enter')
	await expect(heart).not.toHaveAttribute('aria-pressed', pressed ?? '')
	await saved
	// The focus ring is drawn on the tile or the heart's circle: something around the heart has an outline or box-shadow.
	const ring = await heart.evaluate((el) => {
		for (let node: Element | null = el; node; node = node.parentElement) {
			for (const target of [node, node.querySelector('.favorite-circle')]) {
				if (!target) continue
				const s = getComputedStyle(target)
				if ((s.outlineStyle !== 'none' && s.outlineWidth !== '0px') || s.boxShadow !== 'none') return true
			}
			if (node.tagName === 'MAIN') break
		}
		return false
	})
	expect(ring, 'visible focus indicator').toBe(true)
})

test('keyboard: the app navigation is reachable and in order', async ({ admin }) => {
	const { page } = admin
	await openApp(page, '/')
	// NC 33 marks its header app menu as a navigation too: scope to the app's own.
	const appNav = page.locator('#app-navigation-vue')
	const nav = appNav.getByRole('link')
	await expect(nav).toHaveText(['Dashboard', 'Movies', 'TV Shows', 'Watchlist', 'Quiz', 'Libraries', 'Settings'].map((t) => new RegExp(`^${t}`)))
	await nav.first().focus()
	for (const name of ['Movies', 'TV Shows']) {
		await page.keyboard.press('Tab')
		await expect(appNav.getByRole('link', { name })).toBeFocused()
	}
	await page.keyboard.press('Enter')
	await expect(page).toHaveURL(/#\/tv$/)
})
