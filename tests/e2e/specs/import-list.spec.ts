// Flows 46–47 (#123, stage 1): import a list of titles from a CSV or text file, check the matches, add them.
// Every flow needs the TMDB key of the stack.
import { expect, expectNoAxeViolations, openApp, test } from '../helpers/fixtures'
import { hasTmdbKey, sql } from '../helpers/env'
import { INCEPTION, SHOWS } from '../helpers/seed'

test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
test.setTimeout(150_000) // a show import fetches every season from TMDB

const MATRIX = 603

test('flow 46: a CSV goes to the library, with its own watch date, and what TMDB does not know stays listed', async ({ admin, library, instance }) => {
	const { page } = admin
	await openApp(page, '/import')
	const main = page.getByRole('main')
	await expectNoAxeViolations(page)

	const csv = [
		'title,year,type,watched',
		'The Matrix,1999,movie,2023-05-17',
		'Inception,2010,movie,',
		'Chernobyl,2019,tv,',
		'Xyzzyqwv Nonexistent Title,,,',
	].join('\n')
	await main.locator('input[type="file"]').setInputFiles({ name: 'list.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) })

	await expect(main.getByText('3 of 3 selected.')).toBeVisible({ timeout: 60_000 })
	await expect(main.getByText('1 not found.')).toBeVisible()
	await expect(main.getByRole('list').filter({ hasText: 'Xyzzyqwv Nonexistent Title' })).toBeVisible()
	await expectNoAxeViolations(page)

	await main.getByRole('button', { name: 'Add selected' }).click()
	await expect(page.getByText('3 added.')).toBeVisible({ timeout: 120_000 })
	// What went in leaves the list; the title TMDB does not know stays
	await expect(main.getByText('Xyzzyqwv Nonexistent Title')).toBeVisible()

	const movies = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	const byTmdb = Object.fromEntries(movies.map((m: any) => [m.tmdbId, m]))
	expect(Object.keys(byTmdb).map(Number).sort((a, b) => a - b)).toEqual([MATRIX, INCEPTION.tmdbId].sort((a, b) => a - b))
	const watched = (tmdbId: number) => sql(instance, `SELECT w.watched_at FROM oc_moviedb_movie_watches w JOIN oc_moviedb_movies m ON m.id = w.movie_id WHERE m.id = ${byTmdb[tmdbId].id}`).map((r) => r.watched_at)
	expect(String(watched(MATRIX)[0])).toContain('2023-05-17')
	// "Leave the watch date empty" is on and the row has no date
	expect(watched(INCEPTION.tmdbId).every((d) => d === null)).toBe(true)
	const shows = (await admin.api.get(`/series?libraryId=${library.id}`)).series
	expect(shows.map((s: any) => s.tmdbId)).toEqual([SHOWS.chernobyl])
})

test('flow 47: a text list goes to the watchlist and the page returns to it', async ({ admin, library }) => {
	const { page } = admin
	await openApp(page, '/import')
	const main = page.getByRole('main')

	await main.getByText('Watchlist', { exact: true }).click()
	await main.locator('input[type="file"]').setInputFiles({ name: 'list.txt', mimeType: 'text/plain', buffer: Buffer.from('Inception (2010)\n') })
	await expect(main.getByText('1 of 1 selected.')).toBeVisible({ timeout: 60_000 })
	await main.getByRole('button', { name: 'Add selected' }).click()
	await expect(page).toHaveURL(/#\/watchlist$/, { timeout: 60_000 })

	const items = (await admin.api.get(`/watchlist?libraryId=${library.id}`)).items
	expect(items.map((i: any) => [i.tmdbId, i.mediaType])).toEqual([[INCEPTION.tmdbId, 'movie']])
})
