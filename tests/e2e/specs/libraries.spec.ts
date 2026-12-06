// Flows 9–17 and 34 (wiki: nextcloud-moviedb-test-flows.md): shared libraries with several users.
import { expect, type Page } from '@playwright/test'
import { basicAuth, createUser, occ, sql } from '../helpers/env'
import { Api, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'
import { login } from '../helpers/login'
import { INCEPTION } from '../helpers/seed'
import { choose, escapeRegExp, select } from '../helpers/ui'

/** The row of a library on the Libraries page (rows have no role, hence the classes). */
function libraryRow(page: Page, name: string) {
	return page.getByRole('main').locator('.library-item')
		.filter({ has: page.locator('.library-name', { hasText: new RegExp(`^\\s*${escapeRegExp(name)}\\s*$`) }) })
}

test('flow 9 + 10: create a library, actions appear at once; Personal is protected', async ({ admin }) => {
	const { page, api } = admin
	await useLibrary(page, null)
	await openApp(page, '/libraries')
	const main = page.getByRole('main')

	const personal = libraryRow(page, 'Personal')
	await expect(personal).toContainText('Private')
	await expect(personal.getByRole('button', { name: 'Rename library' })).toHaveCount(0)
	await expect(personal.getByRole('button', { name: 'Members' })).toHaveCount(0)
	await expect(personal.getByRole('button', { name: 'Delete library' })).toHaveCount(0)

	const name = `Family ${Date.now()}`
	try {
		await main.getByRole('textbox', { name: 'Library name' }).fill(name)
		await main.getByRole('button', { name: 'Create Library' }).click()
		await expect(main.getByRole('textbox', { name: 'Library name' })).toHaveValue('')
		const row = libraryRow(page, name)
		for (const action of ['Rename library', 'Members', 'Delete library']) {
			await expect(row.getByRole('button', { name: action })).toBeVisible()
		}
		await expectNoAxeViolations(page)
	} finally {
		const created = (await api.libraries()).find((l) => l.name === name)
		if (created) await api.del(`/libraries/${created.id}`)
	}

	const personalId = (await api.libraries()).find((l) => l.isPersonal && l.owner === 'admin').id
	expect(await api.status('POST', `/libraries/${personalId}/members`, { userId: 'bob', canEdit: false })).toBeGreaterThanOrEqual(400)
	expect(await api.status('PUT', `/libraries/${personalId}`, { name: 'Hacked' })).toBeGreaterThanOrEqual(400)
	expect(await api.status('DELETE', `/libraries/${personalId}`)).toBeGreaterThanOrEqual(400)
})

test('flow 11: switch the active library with the selector', async ({ admin, library }) => {
	const { page, api } = admin
	await api.addMovie(library.id, INCEPTION)
	await useLibrary(page, null) // start in Personal
	await openApp(page, '/movies')
	const nav = page.getByRole('navigation')
	const main = page.getByRole('main')
	await expect(main.getByRole('heading', { name: 'Inception', level: 3 })).toHaveCount(0)

	const switcher = await select(nav, 'Select library')
	await choose(page, switcher, library.name)
	await expect(main.getByRole('heading', { name: 'Inception', level: 3 })).toBeVisible()
	await openApp(page, '/libraries')
	await expect(libraryRow(page, library.name)).toContainText('Active')

	await choose(page, switcher, 'Personal')
	await openApp(page, '/movies')
	await expect(main.getByRole('heading', { name: 'Inception', level: 3 })).toHaveCount(0)
})

test('flow 12 + 13: share via the user search, viewer is read-only, editor can add', async ({ admin, as, library }) => {
	const { page } = admin
	await openApp(page, '/libraries')
	await libraryRow(page, library.name).getByRole('button', { name: 'Members' }).click()
	const dialog = page.getByRole('dialog')
	await dialog.getByRole('combobox').first().fill('bob')
	await page.getByRole('option', { name: /bob/i }).first().click()
	await dialog.getByRole('button', { name: 'Add', exact: true }).click()
	await expect(dialog.getByText('Viewer')).toBeVisible()
	await expectNoAxeViolations(page, { include: '[role="dialog"]' })

	const bob = await as('bob')
	await useLibrary(bob.page, library.id)
	await openApp(bob.page, '/movies')
	await expect(bob.page.getByRole('navigation').getByText('Read-only')).toBeVisible()
	await expect(bob.page.getByRole('button', { name: 'Add Movie' })).toHaveCount(0)
	expect(await bob.api.status('POST', '/movies', { libraryId: library.id, ...INCEPTION })).toBe(403)

	// Promote bob: remove and add again with editing allowed (the search hides current members).
	await admin.api.del(`/libraries/${library.id}/members/bob`)
	await admin.api.addMember(library.id, 'bob', true)
	await openApp(bob.page, '/movies', { reload: true })
	await expect(bob.page.getByRole('navigation').getByText('Read-only')).toHaveCount(0)
	await expect(bob.page.getByRole('button', { name: 'Add Movie' })).toBeVisible()
})

test('flow 14: writes in a shared library are visible to every member', async ({ admin, as, library }) => {
	await admin.api.addMember(library.id, 'bob', true)
	const movie = await admin.api.addMovie(library.id, INCEPTION)
	const bob = await as('bob')
	await useLibrary(bob.page, library.id)
	await openApp(bob.page, `/movies/${movie.id}`)
	await expect(bob.page.getByRole('main').getByText('Mind-blowing')).toBeVisible()

	await bob.api.put(`/movies/${movie.id}`, { libraryId: library.id, rating: 6 })
	await openApp(admin.page, `/movies/${movie.id}`)
	await expect(admin.page.getByRole('main').getByText('6/10').first()).toBeVisible()
	const all = (await admin.api.get(`/movies?libraryId=${library.id}`)).movies
	expect(all).toHaveLength(1)
})

test('flow 15: deleting a shared library removes it for all members and all its rows', async ({ admin, as, instance }) => {
	const { page, api } = admin
	const name = `Doomed ${Date.now()}`
	const id = await api.createLibrary(name)
	await api.addMember(id, 'bob', true)
	await api.addMovie(id, INCEPTION)
	await api.addWatchlist(id, { title: 'Dune', tmdbId: 438631 })
	const bob = await as('bob')
	await useLibrary(bob.page, id)

	await useLibrary(page, id)
	await openApp(page, '/libraries')
	await libraryRow(page, name).getByRole('button', { name: 'Delete library' }).click()
	await page.getByRole('dialog').getByRole('button', { name: /delete/i }).last().click()
	await expect(libraryRow(page, name)).toHaveCount(0)
	await expect(libraryRow(page, 'Personal')).toContainText('Active')

	await openApp(bob.page, '/libraries', { reload: true })
	await expect(libraryRow(bob.page, name)).toHaveCount(0)
	await expect(libraryRow(bob.page, 'Personal')).toContainText('Active')

	for (const table of ['movies', 'watchlist', 'library_members']) {
		expect(sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_${table} WHERE library_id = ${id}`)[0].n, table).toEqual(0)
	}
})

test('flow 16: no duplicate Personal library on a concurrent first load', async ({ browser, playwright, baseURL, instance }) => {
	const user = await createUser(instance, 'fresh')
	const context = await browser.newContext({ baseURL })
	const request = await playwright.request.newContext({ baseURL, extraHTTPHeaders: { Authorization: basicAuth(user) } })
	try {
		const page = await context.newPage()
		await login(page, user, `${user}_test_pw`)
		const api = new Api(request, true)
		await Promise.all(['/libraries', '/movies', '/watchlist', '/series', '/settings'].map((p) => api.get(p)))
		await openApp(page, '/libraries')
		await expect(libraryRow(page, 'Personal')).toHaveCount(1)
		const rows = sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_libraries WHERE owner = '${user}' AND is_personal = ${instance === 'nc34' ? 'TRUE' : '1'}`)
		expect(Number(rows[0].n)).toBe(1)
	} finally {
		await context.close()
		await request.dispose()
		occ(instance, ['user:delete', user]) // also removes the user's Personal library
	}
})

test('flow 17: a member leaves a shared library; the owner cannot', async ({ admin, as, library }) => {
	await admin.api.addMember(library.id, 'bob', false)
	const bob = await as('bob')
	await useLibrary(bob.page, library.id)
	await openApp(bob.page, '/libraries')
	await expect(libraryRow(bob.page, 'Personal').getByRole('button', { name: 'Leave' })).toHaveCount(0)
	await libraryRow(bob.page, library.name).getByRole('button', { name: 'Leave' }).click()
	const dialog = bob.page.getByRole('dialog', { name: 'Leave Library' })
	await dialog.getByRole('button', { name: 'Leave' }).click()
	await expect(bob.page.getByText('You have left the library.')).toBeVisible()
	await expect(libraryRow(bob.page, library.name)).toHaveCount(0)
	await expect(libraryRow(bob.page, 'Personal')).toContainText('Active')

	const members = (await admin.api.get(`/libraries/${library.id}/members`)).members
	expect(members.map((m: any) => m.userId)).not.toContain('bob')
	expect(await admin.api.status('DELETE', `/libraries/${library.id}/leave`)).toBe(403)
})

test('flow 34: a deep link with ?library= switches the library', async ({ admin, library }) => {
	const { page } = admin
	await useLibrary(page, null)
	const movie = await admin.api.addMovie(library.id, INCEPTION)
	await page.goto(`/index.php/apps/moviedb/#/movies/${movie.id}?library=${library.id}`)
	await expect(page.getByText(/Switched to library/)).toBeVisible()
	await expect(page.getByRole('heading', { name: 'Inception', level: 2 })).toBeVisible()
	await expect(page).not.toHaveURL(/library=/)
	expect(await page.evaluate(() => localStorage.getItem('moviedb_activeLibraryId'))).toBe(String(library.id))

	// An id the user cannot access is ignored.
	await page.goto('/index.php/apps/moviedb/#/movies?library=999999')
	await expect(page.getByRole('heading', { name: /^Movies/ })).toBeVisible()
	expect(await page.evaluate(() => localStorage.getItem('moviedb_activeLibraryId'))).toBe(String(library.id))
})

