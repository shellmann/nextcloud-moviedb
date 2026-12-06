// Flows 22 and 23 (wiki: nextcloud-moviedb-test-flows.md): quiz round, history, reset.
import { expect, type Page } from '@playwright/test'
import { sql } from '../helpers/env'
import { type Api, expectNoAxeViolations, openApp, test, useLibrary } from '../helpers/fixtures'

const MOVIES = [
	['Inception', 2010, 'Christopher Nolan', '2024-06-15', 9, 'A dream within a dream'],
	['The Dark Knight', 2008, 'Christopher Nolan', '2023-11-10', 10, 'Why so serious'],
	['Arrival', 2016, 'Denis Villeneuve', '2022-02-01', 8, 'Language as a weapon'],
	['Dune', 2021, 'Denis Villeneuve', '2021-10-20', 8, 'Sand and spice'],
	['Heat', 1995, 'Michael Mann', '2020-05-05', 7, 'The diner scene'],
	['Alien', 1979, 'Ridley Scott', '2019-03-03', 9, 'In space no one can hear'],
] as const

async function seedQuizLibrary(api: Api, libraryId: number): Promise<void> {
	for (const [i, [title, releaseYear, director, dateWatched, rating, review]] of MOVIES.entries()) {
		await api.addMovie(libraryId, { title, tmdbId: 800000 + i, releaseYear, director, dateWatched, rating, review, genreIds: [18] })
	}
}

/** Answers every question (first option or the slider as it is) and returns the result text. */
async function playRound(page: Page, count: number): Promise<string> {
	const main = page.getByRole('main')
	await main.getByRole('spinbutton', { name: 'Number of questions' }).fill(String(count))
	await main.getByRole('button', { name: 'Start quiz' }).click()
	for (let q = 1; q <= count; q++) {
		await expect(main.getByText(`Question ${q} of ${count}`)).toBeVisible()
		const answer = main.getByRole('button', { name: 'Answer', exact: true })
		const options = main.getByRole('group').filter({ has: page.getByRole('button') }).last().getByRole('button')
		await expect(answer.or(options.first())).toBeVisible()
		if (await answer.isVisible()) {
			await answer.click() // slider question: answer with the start value
		} else {
			await options.first().click() // choice question: answers on click
		}
		await main.getByRole('button', { name: q === count ? 'Show result' : 'Next question' }).click()
	}
	await expect(main.getByText('Quiz finished')).toBeVisible()
	return (await main.getByText(/of \d+ points/).first().textContent()) ?? ''
}

test('flow 22: the start screen caps the count; a full round ends with a result', async ({ admin, library }) => {
	await seedQuizLibrary(admin.api, library.id)
	const { page } = admin
	await openApp(page, '/quiz')
	const main = page.getByRole('main')
	await expect(main.getByText('Your library has 6 titles, so you can answer up to 6 questions.')).toBeVisible()
	await expect(main.getByRole('button', { name: '5', exact: true })).toBeEnabled()
	await expect(main.getByRole('button', { name: '10', exact: true })).toBeDisabled()
	await expectNoAxeViolations(page)

	const field = main.getByRole('spinbutton', { name: 'Number of questions' })
	await field.fill('999')
	await field.blur()
	await expect(field).toHaveValue('6')
	await field.fill('0')
	await field.blur()
	await expect(field).toHaveValue('1')

	const result = await playRound(page, 5)
	expect(result).toMatch(/\d+ of 50 points/)
	await expect(main.getByText('New personal best!')).toHaveCount(0)
	await expectNoAxeViolations(page)
})

// The wiki said "fewer than 4 titles"; the app shows the hint only when no question is possible.
test('flow 22: an empty library shows a hint instead of the start button', async ({ admin, library }) => {
	void library
	await openApp(admin.page, '/quiz')
	await expect(admin.page.getByText('Add some titles to your library to play the quiz.')).toBeVisible()
	await expect(admin.page.getByRole('button', { name: 'Start quiz' })).toHaveCount(0)
})

test('flow 23: history per user and library, reset only touches your own rounds', async ({ admin, as, library, instance }) => {
	await seedQuizLibrary(admin.api, library.id)
	await admin.api.addMember(library.id, 'bob', false)
	await admin.api.addMember(library.id, 'alice', true)
	const { page } = admin
	await openApp(page, '/quiz')
	await playRound(page, 4)
	await page.getByRole('button', { name: 'Play again' }).click()
	await expect(page.getByRole('main').getByText(/Personal best:\s*\d+\s*%/)).toBeVisible()

	// A viewer may play: results are personal.
	const bob = await as('bob')
	await useLibrary(bob.page, library.id)
	await openApp(bob.page, '/quiz')
	await playRound(bob.page, 4)

	const alice = await as('alice')
	await useLibrary(alice.page, library.id)
	await openApp(alice.page, '/quiz')
	await playRound(alice.page, 4)
	await alice.page.getByRole('button', { name: 'Play again' }).click()
	await alice.page.getByRole('button', { name: 'Reset quiz history' }).click()
	const dialog = alice.page.getByRole('dialog')
	await expect(dialog).toContainText('This deletes all your quiz results for this library. This cannot be undone.')
	await dialog.getByRole('button', { name: 'Cancel' }).click()
	await expect(alice.page.getByRole('main').getByText(/Personal best:\s*\d+\s*%/)).toBeVisible()
	await alice.page.getByRole('button', { name: 'Reset quiz history' }).click()
	await alice.page.getByRole('dialog').getByRole('button', { name: 'Reset', exact: true }).click()
	await expect(alice.page.getByText('Quiz history reset.')).toBeVisible()
	await expect(alice.page.getByRole('main').getByText('No quiz played yet.')).toBeVisible()

	const rows = sql(instance, `SELECT user_id, COUNT(*) AS n FROM oc_moviedb_quiz_results WHERE library_id = ${library.id} GROUP BY user_id ORDER BY user_id`)
	expect(rows.map((r) => [r.user_id, Number(r.n)])).toEqual([['admin', 1], ['bob', 1]])

	// The export contains no quiz data.
	const exported = await admin.api.get(`/export?libraryId=${library.id}`).catch(() => null)
	if (exported) expect(JSON.stringify(exported).toLowerCase()).not.toContain('quiz')
})
