// Flows 1–5, 7, 18, 30 (wiki: nextcloud-moviedb-test-flows.md).
import { expect, expectNoAxeViolations, openApp, test } from '../helpers/fixtures'
import { hasTmdbKey } from '../helpers/env'
import { choose, clearSelect, dashboardRow, pickOption, select } from '../helpers/ui'
import { MOVIE_FORM_LABELS } from '../helpers/known'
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
	await main.getByRole('button', { name: 'Edit' }).click()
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

	await main.getByRole('button', { name: 'Edit' }).click()
	await expect(review).toHaveValue('Third viewing')
	await expect(main.getByText(/^7 - /)).toBeVisible()
	// Known bug: Title, Original Title and Date Watched have no label (KNOWN_BUGS.md #2).
	await expectNoAxeViolations(page, { known: [MOVIE_FORM_LABELS] })
})

// Known bug (found by these tests, 2026-12-05): EditMovie and EditSeries fetch before the
// libraries are loaded, so a direct load or reload of the edit page in a non-personal
// library asks the personal one and shows an empty form (KNOWN_BUGS.md #1). Remove test.fail once fixed.
test('edit page loads directly in a non-personal library', async ({ admin, library }) => {
	test.fail(true, 'EditMovie does not wait for librariesStore.whenReady()')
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

	await main.getByRole('button', { name: 'Edit' }).click()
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

test('flow 30: language watched is shown on cards and the detail page', async ({ admin, library }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/movies')
	await expect(page.getByRole('main').getByText('English').first()).toBeVisible()
	await openApp(page, `/movies/${inception.id}`)
	await expect(page.getByRole('main').getByRole('list').last()).toContainText('English')
})
