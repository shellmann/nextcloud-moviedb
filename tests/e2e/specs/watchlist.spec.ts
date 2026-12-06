// Flows 6, 8, 24 and the "Where to watch" dialog of 1.12.2 (wiki: nextcloud-moviedb-test-flows.md).
import { expect, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'
import { hasTmdbKey } from '../helpers/env'
import { MARK_WATCHED_DATE_LABEL, noPosterContrast } from '../helpers/known'
import { DUNE_TWO, INCEPTION, seedBasics } from '../helpers/seed'
import { choose, pickOption, select } from '../helpers/ui'

test('flow 6: a watchlist entry moves to the watched movies', async ({ admin, library }) => {
	await seedBasics(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/watchlist')
	const main = page.getByRole('main')
	await expect(main.getByRole('heading', { name: DUNE_TWO.title, level: 3 })).toBeVisible()
	// Known bug: "No poster" placeholder text fails the contrast check (KNOWN_BUGS.md #3).
	await expectNoAxeViolations(page, { known: [noPosterContrast(1)] })

	await main.getByRole('button', { name: 'Mark as Watched' }).click()
	const dialog = page.getByRole('dialog')
	await pickOption(page, 'Select rating', /^8\b/, dialog)
	// Known bug: the date field has no label (KNOWN_BUGS.md #4).
	await expectNoAxeViolations(page, { include: '[role="dialog"]', known: [MARK_WATCHED_DATE_LABEL] })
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
	await page.keyboard.press('Escape')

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
