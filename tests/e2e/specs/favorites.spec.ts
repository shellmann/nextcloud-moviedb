// Flow 38 (favourite heart on the tiles, 1.12.1) and the Dashboard heart + hover fix of 1.12.2.
import { expect, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'
import { DARK_KNIGHT, INCEPTION } from '../helpers/seed'

const heart = (title: string) => ({ name: `Favorite: ${title}` })

test('flow 38: the heart on the list tiles toggles and saves the favourite', async ({ admin, library }) => {
	const movie = await admin.api.addMovie(library.id, { ...INCEPTION, isFavorite: false })
	const { page } = admin
	await openApp(page, '/movies')
	const button = page.getByRole('main').getByRole('button', heart('Inception'))
	await expect(button).toHaveAttribute('aria-pressed', 'false')
	await button.click()
	await expect(button).toHaveAttribute('aria-pressed', 'true')
	await expect.poll(async () => (await admin.api.get(`/movies/${movie.id}?libraryId=${library.id}`)).movie.isFavorite).toBe(true)

	// Ten quick clicks: the server ends up with the last one (even number → back to true).
	for (let i = 0; i < 10; i++) await button.click()
	await expect(button).toHaveAttribute('aria-pressed', 'true')
	await openApp(page, '/movies', { reload: true })
	await expect(button).toHaveAttribute('aria-pressed', 'true')
	await expect.poll(async () => (await admin.api.get(`/movies/${movie.id}?libraryId=${library.id}`)).movie.isFavorite).toBe(true)
	await expectNoAxeViolations(page)
})

test('dashboard heart: toggles in every row, matches the list, survives a reload', async ({ admin, library }) => {
	// Inception sits in "Recently Watched" and "Top Rated": both hearts must follow one click.
	const movie = await admin.api.addMovie(library.id, { ...INCEPTION, isFavorite: false })
	await admin.api.addMovie(library.id, DARK_KNIGHT)
	const { page } = admin
	await openApp(page, '/')
	const hearts = page.getByRole('main').getByRole('button', heart('Inception'))
	await expect(hearts).toHaveCount(2)
	await hearts.first().click()
	for (const h of await hearts.all()) await expect(h).toHaveAttribute('aria-pressed', 'true')
	await expect.poll(async () => (await admin.api.get(`/movies/${movie.id}?libraryId=${library.id}`)).movie.isFavorite).toBe(true)

	for (let i = 0; i < 9; i++) await hearts.last().click() // odd → false
	await openApp(page, '/', { reload: true })
	for (const h of await hearts.all()) await expect(h).toHaveAttribute('aria-pressed', 'false')
	await expect.poll(async () => (await admin.api.get(`/movies/${movie.id}?libraryId=${library.id}`)).movie.isFavorite).toBe(false)

	await openApp(page, '/movies')
	await expect(page.getByRole('main').getByRole('button', heart('Inception'))).toHaveAttribute('aria-pressed', 'false')
	await expectNoAxeViolations(page)
})

test('read-only members see the favourite badge, not the heart button', async ({ admin, as, library }) => {
	await admin.api.addMovie(library.id, INCEPTION)
	await admin.api.addMember(library.id, 'carol', false)
	const carol = await as('carol')
	await useLibrary(carol.page, library.id)
	for (const route of ['/movies', '/']) {
		await openApp(carol.page, route)
		await expect(carol.page.getByRole('main').getByRole('heading', { name: 'Inception', level: 3 }).first()).toBeVisible()
		await expect(carol.page.getByRole('main').getByRole('button', heart('Inception'))).toHaveCount(0)
	}
})

test('hover over the tile heart and title shows no square (1.12.2)', async ({ admin, library }) => {
	await admin.api.addMovie(library.id, INCEPTION)
	const { page } = admin
	for (const route of ['/movies', '/']) {
		await openApp(page, route)
		const main = page.getByRole('main')
		for (const control of [main.getByRole('button', heart('Inception')).first(), main.getByRole('button', { name: 'Inception', exact: true }).first()]) {
			await control.hover()
			const style = await control.evaluate((el) => {
				const s = getComputedStyle(el)
				return { background: s.backgroundColor, border: s.borderTopWidth, shadow: s.boxShadow }
			})
			expect(style, `${route}: hover style`).toEqual({ background: 'rgba(0, 0, 0, 0)', border: '0px', shadow: 'none' })
		}
	}
})
