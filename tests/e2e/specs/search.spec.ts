// Flows 51–53: MovieDB in Nextcloud's search and GET /api/watched/{date}
// (wiki: nextcloud-moviedb-test-flows.md).
import type { BrowserContext, Page } from '@playwright/test'
import { expect, openApp, test, useLibrary, type Api } from '../helpers/fixtures'
import { hasTmdbKey } from '../helpers/env'
import { importSeries, SHOWS } from '../helpers/seed'

// A 1×1 PNG stands in for TMDB: the browser still applies the content security policy
// before the request is made, which is what the poster check is about.
const PIXEL = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

const fakeTmdbImages = (context: BrowserContext) =>
	context.route('https://image.tmdb.org/**', (route) => route.fulfill({ contentType: 'image/png', body: PIXEL }))

/** A word no other test or leftover uses. */
const uniqueWord = () => `Zq${Date.now().toString(36)}`

async function search(api: Api, term: string): Promise<any[]> {
	const res = await api.request.get(`/ocs/v2.php/search/providers/moviedb/search?term=${encodeURIComponent(term)}&limit=25&format=json`,
		{ headers: { 'OCS-APIREQUEST': 'true', Accept: 'application/json' } })
	expect(res.status()).toBe(200)
	return (await res.json()).ocs.data.entries
}

/** One title of each kind, all containing `word`. */
async function seed(api: Api, libraryId: number, word: string) {
	const movie = await api.addMovie(libraryId, { title: `${word} Movie`, releaseYear: 1999, posterPath: '/e2e-poster.jpg' })
	const plain = await api.addMovie(libraryId, { title: `${word} Plain`, releaseYear: 2001 })
	const show = await api.addSeries(libraryId, { title: `${word} Show` })
	const entry = await api.addWatchlist(libraryId, { title: `${word} Wish`, releaseDate: '2027-05-01' })
	return { movie, plain, show, entry }
}

/**
 * Types the term into Nextcloud's search. NC 35 has a field in the header, NC 33 and 34
 * a button there that opens a dialog with the field.
 */
async function searchInHeader(page: Page, term: string): Promise<void> {
	const header = page.getByRole('banner')
	const inHeader = header.getByRole('combobox', { name: /Apps, files/ })
	const button = header.getByRole('button', { name: /^(Unified search|Search apps, files)/ })
	await expect(inHeader.or(button)).toBeVisible()
	if (await button.isVisible()) {
		await button.click()
		await page.getByRole('dialog').getByRole('textbox').first().fill(term)
	} else {
		await inHeader.click()
		await inHeader.fill(term)
	}
}

test('flow 51: the search finds every kind of title, with posters, and opens it', async ({ admin, library }) => {
	const word = uniqueWord()
	const { movie, plain, show, entry } = await seed(admin.api, library.id, word)

	// The library is named only when there is more than one. Asked first: loading the
	// list creates the Personal library of a user who has never opened the app.
	const named = (await admin.api.libraries()).length > 1 ? ` · ${library.name}` : ''
	const entries = await search(admin.api, word)
	expect(entries.map((e) => e.title)).toEqual([`${word} Movie`, `${word} Show`, `${word} Wish`, `${word} Plain`])
	expect(entries[0].subline).toBe(`Movie · 1999${named}`)
	expect(entries.map((e) => e.thumbnailUrl)).toEqual(['https://image.tmdb.org/t/p/w92/e2e-poster.jpg', '', '', ''])
	expect(entries.map((e) => e.resourceUrl.replace(/^.*\/apps\/moviedb\//, ''))).toEqual([
		`?found=movie-${movie.id}#/movies/${movie.id}?library=${library.id}`,
		`?found=tv-${show.id}#/tv/${show.id}?library=${library.id}`,
		`?found=watchlist-${entry.id}#/watchlist?library=${library.id}&item=${entry.id}`,
		`?found=movie-${plain.id}#/movies/${plain.id}?library=${library.id}`,
	])

	// From another app: the poster gets past the content security policy, the link opens the title.
	const { page } = admin
	await fakeTmdbImages(page.context())
	await useLibrary(page, null)
	await page.goto('/index.php/apps/files')
	await searchInHeader(page, word)
	const poster = page.locator('img[src*="image.tmdb.org"]').first()
	await expect(poster).toBeVisible()
	await expect.poll(() => poster.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0)
	await page.getByRole('link', { name: new RegExp(`${word} Movie`) }).click()
	await expect(page.getByRole('heading', { name: `${word} Movie`, level: 2 })).toBeVisible()

	// From inside MovieDB: the page changes and the search closes.
	await searchInHeader(page, word)
	await page.getByRole('link', { name: new RegExp(`${word} Show`) }).click()
	await expect(page.getByRole('heading', { name: `${word} Show`, level: 2 })).toBeVisible()
	await expect(page.getByRole('link', { name: new RegExp(`${word} Movie`) })).toBeHidden()

	// The marker that made the page load is gone from the address.
	await expect(page).not.toHaveURL(/found=/)

	// The same result once more: the search closes again.
	await searchInHeader(page, word)
	await page.getByRole('link', { name: new RegExp(`${word} Show`) }).click()
	await expect(page.getByRole('heading', { name: `${word} Show`, level: 2 })).toBeVisible()
	await expect(page.getByRole('link', { name: new RegExp(`${word} Movie`) })).toBeHidden()
})

test('flow 52: the search shows shared libraries to their members only', async ({ admin, as, library }) => {
	const word = uniqueWord()
	await admin.api.addMovie(library.id, { title: `${word} Movie` })
	await admin.api.addMember(library.id, 'alice', false)

	const alice = await as('alice')
	const bob = await as('bob')
	expect((await search(alice.api, word)).map((e) => e.title)).toEqual([`${word} Movie`])
	expect(await search(bob.api, word)).toEqual([])
})

test('flow 53: what a user watched on a day', async ({ admin, as, library, request }) => {
	// A day no other test uses: the answer covers all libraries of the user.
	const day = '2019-03-07'
	const movie = await admin.api.addMovie(library.id, { title: 'Watched Day Movie', dateWatched: day, rating: 8 })
	await admin.api.addMember(library.id, 'alice', false)

	expect((await admin.api.get(`/watched/${day}`)).watched).toEqual([
		{ type: 'movie', id: movie.id, libraryId: library.id, title: 'Watched Day Movie', rating: 8, episodes: [] },
	])
	expect((await admin.api.get('/watched/2019-03-06')).watched).toEqual([])
	// Watching is personal, also in a shared library.
	const alice = await as('alice')
	expect((await alice.api.get(`/watched/${day}`)).watched).toEqual([])

	expect(await admin.api.status('GET', '/watched/2019-02-30')).toBe(400)
	expect((await request.get(`/index.php/apps/moviedb/api/watched/${day}`, { headers: { 'OCS-APIREQUEST': 'true' } })).status()).toBe(401)

	// A logged-in request needs the header, as everywhere in the API (CSRF protection).
	expect((await admin.api.request.get(`/index.php/apps/moviedb/api/watched/${day}`)).status()).toBe(412)

	// Episodes come from TMDB.
	if (hasTmdbKey()) {
		const show = await importSeries(admin.api, library.id, SHOWS.chernobyl)
		await admin.api.post(`/series/${show.id}/seasons/1/watched`, { libraryId: library.id, watched: true, watchedAt: day })
		const watched = (await admin.api.get(`/watched/${day}`)).watched
		expect(watched.map((w: any) => w.type)).toEqual(['movie', 'series'])
		expect(watched[1].episodes).toEqual([1, 2, 3, 4, 5].map((episode) => ({ season: 1, episode })))
	}
})

test('flow 54: the search ignores the case of umlauts and accents, on every database', async ({ admin, library }) => {
	const word = uniqueWord()
	await admin.api.addMovie(library.id, { title: `${word} MÄDCHEN` })
	await admin.api.addSeries(library.id, { title: `${word} Über Élise` })
	await admin.api.addWatchlist(library.id, { title: `${word} ÖL` })

	const titles = async (term: string) => (await search(admin.api, `${word} ${term}`)).map((e) => e.title)
	expect(await titles('mäd')).toEqual([`${word} MÄDCHEN`])
	expect(await titles('über él')).toEqual([`${word} Über Élise`])
	expect(await titles('öl')).toEqual([`${word} ÖL`])
})

test('flow 55: the lists ignore the case of umlauts too, with matching counts and pages', async ({ admin, library }) => {
	const api = admin.api
	await api.addMovie(library.id, { title: 'MÄDCHEN' })
	await api.addMovie(library.id, { title: 'Mädchenjahre' })
	await api.addMovie(library.id, { title: 'Something else' })
	await api.addSeries(library.id, { title: 'ÜBER Uns' })
	await api.addWatchlist(library.id, { title: 'ÖL' })

	const list = (path: string, term: string, extra = '') =>
		api.get(`/${path}?libraryId=${library.id}&search=${encodeURIComponent(term)}${extra}`)

	const second = await list('movies', 'mäd', '&limit=1&page=2&sort=title&dir=ASC')
	expect([second.total, second.totalPages, second.movies.length]).toEqual([2, 2, 1])
	expect((await list('movies', 'mäd')).movies.map((m: any) => m.title).sort()).toEqual(['MÄDCHEN', 'Mädchenjahre'])
	expect((await list('series', 'über')).series.map((s: any) => s.title)).toEqual(['ÜBER Uns'])
	const wishes = await list('watchlist', 'öl')
	expect([wishes.items.map((i: any) => i.title), wishes.total, wishes.totalUnfiltered]).toEqual([['ÖL'], 1, 1])
	// (Not "ñ" alone: MariaDB's collation takes it for an "n".)
	expect((await list('movies', 'qqñ')).total).toBe(0)

	// And on the page itself.
	const { page } = admin
	await openApp(page, '/movies')
	await page.getByRole('main').getByRole('textbox', { name: 'Search' }).fill('mäd')
	const titles = page.getByRole('main').getByRole('heading', { level: 3 })
	await expect(titles).toHaveCount(2)
	await expect(titles.filter({ hasText: 'Something else' })).toHaveCount(0)
})

test('flow 56: many matching movies do not hide shows and the watchlist', async ({ admin, library }) => {
	const word = uniqueWord()
	// NC 33 and 34 ignore the cursor and never show more than 25 results.
	for (let i = 0; i < 30; i++) await admin.api.addMovie(library.id, { title: `${word} Movie ${i}` })
	await admin.api.addSeries(library.id, { title: `${word} Show` })
	await admin.api.addWatchlist(library.id, { title: `${word} Wish` })

	const titles = (await search(admin.api, word)).map((e) => e.title)
	expect(titles).toHaveLength(25)
	expect(titles.slice(1, 3)).toEqual([`${word} Show`, `${word} Wish`])
})
