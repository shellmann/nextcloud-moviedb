// Flows 39–42 (#138): tick several TMDB results and add them together on Add Movie, Add TV Show
// and Add to Watchlist. Every flow needs the TMDB key of the stack.
import { expect, expectNoAxeViolations, openApp, test } from '../helpers/fixtures'
import { hasTmdbKey, sql } from '../helpers/env'
import { INCEPTION, SHOWS, seedBasics } from '../helpers/seed'
import type { Page } from '@playwright/test'

test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
test.setTimeout(150_000) // a show import fetches every season from TMDB

const MATRIX = 603
const MATRIX_RELOADED = 604

async function search(page: Page, label: string, query: string): Promise<void> {
	const main = page.getByRole('main')
	await main.getByRole('textbox', { name: label }).fill(query)
	await main.getByRole('button', { name: 'Search' }).click()
}

/** The checkbox of one result; the release year tells remakes and namesakes apart. */
const tick = (page: Page, title: string, year?: string) => {
	let cell = page.getByRole('main').locator('.result-cell').filter({ has: page.getByRole('checkbox', { name: `Select ${title}`, exact: true }) })
	if (year) cell = cell.filter({ hasText: year })
	return cell.first().getByRole('checkbox')
}

test('the search results show two covers side by side on a phone', async ({ admin }) => {
	const { page } = admin
	for (const [route, label, query] of [['/movies/add', 'Movie title', 'Matrix'], ['/tv/add', 'TV show title', 'Dark']] as const) {
		for (const width of [320, 360, 412]) {
			await page.setViewportSize({ width, height: 800 })
			await openApp(page, route, { reload: true })
			await search(page, label, query)
			const cells = page.getByRole('main').locator('.result-cell')
			await expect(cells.nth(2)).toBeVisible()
			const [first, second, third] = [await cells.nth(0).boundingBox(), await cells.nth(1).boundingBox(), await cells.nth(2).boundingBox()]
			expect(second!.y, `${route} at ${width}px`).toBe(first!.y)
			expect(second!.x).toBeGreaterThan(first!.x)
			expect(third!.y).toBeGreaterThan(first!.y)
			expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
		}
	}
	await expectNoAxeViolations(page)
})

test('flow 39: add several movies at once, the selection survives a second search', async ({ admin, library, instance }) => {
	const { page } = admin
	await openApp(page, '/movies/add')
	const main = page.getByRole('main')

	await search(page, 'Movie title', 'The Matrix')
	await tick(page, 'Matrix', '1999').check()
	await search(page, 'Movie title', 'Matrix Reloaded')
	await tick(page, 'Matrix Reloaded', '2003').check()
	await search(page, 'Movie title', 'Inception')
	await tick(page, 'Inception', '2010').check()
	await expect(main.getByText('3 selected')).toBeVisible()
	await expectNoAxeViolations(page)

	await expect(main.getByRole('checkbox', { name: 'Leave the watch date empty' })).toBeChecked()
	await main.getByRole('button', { name: 'Add selected' }).click()
	await expect(page).toHaveURL(/#\/movies$/)

	const movies = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	expect(movies.map((m: any) => m.tmdbId).sort((a: number, b: number) => a - b)).toEqual([MATRIX, MATRIX_RELOADED, INCEPTION.tmdbId].sort((a, b) => a - b))
	// No watch date: adding does not say the title was watched
	for (const m of movies) expect(Number(sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_movie_watches WHERE movie_id = ${m.id} AND watched_at IS NOT NULL`)[0].n), m.title).toBe(0)
})

test('flow 40: add several TV shows at once', async ({ admin, library }) => {
	const { page } = admin
	await openApp(page, '/tv/add')
	const main = page.getByRole('main')

	await search(page, 'TV show title', 'Chernobyl')
	await tick(page, 'Chernobyl').check()
	await search(page, 'TV show title', 'Dark')
	await tick(page, 'Dark').check()
	await expect(main.getByText('2 selected')).toBeVisible()

	await main.getByRole('button', { name: 'Add selected' }).click()
	await expect(page).toHaveURL(/#\/tv$/, { timeout: 120_000 })

	const shows = (await admin.api.get(`/series?libraryId=${library.id}`)).series
	expect(shows.map((s: any) => s.tmdbId).sort((a: number, b: number) => a - b)).toEqual([SHOWS.dark, SHOWS.chernobyl].sort((a, b) => a - b))
	// Episodes were fetched for both, nothing is ticked off
	for (const s of shows) expect(s.totalEpisodes ?? s.numberOfEpisodes, s.title).toBeGreaterThan(0)
})

test('flow 41: add movies and shows to the watchlist together', async ({ admin, library }) => {
	const { page } = admin
	await openApp(page, '/watchlist/add')
	const main = page.getByRole('main')

	await search(page, 'Movie title', 'Inception')
	await tick(page, 'Inception').check()
	await main.getByText('TV Shows', { exact: true }).click()
	await search(page, 'TV show title', 'Chernobyl')
	await tick(page, 'Chernobyl').check()
	await expect(main.getByText('2 selected')).toBeVisible()
	// The watchlist has no watch date
	await expect(main.getByRole('checkbox', { name: 'Leave the watch date empty' })).toHaveCount(0)

	await main.getByRole('button', { name: 'Add selected' }).click()
	await expect(page).toHaveURL(/#\/watchlist$/)

	const items = (await admin.api.get(`/watchlist?libraryId=${library.id}`)).items
	const byTmdb = Object.fromEntries(items.map((i: any) => [i.tmdbId, i.mediaType]))
	expect(byTmdb).toEqual({ [INCEPTION.tmdbId]: 'movie', [SHOWS.chernobyl]: 'series' })
})

test('flow 42: a title that is already in the library is reported, the others are added', async ({ admin, library }) => {
	await seedBasics(admin.api, library.id) // Inception is in the library
	const { page } = admin
	await openApp(page, '/movies/add')
	const main = page.getByRole('main')

	await search(page, 'Movie title', 'The Matrix')
	await tick(page, 'Matrix', '1999').check()
	await search(page, 'Movie title', 'Inception')
	await tick(page, 'Inception', '2010').check()
	await main.getByRole('button', { name: 'Add selected' }).click()

	await expect(page.getByText('Already there: Inception')).toBeVisible()
	await expect(page).toHaveURL(/#\/movies$/)
	const movies = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	expect(movies.filter((m: any) => m.tmdbId === INCEPTION.tmdbId)).toHaveLength(1)
	expect(movies.map((m: any) => m.tmdbId)).toContain(MATRIX)
})

test('flow 43: Back to Search keeps the query, the results and the ticks', async ({ admin }) => {
	const { page } = admin
	await openApp(page, '/movies/add')
	const main = page.getByRole('main')

	await search(page, 'Movie title', 'Matrix Reloaded')
	await tick(page, 'Matrix Reloaded', '2003').check()
	// Open the details of another result, then go back
	await main.locator('.result-info').filter({ hasText: 'Matrix Reloaded' }).first().click()
	await expect(main.getByRole('button', { name: 'Back to Search' })).toBeVisible()
	// The focus moves to the details, not on the hidden result
	await expect(main.getByRole('button', { name: 'Back to Search' })).toBeFocused()
	await main.getByRole('button', { name: 'Back to Search' }).click()
	await expect(main.getByRole('textbox', { name: 'Movie title' })).toBeFocused()

	await expect(main.getByRole('textbox', { name: 'Movie title' })).toHaveValue('Matrix Reloaded')
	await expect(tick(page, 'Matrix Reloaded', '2003')).toBeChecked()
	await expect(main.getByText('1 selected')).toBeVisible()
})

test('flow 44: Back to Search keeps the query and the ticks on Add TV Show', async ({ admin }) => {
	const { page } = admin
	await openApp(page, '/tv/add')
	const main = page.getByRole('main')

	await search(page, 'TV show title', 'Chernobyl')
	await tick(page, 'Chernobyl').check()
	await main.locator('.result-info').filter({ hasText: 'Chernobyl' }).first().click()
	await expect(main.getByRole('button', { name: 'Back to Search' })).toBeFocused()
	await main.getByRole('button', { name: 'Back to Search' }).click()
	await expect(main.getByRole('textbox', { name: 'TV show title' })).toBeFocused()

	await expect(main.getByRole('textbox', { name: 'TV show title' })).toHaveValue('Chernobyl')
	await expect(tick(page, 'Chernobyl')).toBeChecked()
	await expect(main.getByText('1 selected')).toBeVisible()
})

test('flow 45: Back to Search keeps the query, the type and the ticks on Add to Watchlist', async ({ admin }) => {
	const { page } = admin
	await openApp(page, '/watchlist/add')
	const main = page.getByRole('main')

	await main.getByText('TV Shows', { exact: true }).click()
	await search(page, 'TV show title', 'Chernobyl')
	await tick(page, 'Chernobyl').check()
	await main.locator('.result-info').filter({ hasText: 'Chernobyl' }).first().click()
	await expect(main.getByRole('button', { name: 'Back to Search' })).toBeFocused()
	await main.getByRole('button', { name: 'Back to Search' }).click()
	await expect(main.getByRole('textbox', { name: 'TV show title' })).toBeFocused()

	await expect(main.getByRole('textbox', { name: 'TV show title' })).toHaveValue('Chernobyl')
	await expect(tick(page, 'Chernobyl')).toBeChecked()
	await expect(main.getByText('1 selected')).toBeVisible()
})
