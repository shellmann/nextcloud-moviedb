// Flows 1–5, 7, 18, 30 (wiki: nextcloud-moviedb-test-flows.md).
import { expect, expectNoAxeViolations, openApp, test } from '../helpers/fixtures'
import { hasTmdbKey, sql } from '../helpers/env'
import { choose, clearSelect, dashboardRow, pickOption, select } from '../helpers/ui'
import { seedBasics } from '../helpers/seed'

test('flow 1: dashboard stats are non-zero', async ({ admin, library }) => {
	await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/')
	const main = page.getByRole('main')
	await expect(main.getByRole('link', { name: '2 Movies Watched' })).toBeVisible()
	await expect(main.getByRole('link', { name: '1 In Watchlist' })).toBeVisible()
	await expect(main).toContainText(/5h\s*Total Runtime/)
	await expect(main).toContainText(/9\.5\s*Avg Rating/)
	await expect.poll(() => dashboardRow(page, 'Recently Watched')).toEqual(['Inception', 'The Dark Knight'])
	expect(await dashboardRow(page, 'Top Rated')).toEqual(['The Dark Knight', 'Inception'])
	await expectNoAxeViolations(page)
})

test('flow 2 + 3 + 7: genre filter, search and favorites narrow the list', async ({ admin, library }) => {
	await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/movies')
	const main = page.getByRole('main')
	const titles = main.getByRole('heading', { level: 3 })
	await expect(main.getByRole('heading', { name: 'Movies (2)' })).toBeVisible()

	const genre = await select(main, 'All genres')
	await choose(page, genre, 'Action')
	await expect(titles).toHaveText(['Inception', 'The Dark Knight'])
	await choose(page, genre, 'Crime')
	await expect(titles).toHaveText(['The Dark Knight'])
	await clearSelect(genre)
	await expect(titles).toHaveCount(2)

	await main.getByRole('textbox', { name: 'Search' }).fill('inception')
	await expect(titles).toHaveText(['Inception'])
	await main.getByRole('textbox', { name: 'Search' }).fill('')
	await expect(titles).toHaveCount(2)

	const favorites = main.getByRole('button', { name: 'Favorites', exact: true })
	await favorites.click()
	await expect(titles).toHaveText(['Inception'])
	await favorites.click()
	await expect(titles).toHaveCount(2)
	await expectNoAxeViolations(page)
})

test('flow 4: edit form pre-populates the watch data and saves changes', async ({ admin, library }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, `/movies/${inception.id}`)
	const main = page.getByRole('main')
	await main.getByRole('button', { name: 'Edit', exact: true }).click()
	const review = main.getByRole('textbox', { name: 'Write your thoughts about the movie…' })
	await expect(review).toHaveValue('Mind-blowing')
	await expect(main.getByText('9 - Excellent')).toBeVisible()
	await expect(main.locator('input[type="date"]')).toHaveValue('2024-06-15')
	await expect(main.getByText('English')).toBeVisible()

	await pickOption(page, 'Select rating', /^7\b/)
	await review.fill('Third viewing')
	await main.getByRole('button', { name: 'Update Movie' }).click()
	await expect(page.getByText('Movie updated')).toBeVisible()

	const saved = (await admin.api.get(`/movies/${inception.id}?libraryId=${library.id}`)).movie
	expect(saved.rating).toBe(7)
	expect(saved.review).toBe('Third viewing')

	await main.getByRole('button', { name: 'Edit', exact: true }).click()
	await expect(review).toHaveValue('Third viewing')
	await expect(main.getByText(/^7 - /)).toBeVisible()
	await expectNoAxeViolations(page)
})

// Found by these tests (2026-12-05, fixed in 1.12.3): the edit page fetched before the libraries
// were loaded and asked the personal library on a direct load or reload.
test('edit page loads directly in a non-personal library', async ({ admin, library }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	await openApp(admin.page, `/movies/${inception.id}/edit`)
	await expect(admin.page.getByRole('textbox', { name: 'Write your thoughts about the movie…' })).toHaveValue('Mind-blowing', { timeout: 5000 })
})

test('flow 5: log a rewatch', async ({ admin, library }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, `/movies/${inception.id}`)
	const main = page.getByRole('main')
	await main.getByRole('button', { name: 'Log again' }).click()
	const dialog = page.getByRole('dialog')
	await dialog.locator('input[type="date"]').fill('2025-03-20')
	await dialog.getByRole('radio', { name: '8/10' }).click()
	await dialog.getByRole('textbox', { name: 'Review' }).fill('Second watch, still great')
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog).toBeHidden()

	const history = main.getByRole('list').filter({ hasText: '2024' })
	await expect(history.getByRole('listitem')).toHaveCount(2)
	await expect(history).toContainText('Mar 20, 2025')

	await main.getByRole('button', { name: 'Edit', exact: true }).click()
	await expect(main.locator('input[type="date"]')).toHaveValue('2025-03-20')
	await expect(main.getByRole('textbox', { name: 'Write your thoughts about the movie…' })).toHaveValue('Second watch, still great')

	await openApp(page, '/')
	await expect(main.getByRole('link', { name: '2 Movies Watched' })).toBeVisible()
})

test('flow 18: add a movie through the TMDB search', async ({ admin, library }) => {
	test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
	const { page } = admin
	await openApp(page, '/movies/add')
	const main = page.getByRole('main')
	await main.getByRole('textbox').first().fill('Inception')
	await main.getByRole('textbox').first().press('Enter')
	await main.getByText('Inception', { exact: true }).first().click()
	await main.getByRole('button', { name: /^(add|save)/i }).last().click()
	await expect(page.getByText(/added/i).first()).toBeVisible()
	const movies = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	expect(movies.map((m: any) => m.tmdbId)).toContain(27205)
})

test('"Clear" empties the date: a viewing can be logged without a day', async ({ admin, library, instance }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	const main = page.getByRole('main')
	const dated = () => Number(sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_movie_watches WHERE movie_id = ${inception.id} AND watched_at IS NOT NULL`)[0].n)
	const before = dated()

	// Log another viewing: Today, then Clear
	await openApp(page, `/movies/${inception.id}`)
	await main.getByRole('button', { name: 'Log again' }).click()
	const dialog = page.getByRole('dialog')
	const date = dialog.getByRole('textbox', { name: 'Date watched' })
	await dialog.getByRole('button', { name: 'Today' }).click()
	await expect(date).not.toHaveValue('')
	await dialog.getByRole('button', { name: 'Clear', exact: true }).click()
	await expect(date).toHaveValue('')
	await expect(dialog.getByRole('button', { name: 'Clear', exact: true })).toBeFocused()
	await expectNoAxeViolations(page, { include: '[role="dialog"]' })
	// The stars fit on a small phone, also with a rating beside them
	await page.setViewportSize({ width: 320, height: 800 })
	await dialog.getByRole('radio', { name: '10/10' }).click()
	const [star, box] = [await dialog.getByRole('radio', { name: '10/10' }).boundingBox(), await dialog.boundingBox()]
	expect(star!.x + star!.width).toBeLessThanOrEqual(box!.x + box!.width)
	await page.screenshot({ path: test.info().outputPath('log-320.png') })
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog).toBeHidden()
	await expect(main.getByText('Unknown date')).toBeVisible()
	expect(dated()).toBe(before)
})

test('a viewing whose date was cleared stays editable, next to older dated ones', async ({ admin, library, instance }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	await admin.api.post(`/movies/${inception.id}/watches`, { libraryId: library.id, watchedAt: '2025-03-20', rating: 8 })
	const { page } = admin
	const main = page.getByRole('main')
	const dialog = page.getByRole('dialog')
	const days = () => sql(instance, `SELECT watched_at FROM oc_moviedb_movie_watches WHERE movie_id = ${inception.id} ORDER BY id`).map((r) => r.watched_at && String(r.watched_at).slice(0, 10))
	expect(days()).toEqual(['2024-06-15', '2025-03-20'])

	// Clear the latest date on the edit page
	await openApp(page, `/movies/${inception.id}/edit`)
	await main.getByRole('button', { name: 'Clear', exact: true }).click()
	await main.getByRole('button', { name: 'Update Movie' }).click()
	const rows = main.locator('.watch-entry')
	await expect(rows).toHaveCount(2)
	expect(days()).toEqual(['2024-06-15', null])

	// The same order on every database: the dated viewing first, its rating on the card
	const listed = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies.find((m: any) => m.id === inception.id)
	expect(listed.lastRating).toBe(9)
	await expect(rows.nth(0)).toContainText('Jun 15, 2024')
	await expect(rows.nth(1)).toContainText('Unknown date')
	await expectNoAxeViolations(page)

	// Restore it from the history; the other viewing keeps its day
	await rows.nth(1).getByRole('button', { name: 'Edit viewing: Unknown date' }).click()
	await expect(dialog.getByRole('heading', { name: 'Edit viewing' })).toBeVisible()
	await dialog.getByRole('textbox', { name: 'Date watched' }).fill('2025-03-21')
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog).toBeHidden()
	await expect(rows.nth(0)).toContainText('Mar 21, 2025')
	expect(days()).toEqual(['2024-06-15', '2025-03-21'])

	// The row fits on a small phone
	await page.setViewportSize({ width: 360, height: 800 })
	await page.waitForTimeout(500) // the navigation slides away
	await rows.nth(0).scrollIntoViewIfNeeded()
	for (const row of await rows.all()) {
		const box = (await row.boundingBox())!
		expect(box.x + box.width).toBeLessThanOrEqual(360)
		for (const button of await row.getByRole('button').all()) {
			const b = (await button.boundingBox())!
			expect(b.x + b.width).toBeLessThanOrEqual(box.x + box.width)
		}
	}
	await page.screenshot({ path: test.info().outputPath('history-360.png') })
})

test('edit page: viewings changed meanwhile are never overwritten, and no entry is lost', async ({ admin, library, instance }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	const main = page.getByRole('main')
	const review = main.getByRole('textbox', { name: 'Write your thoughts about the movie…' })
	const save = main.getByRole('button', { name: 'Update Movie' })
	const viewings = () => sql(instance, `SELECT id, rating, review FROM oc_moviedb_movie_watches WHERE movie_id = ${inception.id} ORDER BY id`)
	const movie = async () => (await admin.api.get(`/movies/${inception.id}?libraryId=${library.id}`)).movie
	const [shown] = viewings()
	const favorite = (await movie()).isFavorite

	// The form shows a viewing; meanwhile another is logged and the shown one deleted
	await openApp(page, `/movies/${inception.id}/edit`)
	await expect(review).toHaveValue('Mind-blowing')
	await admin.api.post(`/movies/${inception.id}/watches`, { libraryId: library.id, watchedAt: '2025-03-20', rating: 3, review: 'Other' })
	sql(instance, `DELETE FROM oc_moviedb_movie_watches WHERE id = ${shown.id}`)

	await review.fill('My long text')
	await main.getByText('Mark as Favorite').click()
	await save.click()
	const note = main.getByRole('alert').filter({ hasText: 'changed while you were editing' })
	await expect(note).toBeVisible()
	await expect(review).toHaveValue('My long text')
	await expect(save).toBeEnabled()
	expect(viewings().map((v) => v.review)).toEqual(['Other'])
	expect((await movie()).isFavorite).toBe(favorite)
	await expectNoAxeViolations(page)
	await page.setViewportSize({ width: 360, height: 800 })
	await page.waitForTimeout(500) // the navigation slides away
	await note.scrollIntoViewIfNeeded()
	await page.screenshot({ path: test.info().outputPath('conflict-360.png') })

	// Saving again adds a viewing and only now changes the favourite
	await save.click()
	await expect(main.locator('.watch-entry')).toHaveCount(2)
	expect(viewings().map((v) => [v.rating && Number(v.rating), v.review])).toEqual([[3, 'Other'], [9, 'My long text']])
	expect((await movie()).isFavorite).toBe(!favorite)
})

test('edit page: a title edit keeps viewing and favourite changes made meanwhile', async ({ admin, library, instance }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	const main = page.getByRole('main')
	// A viewing without a language: the form must not take its default for an edit
	sql(instance, `UPDATE oc_moviedb_movie_watches SET language_watched = NULL WHERE movie_id = ${inception.id}`)
	const viewing = () => sql(instance, `SELECT rating, review, language_watched FROM oc_moviedb_movie_watches WHERE movie_id = ${inception.id}`)

	// The list is loaded with the favourite set, then the favourite is removed elsewhere
	await openApp(page, '/movies')
	await expect(main.getByRole('heading', { name: 'Inception' })).toBeVisible()
	await admin.api.put(`/movies/${inception.id}`, { libraryId: library.id, isFavorite: false })
	await page.evaluate((id) => { window.location.hash = `#/movies/${id}/edit` }, inception.id)
	const title = main.getByRole('textbox', { name: 'Title', exact: true })
	await expect(title).toHaveValue('Inception')
	await expect(main.getByRole('checkbox', { name: 'Mark as Favorite' })).not.toBeChecked()

	sql(instance, `UPDATE oc_moviedb_movie_watches SET rating = 4, review = 'Changed elsewhere' WHERE movie_id = ${inception.id}`)
	await title.fill('Inception 2')
	await main.getByText('Mark as Favorite').click()
	await main.getByRole('button', { name: 'Update Movie' }).click()
	await expect(page.getByText('Movie updated')).toBeVisible()

	const rows = viewing()
	expect(rows).toHaveLength(1)
	expect(Number(rows[0].rating)).toBe(4)
	expect(rows[0].review).toBe('Changed elsewhere')
	expect(rows[0].language_watched).toBeNull()
	const saved = (await admin.api.get(`/movies/${inception.id}?libraryId=${library.id}`)).movie
	expect([saved.title, saved.isFavorite]).toEqual(['Inception 2', true])
})

test("another member's platform shows on the edit page and can be cleared", async ({ admin, as, library, instance }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	await admin.api.addMember(library.id, 'bob', true)
	const bob = await as('bob')
	const platform = (await bob.api.post('/platforms', { name: `Bobs Arthouse ${library.id}` })).platform
	await bob.api.put(`/movies/${inception.id}`, { libraryId: library.id, platformId: platform.id })
	const stored = () => sql(instance, `SELECT platform_id, rating, review FROM oc_moviedb_movie_watches WHERE movie_id = ${inception.id}`)[0]
	const { page } = admin
	const main = page.getByRole('main')

	await openApp(page, `/movies/${inception.id}/edit`)
	const field = await select(main, 'Select platform')
	await expect(field).toContainText(`Bobs Arthouse ${library.id}`)
	await clearSelect(field)
	await main.getByRole('button', { name: 'Update Movie' }).click()
	await expect(page.getByText('Movie updated')).toBeVisible()
	expect(stored().platform_id).toBeNull()

	// The history dialog saves only what was changed in it
	await main.getByRole('button', { name: /^Edit viewing/ }).click()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('textbox', { name: 'Review' })).toHaveValue('Mind-blowing')
	await bob.api.put(`/movies/${inception.id}`, { libraryId: library.id, rating: 4, review: 'From Bob' })
	await dialog.getByRole('textbox', { name: 'Date watched' }).fill('2025-03-21')
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog).toBeHidden()
	await expect(main.locator('.watch-entry')).toContainText('4/10')
	expect([Number(stored().rating), stored().review]).toEqual([4, 'From Bob'])
	await bob.api.del(`/platforms/${platform.id}`)
})

test('history dialog: a slow save does not close another entry opened meanwhile', async ({ admin, library, instance }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	await admin.api.post(`/movies/${inception.id}/watches`, { libraryId: library.id, watchedAt: '2025-03-20', rating: 8 })
	const { page } = admin
	const main = page.getByRole('main')
	const dialog = page.getByRole('dialog')
	const review = dialog.getByRole('textbox', { name: 'Review' })
	const reviews = () => sql(instance, `SELECT review FROM oc_moviedb_movie_watches WHERE movie_id = ${inception.id} ORDER BY id`).map((r) => r.review)
	await openApp(page, `/movies/${inception.id}`)

	// Hold the first save back until the other entry is being edited
	let release = () => {}
	const held = new Promise<void>((resolve) => { release = resolve })
	await page.route('**/watches/*', async (route) => { await held; await route.continue() }, { times: 1 })
	await main.getByRole('button', { name: 'Edit viewing: Mar 20, 2025' }).click()
	await review.fill('Slow')
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled()
	await dialog.getByRole('button', { name: 'Cancel' }).click()
	await expect(dialog).toBeHidden()

	await main.getByRole('button', { name: 'Edit viewing: Jun 15, 2024' }).click()
	await review.fill('My draft')
	release()
	await expect(page.getByText('Watch updated successfully.')).toBeVisible()
	expect(reviews()).toEqual(['Mind-blowing', 'Slow'])
	await expect(review).toHaveValue('My draft')
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(dialog).toBeHidden()
	expect(reviews()).toEqual(['My draft', 'Slow'])
})

test('flow 30: language watched is shown on cards and the detail page', async ({ admin, library }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/movies')
	await expect(page.getByRole('main').getByText('English').first()).toBeVisible()
	await openApp(page, `/movies/${inception.id}`)
	await expect(page.getByRole('main').getByRole('list').last()).toContainText('English')
})
