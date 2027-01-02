// Flows 19, 26–29, 31, 35–37 (wiki: nextcloud-moviedb-test-flows.md). Every show is imported from TMDB.
import { expect, type Page } from '@playwright/test'
import { hasTmdbKey, sql } from '../helpers/env'
import { type Api, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'
import { importSeries, INCEPTION, SHOWS } from '../helpers/seed'
import { choose, dashboardRow, escapeRegExp, flipSwitch, pickOption, select } from '../helpers/ui'

test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
test.setTimeout(120_000) // imports fetch every season from TMDB

/** Regular episodes (season > 0) in order. */
async function episodes(api: Api, libraryId: number, seriesId: number): Promise<any[]> {
	const all = (await api.get(`/series/${seriesId}/episodes?libraryId=${libraryId}`)).episodes
	return all.filter((e: any) => e.seasonNumber > 0)
		.sort((a: any, b: any) => a.seasonNumber - b.seasonNumber || a.episodeNumber - b.episodeNumber)
}

/** Expects the detail page's progress line, e.g. "Progress 1 / 26 (4%)". */
const expectProgress = (page: Page, value: string | RegExp) =>
	expect(page.getByRole('main')).toContainText(typeof value === 'string' ? new RegExp(`Progress\\s*${escapeRegExp(value)}`) : value)

// The edit page used to fetch before the libraries were loaded (KNOWN_BUGS #1, fixed in 1.12.3);
// its Title and Date Watched labels were not tied to their fields (same pattern as #2).
test('edit TV show page loads directly in a non-personal library', async ({ admin, library }) => {
	const show = await importSeries(admin.api, library.id, SHOWS.chernobyl, { watchedAt: '2024-06-15' })
	const { page } = admin
	await openApp(page, `/tv/${show.id}/edit`)
	const main = page.getByRole('main')
	await expect(main.getByRole('textbox', { name: 'Title' })).toHaveValue('Chernobyl', { timeout: 5000 })
	await expect(main.getByLabel('Date Watched')).toHaveValue('2024-06-15')
	await expectNoAxeViolations(page)
})

test("edit TV show page: another member's platform shows; a title edit keeps details changed meanwhile", async ({ admin, as, library }) => {
	const show = await importSeries(admin.api, library.id, SHOWS.chernobyl, { watchedAt: '2024-06-15' })
	await admin.api.addMember(library.id, 'bob', true)
	const bob = await as('bob')
	const platform = (await bob.api.post('/platforms', { name: `Bobs TV box ${library.id}` })).platform
	await bob.api.put(`/series/${show.id}`, { libraryId: library.id, platformId: platform.id })
	const { page } = admin
	const main = page.getByRole('main')

	await openApp(page, `/tv/${show.id}/edit`)
	await expect(await select(main, 'Select platform')).toContainText(`Bobs TV box ${library.id}`)
	await bob.api.put(`/series/${show.id}`, { libraryId: library.id, rating: 4 })
	await main.getByRole('textbox', { name: 'Title' }).fill('Chernobyl 2')
	await main.getByRole('button', { name: 'Update TV Show' }).click()
	await expect(page.getByText('Series updated')).toBeVisible()

	const saved = (await admin.api.get(`/series/${show.id}?libraryId=${library.id}`)).series
	expect([saved.title, saved.rating, saved.platformId, saved.watchedAt]).toEqual(['Chernobyl 2', 4, platform.id, '2024-06-15'])
	await bob.api.del(`/platforms/${platform.id}`)
})

test('edit TV show page: a show without details gets no date of its own, and a date set meanwhile stays', async ({ admin, library }) => {
	const show = await importSeries(admin.api, library.id, SHOWS.chernobyl)
	const details = async () => (await admin.api.get(`/series/${show.id}?libraryId=${library.id}`)).series
	const before = await details()
	expect([before.rating, before.platformId, before.languageWatched, before.watchedAt]).toEqual([null, null, null, null])
	const { page } = admin
	const main = page.getByRole('main')
	const title = main.getByRole('textbox', { name: 'Title' })
	const save = main.getByRole('button', { name: 'Update TV Show' })

	// Only a rating: no "watched today"
	await openApp(page, `/tv/${show.id}/edit`)
	await expect(title).toHaveValue('Chernobyl')
	await pickOption(page, 'Select rating', /^7\b/)
	await save.click()
	await expect(page.getByText('Series updated')).toBeVisible()
	let saved = await details()
	expect([saved.rating, saved.watchedAt]).toEqual([7, null])

	// Only the title, while another member sets the date
	await admin.api.put(`/series/${show.id}`, { libraryId: library.id, rating: null })
	await openApp(page, `/tv/${show.id}/edit`, { reload: true })
	await expect(title).toHaveValue('Chernobyl')
	await admin.api.put(`/series/${show.id}`, { libraryId: library.id, watchedAt: '2024-06-15' })
	await title.fill('Chernobyl 2')
	await save.click()
	await expect.poll(async () => (await details()).title).toBe('Chernobyl 2')
	saved = await details()
	expect(saved.watchedAt).toBe('2024-06-15')
})

test('flow 19: add a show through the search, tick off an episode and a season', async ({ admin, library }) => {
	const { page } = admin
	await openApp(page, '/tv/add')
	const main = page.getByRole('main')
	await main.getByRole('textbox', { name: 'TV show title' }).fill('Dark')
	await main.getByRole('spinbutton', { name: 'Year (optional)' }).fill('2017')
	await main.getByRole('button', { name: 'Search' }).click()
	await main.getByText('Dark', { exact: true }).first().click()
	await expect(main.getByLabel('Date Watched')).toBeVisible()
	await expectNoAxeViolations(page)
	await main.getByRole('button', { name: 'Add TV Show' }).last().click()
	await expect(page.getByRole('heading', { name: 'Dark', level: 2 })).toBeVisible({ timeout: 60_000 })
	await expectProgress(page, '0 / 26')
	await expectNoAxeViolations(page)

	await main.getByRole('button', { name: 'Mark watched' }).click()
	await expectProgress(page, '1 / 26')
	await expect(main.getByText('S01E02')).toBeVisible()
	// Marking a season asks for the day (today by default) first.
	await main.getByRole('button', { name: 'Mark season watched' }).first().click()
	const dialog = page.getByRole('dialog', { name: 'Mark season watched' })
	await expect(dialog.getByLabel('Date Watched')).toBeVisible()
	await dialog.getByRole('button', { name: 'Mark as watched' }).click()
	await expectProgress(page, '10 / 26')
	await expect(main.getByText('S02E01')).toBeVisible()
	const shows = (await admin.api.get(`/series?libraryId=${library.id}`)).series
	expect(shows.map((s: any) => s.tmdbId)).toEqual([SHOWS.dark])
})

// #194: the day an episode or season was watched.
test('watched dates: mark a season for a chosen day, change one episode, keep it on a plain mark', async ({ admin, library }) => {
	const { page, api } = admin
	const lib = library.id
	const show = await importSeries(api, lib, SHOWS.chernobyl)
	await openApp(page, `/tv/${show.id}`)
	const main = page.getByRole('main')
	const day = async (n: number) => (await episodes(api, lib, show.id))[n].watchedAt

	// A season is marked for the day chosen in the dialog; unwatched rows get no pencil.
	await main.getByRole('button', { name: 'Mark season watched' }).first().click()
	const dialog = page.getByRole('dialog', { name: 'Mark season watched' })
	await dialog.getByLabel('Date Watched').fill('2019-05-04')
	await expectNoAxeViolations(page)
	await dialog.getByRole('button', { name: 'Mark as watched' }).click()
	await expect(dialog).toBeHidden()
	await expectProgress(page, '5 / 5')
	await expect(main.getByText(/Watched May 4, 2019/)).toHaveCount(5)
	expect(await day(0)).toBe('2019-05-04')

	// The pencil changes the day of one episode only.
	await main.getByRole('button', { name: /^Change watched date of S01E02/ }).click()
	const edit = page.getByRole('dialog', { name: 'Change watched date' })
	await expect(edit.getByLabel('Date Watched')).toHaveValue('2019-05-04')
	// A date is required here, so there is a "Today" but no "Clear" button.
	await expect(edit.getByRole('button', { name: 'Today' })).toBeVisible()
	await expect(edit.getByRole('button', { name: 'Clear', exact: true })).toHaveCount(0)
	await edit.getByLabel('Date Watched').fill('2020-01-02')
	await edit.getByRole('button', { name: 'Save' }).click()
	await expect(edit).toBeHidden()
	await expect(main.getByText(/Watched Jan 2, 2020/)).toHaveCount(1)
	expect(await day(1)).toBe('2020-01-02')
	expect(await day(0)).toBe('2019-05-04')

	// Someone else changes the day while the dialog is open: the explicit edit still wins (last edit),
	// and the page then shows it. (A change inside the request itself is a 409, covered by the unit tests.)
	await main.getByRole('button', { name: /^Change watched date of S01E03/ }).click()
	await expect(edit.getByLabel('Date Watched')).toHaveValue('2019-05-04')
	const third = (await episodes(api, lib, show.id))[2]
	await api.post(`/series/${show.id}/watched`, { libraryId: lib, watched: true, episodeId: third.id, watchedAt: '2021-03-04', replaceDate: true })
	await edit.getByLabel('Date Watched').fill('2022-02-03')
	await edit.getByRole('button', { name: 'Save' }).click()
	await expect(edit).toBeHidden()
	await expect(main.getByText(/Watched Feb 3, 2022/)).toBeVisible()
	expect(await day(2)).toBe('2022-02-03')

	// A plain "mark watched" never overwrites an existing day (stale tab).
	await api.post(`/series/${show.id}/watched`, { libraryId: lib, watched: true, episodeId: third.id })
	expect(await day(2)).toBe('2022-02-03')
})

test('watched dates: the episode row keeps the edit button visible on a narrow screen', async ({ admin, library }) => {
	const { page, api } = admin
	const show = await importSeries(api, library.id, SHOWS.chernobyl)
	await api.post(`/series/${show.id}/watched`, { libraryId: library.id, watched: true, watchedAt: '2019-05-04' })
	await page.setViewportSize({ width: 360, height: 740 })
	await openApp(page, `/tv/${show.id}`)
	const row = page.getByRole('main').locator('.episode-row').first()
	const edit = row.getByRole('button', { name: /^Change watched date of S01E01/ })
	await expect(edit).toBeVisible()
	const [rowBox, editBox] = [await row.boundingBox(), await edit.boundingBox()]
	expect(editBox!.x).toBeGreaterThanOrEqual(rowBox!.x)
	expect(editBox!.x + editBox!.width).toBeLessThanOrEqual(rowBox!.x + rowBox!.width + 1)
	// No horizontal scrolling of the page.
	expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
})

test('flow 26–28: continue watching, stop and resume, status filter', async ({ admin, as, library }) => {
	const { page, api } = admin
	const lib = library.id
	const severance = await importSeries(api, lib, SHOWS.severance)
	const silo = await importSeries(api, lib, SHOWS.silo)
	const chernobyl = await importSeries(api, lib, SHOWS.chernobyl)
	const dark = await importSeries(api, lib, SHOWS.dark)
	const [firstSeverance] = await episodes(api, lib, severance.id)
	await api.post(`/series/${severance.id}/watched`, { libraryId: lib, watched: true, episodeId: firstSeverance.id })
	await api.post(`/series/${chernobyl.id}/watched`, { libraryId: lib, watched: true })
	await api.post(`/series/${dark.id}/stopped`, { libraryId: lib, stopped: true })

	// Flow 26: the row lists the shows in progress or not started, not finished or stopped ones.
	await openApp(page, '/')
	const row = page.getByRole('list', { name: 'Continue watching' })
	await expect(row.getByRole('article', { name: severance.title })).toContainText('S01E02')
	await expect(row.getByRole('article', { name: silo.title })).toContainText('S01E01')
	await expect(row.getByRole('article', { name: chernobyl.title })).toHaveCount(0)
	await expect(row.getByRole('article', { name: 'Dark' })).toHaveCount(0)
	await expectNoAxeViolations(page)

	await row.getByRole('button', { name: `Mark S01E02 of ${severance.title} as watched` }).click()
	await expect(row.getByRole('article', { name: severance.title })).toContainText('S01E03')
	await expect(page).toHaveURL(/#\/$/)

	await row.getByRole('button', { name: `Stop watching ${silo.title}` }).click()
	await expect(row.getByRole('article', { name: silo.title })).toHaveCount(0)
	await expect(page.getByText(`You stopped watching ${silo.title}.`)).toBeVisible()
	await page.getByRole('button', { name: 'Undo' }).click()
	await expect(row.getByRole('article', { name: silo.title })).toBeVisible()

	// A viewer sees the row without the buttons; the API refuses.
	await api.addMember(lib, 'bob', false)
	const bob = await as('bob')
	await useLibrary(bob.page, lib)
	await openApp(bob.page, '/')
	const bobRow = bob.page.getByRole('list', { name: 'Continue watching' })
	await expect(bobRow.getByRole('article', { name: severance.title })).toBeVisible()
	await expect(bobRow.getByRole('button')).toHaveCount(0)
	expect(await bob.api.status('POST', `/series/${silo.id}/stopped`, { libraryId: lib, stopped: true })).toBe(403)

	// Flow 27: resume on the detail page.
	await openApp(page, `/tv/${dark.id}`)
	const main = page.getByRole('main')
	await expect(main.getByText(/You stopped watching this show/)).toBeVisible()
	await main.getByRole('button', { name: 'Resume watching' }).click()
	await expect(main.getByRole('button', { name: 'Stop watching' })).toBeVisible()
	await expect(main.getByText(/You stopped watching this show/)).toHaveCount(0)
	await api.post(`/series/${dark.id}/stopped`, { libraryId: lib, stopped: true })

	// Flow 28: status filter, kept across a reload.
	await openApp(page, '/tv', { reload: true })
	const titles = main.getByRole('heading', { level: 3 })
	const status = await select(main, 'Watch status')
	await choose(page, status, 'Finished')
	await expect(titles).toHaveText([chernobyl.title])
	await choose(page, status, 'Stopped')
	await expect(titles).toHaveText(['Dark'])
	await choose(page, status, 'In progress')
	await expect(titles).toHaveCount(2)
	await page.reload()
	await expect(main.getByRole('heading', { level: 3 })).toHaveCount(2)
	await choose(page, await select(main, 'Watch status'), 'All shows')
	await expect(main.getByRole('heading', { level: 3 })).toHaveCount(4)
})

test('flow 29: switching off "Continue watching" hides the row', async ({ admin, library }) => {
	const { page, api } = admin
	await importSeries(api, library.id, SHOWS.chernobyl)
	const before = (await api.settings())
	try {
		await openApp(page, '/settings')
		await flipSwitch(page, 'Show "Continue watching" on the dashboard')
		await expect.poll(async () => JSON.stringify(await api.settings())).not.toBe(JSON.stringify(before))
		await openApp(page, '/')
		let continueRequests = 0
		page.on('request', (r) => { if (r.url().includes('/api/series/continue')) continueRequests++ })
		await page.reload()
		await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible()
		await expect(page.getByRole('list', { name: 'Continue watching' })).toHaveCount(0)
		expect(continueRequests).toBe(0)
	} finally {
		await api.put('/settings', before)
	}
})

test('flow 31: show details from TMDB', async ({ admin, library }) => {
	const dark = await importSeries(admin.api, library.id, SHOWS.dark)
	await openApp(admin.page, `/tv/${dark.id}`)
	const main = admin.page.getByRole('main')
	for (const term of ['Type:', 'Network:', 'TMDB user score:']) await expect(main.getByRole('term').filter({ hasText: new RegExp(`^\\s*${term.replace(':', '')}`) })).toHaveCount(1)
	await expect(main.getByRole('definition').filter({ hasText: /^\d+ % \(\d+ votes\)$/ })).toBeVisible()
	await expect(main.getByRole('region', { name: 'Cast' }).getByRole('listitem').first()).toBeVisible()
	await expectNoAxeViolations(admin.page)
})

test('flow 35: "Recently Watched" follows watched episodes', async ({ admin, library }) => {
	const { page, api } = admin
	const lib = library.id
	const a = await importSeries(api, lib, SHOWS.chernobyl, { watchedAt: '2026-11-20' })
	const b = await importSeries(api, lib, SHOWS.silo, { watchedAt: null })
	const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10)
	await api.addMovie(lib, { ...INCEPTION, dateWatched: yesterday })

	await openApp(page, '/')
	const main = page.getByRole('main')
	await expect(page.getByRole('heading', { name: 'Recently Watched' })).toBeVisible()
	await expect.poll(() => dashboardRow(page, 'Recently Watched')).toEqual(expect.arrayContaining([INCEPTION.title, a.title]))
	expect(await dashboardRow(page, 'Recently Watched')).not.toContain(b.title)

	await openApp(page, `/tv/${b.id}`)
	await main.getByRole('button', { name: 'Mark watched' }).click()
	await expectProgress(page, /Progress\s*1 \//)
	await openApp(page, '/')
	await expect.poll(async () => (await dashboardRow(page, 'Recently Watched'))[0]).toBe(b.title)
})

test('flow 36: no duplicate show from parallel requests', async ({ admin, library, instance }) => {
	const { api } = admin
	const d = (await api.get(`/tmdb/series/${SHOWS.chernobyl}?language=en-US`)).series
	const body = { libraryId: library.id, tmdbId: d.id, title: d.name, seasons: d.seasons, language: 'en-US' }
	const statuses = await Promise.all([api.status('POST', '/series', body), api.status('POST', '/series', body)])
	expect(statuses.sort()).toEqual([201, 409])
	const shows = (await api.get(`/series?libraryId=${library.id}`)).series
	expect(shows).toHaveLength(1)
	expect(sql(instance, 'SELECT COUNT(*) AS n FROM oc_moviedb_import_locks')[0].n).toEqual(expect.anything())
	expect(Number(sql(instance, 'SELECT COUNT(*) AS n FROM oc_moviedb_import_locks')[0].n)).toBe(0)
})

test('flow 37: with the setting off, a movie can be saved without a watch date', async ({ admin, library, instance }) => {
	const { page, api } = admin
	const before = await api.settings()
	try {
		await openApp(page, '/settings')
		await expect(page.getByRole('switch', { name: "Fill in today's date as the watch date" })).toBeChecked()
		// The switch flips before it is saved: without waiting, the reload below can overtake the save.
		const saved = page.waitForResponse((r) => r.request().method() === 'PUT' && r.url().includes('/api/settings'))
		await flipSwitch(page, "Fill in today's date as the watch date")
		expect((await saved).ok()).toBe(true)

		const movie = await api.addMovie(library.id, { ...INCEPTION, dateWatched: null })
		await openApp(page, `/movies/${movie.id}`, { reload: true })
		await expect(page.getByRole('heading', { name: 'Inception', level: 2 })).toBeVisible()
		await page.getByRole('main').getByRole('button', { name: 'Log again' }).click()
		await expect(page.getByRole('dialog').getByRole('textbox', { name: 'Date watched' })).toHaveValue('')
		await page.keyboard.press('Escape')
		const rows = sql(instance, `SELECT w.watched_at FROM oc_moviedb_movie_watches w WHERE w.movie_id = ${movie.id}`)
		expect(rows).toEqual([{ watched_at: null }])
		await openApp(page, '/')
		await expect(page.getByRole('heading', { name: 'Recently Watched' })).toBeVisible()
	} finally {
		await api.put('/settings', before)
	}
})
