// Flows 20, 21, 25, 32, 33 (wiki: nextcloud-moviedb-test-flows.md): export/import, instance key,
// user deletion, calendar, notifications. Server effects are checked in the database or over DAV/OCS.
import { readFileSync } from 'node:fs'
import { basicAuth, createUser, hasTmdbKey, instanceUrl, occ, sql, tmdbKey } from '../helpers/env'
import { expect, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'
import { DUNE_TWO, INCEPTION, seedBasics } from '../helpers/seed'

const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86_400_000).toISOString().slice(0, 10)

test('flow 20: export and import round trip through the Settings page', async ({ admin, library }, testInfo) => {
	await seedBasics(admin.api, library.id)
	const { page, api } = admin
	await openApp(page, '/settings')
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('button', { name: 'Export library' }).click(),
	])
	const file = testInfo.outputPath('export.json')
	await download.saveAs(file)
	const text = readFileSync(file, 'utf8')
	expect(text).not.toMatch(/tmdb_?api_?key/i)
	expect(text.toLowerCase()).not.toContain('quiz')

	const restore = await api.createLibrary(`Restore ${Date.now().toString(36)}`)
	try {
		await useLibrary(page, restore)
		await openApp(page, '/settings', { reload: true })
		for (const round of ['first', 'again']) await test.step(`import ${round}`, async () => {
			const [chooser] = await Promise.all([
				page.waitForEvent('filechooser'),
				page.getByRole('button', { name: 'Import library' }).click(),
			])
			await chooser.setFiles(file)
			const confirm = page.getByRole('dialog').filter({ hasText: 'This file contains:' })
			await expect(confirm).toContainText('Movies: 2')
			await confirm.getByRole('button', { name: 'Import', exact: true }).click()
			const done = page.getByRole('dialog', { name: 'Import finished' })
			await expect(done).toBeVisible()
			if (round === 'first') await expect(done).toContainText('Movies: 2')
			else await expect(done).toContainText(/skipped/i)
			await done.getByRole('button', { name: 'Close' }).last().click()
			await expect(done).toBeHidden()
			// The closed dialog fades out for a moment; reopened during that, it stays closed.
			// getByRole skips hidden elements, so wait on the DOM itself.
			await expect(page.locator('[role="dialog"]')).toHaveCount(0)
		})
		expect((await api.get(`/movies?libraryId=${restore}`)).movies).toHaveLength(2)
		expect((await api.get(`/watchlist?libraryId=${restore}`)).items).toHaveLength(1)
	} finally {
		await api.del(`/libraries/${restore}`)
	}
})

test('flow 21: instance-wide TMDB key', async ({ admin, as, instance }) => {
	test.skip(!hasTmdbKey(), 'needs TMDB_API_KEY in .env.local')
	const bob = await as('bob') // bob has no key of his own
	expect(await admin.api.status('PUT', '/admin/settings', { tmdbApiKey: 'not-a-real-token-1234567890' })).toBeGreaterThanOrEqual(400)
	expect(await bob.api.status('PUT', '/admin/settings', { tmdbApiKey: tmdbKey() })).toBe(403)
	try {
		await admin.api.put('/admin/settings', { tmdbApiKey: tmdbKey() })
		const stored = sql(instance, "SELECT configvalue FROM oc_appconfig WHERE appid = 'moviedb' AND configkey LIKE '%api_key%'")
		expect(stored.length).toBe(1)
		expect(String(stored[0].configvalue)).not.toBe(tmdbKey())

		await openApp(bob.page, '/settings', { reload: true })
		await expect(bob.page.getByText('Using the instance-wide API key')).toBeVisible()
		await expect(bob.page.getByRole('button', { name: 'Remove API Key' })).toHaveCount(0)
		const results = await bob.api.get('/tmdb/search?query=Inception')
		expect(JSON.stringify(results)).toContain('27205')
		await expectNoAxeViolations(bob.page)
	} finally {
		await admin.api.put('/admin/settings', { tmdbApiKey: '' })
	}
	await openApp(bob.page, '/movies/add', { reload: true })
	await expect(bob.page.getByText(/administrator can also set up a key/)).toBeVisible()
})

test('flow 25: deleting a user hands shared libraries over and purges the rest', async ({ browser, instance }) => {
	const owner = await createUser(instance, 'owner')
	const editor = await createUser(instance, 'editor')
	const viewer = await createUser(instance, 'viewer')
	// Act as the owner through the API (basic auth + OCS header, no browser needed).
	const ctx = await browser.newContext({ baseURL: instanceUrl(instance), extraHTTPHeaders: { Authorization: basicAuth(owner), 'OCS-APIREQUEST': 'true' } })
	try {
		const call = async (method: string, path: string, data?: unknown) => {
			const res = await ctx.request.fetch(`/index.php/apps/moviedb/api${path}`, { method, data })
			expect(res.ok(), `${method} ${path}: ${await res.text()}`).toBeTruthy()
			return res.json()
		}
		const family = (await call('POST', '/libraries', { name: 'Family' })).library.id
		const solo = (await call('POST', '/libraries', { name: 'Solo' })).library.id
		await call('POST', `/libraries/${family}/members`, { userId: editor, canEdit: true })
		await call('POST', `/libraries/${family}/members`, { userId: viewer, canEdit: false })
		const platform = (await call('POST', '/platforms', { name: `MyDisc ${owner}` })).platform
		const movie = (await call('POST', '/movies', { libraryId: family, ...INCEPTION, platformId: platform.id })).movie
		await call('POST', '/movies', { libraryId: solo, ...INCEPTION })

		occ(instance, ['user:delete', owner])

		const libs = sql(instance, `SELECT id, owner, is_personal FROM oc_moviedb_libraries WHERE id IN (${family}, ${solo}) OR owner = '${owner}'`)
		expect(libs.map((l) => [Number(l.id), l.owner])).toEqual([[family, editor]])
		const members = sql(instance, `SELECT user_id FROM oc_moviedb_library_members WHERE library_id = ${family} ORDER BY user_id`)
		expect(members.map((m) => m.user_id)).toEqual([viewer])
		expect(sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_movies WHERE library_id = ${solo}`)[0].n).toEqual(expect.anything())
		expect(Number(sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_movies WHERE library_id = ${solo}`)[0].n)).toBe(0)
		expect(Number(sql(instance, `SELECT COUNT(*) AS n FROM oc_moviedb_platforms WHERE id = ${platform.id}`)[0].n)).toBe(0)
		const watches = sql(instance, `SELECT platform_id FROM oc_moviedb_movie_watches WHERE movie_id = ${movie.id}`)
		expect(watches).toEqual([{ platform_id: null }])
	} finally {
		await ctx.close()
		for (const u of [editor, viewer]) occ(instance, ['user:delete', u])
	}
})

test('flow 32: the "MovieDB – Upcoming" calendar over DAV and the upcoming-events API', async ({ admin, library, instance }) => {
	const title = `Calendar check ${Date.now().toString(36)}`
	await admin.api.addWatchlist(library.id, { title, tmdbId: 990001, releaseDate: isoDay(3) })
	const auth = { Authorization: basicAuth('admin') }

	const list = await fetch(`${instanceUrl(instance)}/remote.php/dav/calendars/admin/`, { method: 'PROPFIND', headers: { ...auth, Depth: '1' } })
	expect(list.status).toBe(207)
	const listing = await list.text()
	const href = listing.match(/<d:href>([^<]*moviedb-upcoming[^<]*)<\/d:href>/i)?.[1]
	expect(href, 'calendar listed').toBeTruthy()

	const report = await fetch(`${instanceUrl(instance)}${href}`, {
		method: 'REPORT',
		headers: { ...auth, Depth: '1', 'Content-Type': 'application/xml' },
		body: `<?xml version="1.0"?><c:calendar-query xmlns:d="DAV:" xmlns:c="urn:ietf:params:xml:ns:caldav">
			<d:prop><c:calendar-data/></d:prop><c:filter><c:comp-filter name="VCALENDAR"><c:comp-filter name="VEVENT"/></c:comp-filter></c:filter>
		</c:calendar-query>`,
	})
	expect(report.status).toBe(207)
	expect(await report.text()).toContain(`${title} (release)`)

	const upcoming = await fetch(`${instanceUrl(instance)}/ocs/v2.php/apps/dav/api/v1/events/upcoming?format=json`, { headers: { ...auth, 'OCS-APIRequest': 'true' } })
	expect(upcoming.status).toBe(200)
})

test('flow 33: release notifications, once per release, gone with the item', async ({ admin, library, instance }) => {
	await admin.api.addMember(library.id, 'carol', false)
	const item = await admin.api.addWatchlist(library.id, { ...DUNE_TWO, tmdbId: 990002, title: `Out now ${Date.now().toString(36)}`, releaseDate: isoDay(0) })
	// Only titles added before their release are announced: move the "added" date back.
	sql(instance, `UPDATE oc_moviedb_watchlist SET added_at = '${isoDay(-5)} 12:00:00' WHERE id = ${item.id}`)
	const notifications = async (user: string) => {
		const res = await fetch(`${instanceUrl(instance)}/ocs/v2.php/apps/notifications/api/v2/notifications?format=json`, {
			headers: { Authorization: basicAuth(user), 'OCS-APIRequest': 'true' },
		})
		expect(res.status).toBe(200)
		return ((await res.json()).ocs.data as any[]).filter((n) => n.app === 'moviedb' && JSON.stringify(n).includes(item.title))
	}
	const runJob = () => {
		const id = occ(instance, ['background-job:list', '--class=OCA\\MovieDB\\BackgroundJob\\ReleaseNotificationJob']).split('\n').find((l) => l.includes('ReleaseNotificationJob'))?.match(/\d{2,}/)?.[0]
		expect(id, 'ReleaseNotificationJob registered').toBeTruthy()
		occ(instance, ['background-job:execute', id!, '--force-execute'])
	}

	runJob()
	for (const user of ['admin', 'carol']) {
		const list = await notifications(user)
		expect(list, user).toHaveLength(1)
		expect(list[0].subject).toContain('is out now')
	}
	runJob()
	expect(await notifications('admin')).toHaveLength(1)

	await admin.api.del(`/watchlist/${item.id}`, { libraryId: library.id })
	await expect.poll(() => notifications('carol')).toHaveLength(0)
})

