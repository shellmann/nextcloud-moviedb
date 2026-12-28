// Flows 6, 8, 24 and the "Where to watch" dialog of 1.12.2 (wiki: nextcloud-moviedb-test-flows.md).
import { expect, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'
import { hasTmdbKey, occ, sql } from '../helpers/env'
import { DUNE_TWO, INCEPTION, seedBasics } from '../helpers/seed'
import { choose, pickOption, select } from '../helpers/ui'

test('flow 6: a watchlist entry moves to the watched movies', async ({ admin, library }) => {
	await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/watchlist')
	const main = page.getByRole('main')
	await expect(main.getByRole('heading', { name: DUNE_TWO.title, level: 3 })).toBeVisible()
	await expectNoAxeViolations(page)

	await main.getByRole('button', { name: 'Mark as Watched' }).click()
	const dialog = page.getByRole('dialog')
	await pickOption(page, 'Select rating', /^8\b/, dialog)
	await expectNoAxeViolations(page, { include: '[role="dialog"]' })
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(main.getByRole('heading', { name: DUNE_TWO.title, level: 3 })).toHaveCount(0)

	const movies = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	expect(movies.map((m: any) => m.title).sort()).toEqual(['Dune: Part Two', 'Inception', 'The Dark Knight'])
	await openApp(page, '/', { reload: true })
	await expect(main.getByRole('link', { name: '0 In Watchlist' })).toBeVisible()
})

test('flow 8: an already-watched movie from the watchlist becomes a rewatch', async ({ admin, library }) => {
	const { inception } = await seedBasics(admin.api, library.id)
	await admin.api.addWatchlist(library.id, { title: 'Inception', tmdbId: INCEPTION.tmdbId, priority: 1 })
	const { page } = admin
	await openApp(page, '/watchlist')
	const main = page.getByRole('main')
	const entry = main.locator('div, li').filter({ has: page.getByRole('heading', { name: 'Inception', level: 3 }) })
		.filter({ has: page.getByRole('button', { name: 'Mark as Watched' }) }).last()
	await entry.getByRole('button', { name: 'Mark as Watched' }).click()
	const dialog = page.getByRole('dialog')
	await pickOption(page, 'Select rating', /^7\b/, dialog)
	await dialog.getByRole('button', { name: 'Save' }).click()
	await expect(page.getByText('Moved to watched movies.')).toBeVisible()

	const movies = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	expect(movies.filter((m: any) => m.tmdbId === INCEPTION.tmdbId)).toHaveLength(1)
	await openApp(page, `/movies/${inception.id}`)
	await expect(main.getByRole('list').filter({ hasText: 'Jun 15, 2024' }).getByRole('listitem')).toHaveCount(2)
})

test('flow 24: the watchlist picker', async ({ admin, as, library }) => {
	const api = admin.api
	// 12 titles over more than one page of 5 would need a smaller limit; the picker asks the server, so
	// the page size of the list does not matter: seed a mix of movies and shows, genres and priorities.
	const titles = [
		{ title: 'SF High', genreIds: [878], priority: 2 },
		{ title: 'SF Normal', genreIds: [878], priority: 0 },
		{ title: 'Drama High', genreIds: [18], priority: 2 },
		{ title: 'Drama Normal', genreIds: [18], priority: 0 },
		{ title: 'Show Normal', genreIds: [18], priority: 0, mediaType: 'tv' },
		{ title: 'Show High', genreIds: [10765], priority: 1, mediaType: 'tv' },
	]
	for (const [i, t] of titles.entries()) await api.addWatchlist(library.id, { tmdbId: 900000 + i, ...t })

	const { page } = admin
	await openApp(page, '/watchlist')
	await page.getByRole('main').getByRole('button', { name: 'Pick Random' }).click()
	const dialog = page.getByRole('dialog', { name: 'What should we watch tonight?' })
	const picked = dialog.getByRole('heading', { level: 3 })
	// A new spin first loads a fresh set while the previous winner stays on screen: wait for the change.
	const spin = async (previous = '') => {
		await dialog.getByRole('button', { name: /^Spin (the wheel|again)$/ }).click()
		if (previous) await expect(picked, 'never the same title twice in a row').not.toHaveText(previous)
		await expect(picked).toHaveCount(1)
		return (await picked.textContent())?.trim() ?? ''
	}

	let previous = await spin()
	for (let i = 0; i < 3; i++) previous = await spin(previous)

	await dialog.getByText('Movies', { exact: true }).click() // NcCheckboxRadioSwitch: the radio itself is hidden
	previous = await spin()
	for (let i = 0; i < 2; i++) {
		expect(previous).not.toMatch(/^Show/)
		previous = await spin(previous)
	}
	await dialog.getByText('High priority only', { exact: true }).click()
	previous = await spin()
	for (let i = 0; i < 2; i++) {
		expect(previous).toMatch(/High$/)
		previous = await spin(previous)
	}
	await choose(page, await select(dialog, 'Genre'), 'Comedy')
	await expect(dialog.getByText('No title on your watchlist matches these filters.')).toBeVisible()
	await expectNoAxeViolations(page, { include: '[role="dialog"]' })

	// The winner leads to its entry in the list (#202).
	await choose(page, await select(dialog, 'Genre'), 'Drama')
	const winner = await spin()
	await expect(dialog.getByRole('link', { name: /Open on TMDB/ })).toHaveAttribute('href', /themoviedb\.org\/(movie|tv)\/9000\d\d$/)
	await expectNoAxeViolations(page, { include: '[role="dialog"]' })
	const historyLength = await page.evaluate(() => history.length)
	await dialog.getByRole('button', { name: 'Show in watchlist' }).click()
	await expect(dialog).toBeHidden()
	const entry = page.locator('[id^="watchlist-item-"]', { hasText: winner })
	await expect(entry).toBeFocused()
	expect(await page.evaluate(() => history.length), 'no extra history entry').toBe(historyLength)

	// A viewer sees no "Mark as Watched" in the picker.
	await api.addMember(library.id, 'alice', false)
	const alice = await as('alice')
	await useLibrary(alice.page, library.id)
	await openApp(alice.page, '/watchlist')
	await alice.page.getByRole('main').getByRole('button', { name: 'Pick Random' }).click()
	const aliceDialog = alice.page.getByRole('dialog', { name: 'What should we watch tonight?' })
	await aliceDialog.getByRole('button', { name: 'Spin the wheel' }).click()
	await expect(aliceDialog.getByRole('heading', { level: 3 })).toHaveCount(1)
	await expect(aliceDialog.getByRole('button', { name: 'Mark as Watched' })).toHaveCount(0)
})

test('where to watch: dialog from a watchlist entry, also for viewers', async ({ admin, as, library }) => {
	test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
	await admin.api.addWatchlist(library.id, DUNE_TWO)
	await admin.api.addWatchlist(library.id, { title: 'Home video' })
	const { page } = admin
	await openApp(page, '/watchlist')
	const main = page.getByRole('main')
	await expect(main.getByRole('button', { name: /^Where to watch: / })).toHaveCount(1)

	const button = main.getByRole('button', { name: `Where to watch: ${DUNE_TWO.title}` })
	await button.click()
	const dialog = page.getByRole('dialog')
	await expect(dialog.getByRole('listitem').first().or(dialog.getByText('No streaming offers known.'))).toBeVisible()
	await expectNoAxeViolations(page, { include: '[role="dialog"]' })
	await page.keyboard.press('Escape')
	await expect(dialog).toBeHidden()
	await expect(button).toBeFocused()

	await admin.api.addMember(library.id, 'alice', false)
	const alice = await as('alice')
	await useLibrary(alice.page, library.id)
	await openApp(alice.page, '/watchlist')
	await expect(alice.page.getByRole('main').getByRole('button', { name: `Where to watch: ${DUNE_TWO.title}` })).toBeVisible()
})

// #183: the country decides which release date a film gets; a film that came out long ago is looked up
// once more in the country of the member who added it, and again after that member changes the country.
test('country: choose it in the settings, films are looked up once more in it', async ({ admin, library, instance }) => {
	test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
	const { page, api } = admin
	const before = await api.settings()
	const longAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10)
	const item = await api.addWatchlist(library.id, { ...INCEPTION, releaseDate: longAgo, dateWatched: undefined })
	const regionChecked = () => Number(sql(instance, `SELECT CASE WHEN release_region_checked_gen = release_region_gen THEN 1 ELSE 0 END AS c FROM oc_moviedb_watchlist WHERE id = ${item.id}`)[0].c)
	const runJob = () => {
		const id = occ(instance, ['background-job:list', '--class=OCA\\MovieDB\\BackgroundJob\\RefreshWatchlistReleaseDatesJob']).split('\n').find((l) => l.includes('RefreshWatchlistReleaseDatesJob'))?.match(/\d{2,}/)?.[0]
		expect(id, 'RefreshWatchlistReleaseDatesJob registered').toBeTruthy()
		occ(instance, ['background-job:execute', id!, '--force-execute'])
	}
	try {
		// Automatic: a long-released film needs no lookup, it is only marked as done.
		await api.put('/settings', { ...before, defaultRegion: '' })
		runJob()
		expect(regionChecked()).toBe(1)
		expect(sql(instance, `SELECT release_date FROM oc_moviedb_watchlist WHERE id = ${item.id}`)[0].release_date).toBe(longAgo)

		// Choosing a country in the settings saves it and queues the film for a new lookup.
		await openApp(page, '/settings')
		const main = page.getByRole('main')
		await expectNoAxeViolations(page)
		await choose(page, await select(main, 'Country'), 'Japan')
		await main.getByRole('button', { name: 'Save Settings' }).click()
		await expect.poll(async () => (await api.settings()).defaultRegion).toBe('JP')
		await openApp(page, '/settings', { reload: true })
		await expect(page.getByRole('main').getByText('Japan', { exact: true })).toBeVisible()
		expect(regionChecked()).toBe(0)

		// The daily check asks TMDB for the Japanese date and is done with the film.
		runJob()
		expect(regionChecked()).toBe(1)
		const dateIn = () => sql(instance, `SELECT release_date FROM oc_moviedb_watchlist WHERE id = ${item.id}`)[0].release_date
		const japanese = dateIn()
		expect(japanese).not.toBeNull()
		expect(japanese).not.toBe(longAgo)

		// Back to Automatic: the film is looked up once more and gets its worldwide date back.
		await openApp(page, '/settings')
		await choose(page, await select(page.getByRole('main'), 'Country'), 'Automatic (follows the language)')
		await page.getByRole('main').getByRole('button', { name: 'Save Settings' }).click()
		await expect.poll(async () => (await api.settings()).defaultRegion).toBe('')
		expect(regionChecked()).toBe(0)
		runJob()
		expect(regionChecked()).toBe(1)
		expect(dateIn()).not.toBe(japanese)
	} finally {
		await api.put('/settings', before)
	}
})
