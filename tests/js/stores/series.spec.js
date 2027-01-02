import { showError, showSuccess } from '@nextcloud/dialogs'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLibrariesStore } from '@/stores/libraries.js'
import { refreshMessage, useSeriesStore } from '@/stores/series.js'
import { todayLocal } from '@/utils/formatters.js'

const TODAY = todayLocal()

vi.mock('@/services/api.js', () => ({
	default: {
		getSeries: vi.fn(),
		getSeriesItem: vi.fn(),
		createSeries: vi.fn(),
		updateSeries: vi.fn(),
		deleteSeries: vi.fn(),
		markEpisodeWatched: vi.fn(),
		setEpisodeWatchedDate: vi.fn(),
		markSeasonWatched: vi.fn(),
		markSeriesWatched: vi.fn(),
		setSeriesStopped: vi.fn(),
		refreshSeries: vi.fn(),
	},
}))

import api from '@/services/api.js'

describe('Series Store', () => {
	let store

	beforeEach(() => {
		localStorage.clear()
		setActivePinia(createPinia())
		store = useSeriesStore()
		vi.clearAllMocks()
	})

	describe('initial state', () => {
		it('should have empty series array', () => {
			expect(store.series).toEqual([])
		})

		it('should have default pagination values', () => {
			expect(store.page).toBe(1)
			expect(store.limit).toBe(24)
			expect(store.total).toBe(0)
		})

		it('should have default filter values (no platform filter)', () => {
			expect(store.filters.sort).toBe('date_watched')
			expect(store.filters.dir).toBe('DESC')
			expect(store.filters.favorite).toBe(false)
			expect(store.filters.genre).toBeNull()
			expect(store.filters.search).toBe('')
			expect('platform' in store.filters).toBe(false)
		})
	})

	describe('getters', () => {
		it('hasSeries reflects the array', () => {
			expect(store.hasSeries).toBe(false)
			store.series = [{ id: 1, title: 'Show' }]
			expect(store.hasSeries).toBe(true)
		})
	})

	describe('fetchAll action', () => {
		it('should update state with fetched series', async () => {
			const mockSeries = [{ id: 1, title: 'A' }, { id: 2, title: 'B' }]
			api.getSeries.mockResolvedValue({
				data: { series: mockSeries, total: 2, page: 1, totalPages: 1 },
			})

			await store.fetchAll()

			expect(store.series).toEqual(mockSeries)
			expect(store.total).toBe(2)
			expect(store.loading).toBe(false)
		})

		it('should include favorite param only when true', async () => {
			api.getSeries.mockResolvedValue({
				data: { series: [], total: 0, page: 1, totalPages: 0 },
			})

			store.filters.favorite = true
			await store.fetchAll()
			expect(api.getSeries).toHaveBeenCalledWith(expect.objectContaining({ favorite: 1 }))
		})

		it('should handle errors gracefully', async () => {
			const { showError } = await import('@nextcloud/dialogs')
			api.getSeries.mockRejectedValue(new Error('boom'))

			await store.fetchAll()

			expect(store.loading).toBe(false)
			expect(showError).toHaveBeenCalled()
		})
	})

	describe('create action in a fixed library (batch add)', () => {
		it('sends the given library, not the one that is active when the response arrives', async () => {
			const libraries = useLibrariesStore()
			libraries.activeLibraryId = 1
			api.createSeries.mockResolvedValue({ data: { series: { id: 5, title: 'X' } } })

			const promise = store.create({ title: 'X' }, { silent: true, libraryId: 1 })
			libraries.activeLibraryId = 2
			const result = await promise

			expect(api.createSeries.mock.calls[0][0].libraryId).toBe(1)
			expect(result).toBeTruthy()
			// the list shows library 2 now: the new entry does not belong there
			expect(store.series).toEqual([])
			expect(store.total).toBe(0)
		})

		it('adds to the list when the library is still the active one', async () => {
			const libraries = useLibrariesStore()
			libraries.activeLibraryId = 1
			api.createSeries.mockResolvedValue({ data: { series: { id: 5, title: 'X' } } })

			await store.create({ title: 'X' }, { silent: true, libraryId: 1 })

			expect(store.series).toHaveLength(1)
		})
	})

	describe('create action', () => {
		it('should prepend created series and increment total', async () => {
			const created = { id: 7, title: 'New' }
			api.createSeries.mockResolvedValue({ data: { series: created } })

			const result = await store.create({ title: 'New' })

			expect(result).toEqual(created)
			expect(store.series[0]).toEqual(created)
			expect(store.total).toBe(1)
		})

		it('should return a duplicate marker on 409', async () => {
			api.createSeries.mockRejectedValue({
				response: { status: 409, data: { existingId: 42 } },
			})

			const result = await store.create({ title: 'Dup' })

			expect(result).toEqual({ duplicate: true, existingId: 42 })
			expect(store.series).toHaveLength(0)
		})

		it('says the show is still being added on a 409 without an existing id (#147)', async () => {
			api.createSeries.mockRejectedValue({ response: { status: 409, data: { error: 'busy' } } })

			const result = await store.create({ title: 'Silo', tmdbId: 1 })

			expect(result).toBeNull()
			expect(showError).toHaveBeenCalledWith('This show is still being added. Please try again in a moment.')
		})

		it('should return null on generic error', async () => {
			api.createSeries.mockRejectedValue(new Error('server'))
			const result = await store.create({ title: 'X' })
			expect(result).toBeNull()
		})
	})

	describe('fetchOne action', () => {
		it('sets currentSeries and returns it', async () => {
			const series = { id: 3, title: 'S', progress: 50 }
			api.getSeriesItem.mockResolvedValue({ data: { series } })

			const result = await store.fetchOne(3)

			expect(api.getSeriesItem).toHaveBeenCalledWith(3, undefined)
			expect(store.currentSeries).toEqual(series)
			expect(result).toEqual(series)
		})

		it('returns null on error', async () => {
			api.getSeriesItem.mockRejectedValue(new Error('nope'))
			const result = await store.fetchOne(9)
			expect(result).toBeNull()
		})

		it('keeps the newest request when an older answer arrives late', async () => {
			let answerFirst
			api.getSeriesItem.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve }))
			api.getSeriesItem.mockResolvedValueOnce({ data: { series: { id: 6, title: 'Newer' } } })

			const first = store.fetchOne(5)
			await store.fetchOne(6)
			answerFirst({ data: { series: { id: 5, title: 'Older' } } })
			await first

			expect(store.currentSeries.id).toBe(6)
			expect(store.loading).toBe(false)
		})
	})

	describe('delete action', () => {
		it('removes series and decrements total', async () => {
			store.series = [{ id: 1 }, { id: 2 }]
			store.total = 2
			api.deleteSeries.mockResolvedValue({})

			const result = await store.delete(1)

			expect(result).toBe(true)
			expect(store.series).toHaveLength(1)
			expect(store.series[0].id).toBe(2)
			expect(store.total).toBe(1)
		})

		it('returns false on error', async () => {
			api.deleteSeries.mockRejectedValue(new Error('x'))
			const result = await store.delete(1)
			expect(result).toBe(false)
		})
	})

	describe('mark-watched actions refresh currentSeries from server', () => {
		it('setEpisodeWatchedDate sends the day as a deliberate replacement', async () => {
			const refreshed = { id: 5, title: 'Silo' }
			api.setEpisodeWatchedDate.mockResolvedValue({ data: { series: refreshed } })
			const store = useSeriesStore()

			const result = await store.setEpisodeWatchedDate(5, 101, '2019-05-04')

			expect(api.setEpisodeWatchedDate).toHaveBeenCalledWith(5, 101, '2019-05-04', undefined)
			expect(result).toEqual(refreshed)
		})

		it('setEpisodeWatchedDate shows a lost edit, applies the current state and returns null', async () => {
			const current = { id: 5, title: 'Silo' }
			api.setEpisodeWatchedDate.mockRejectedValue({ response: { status: 409, data: { series: current } } })
			const store = useSeriesStore()

			const result = await store.setEpisodeWatchedDate(5, 101, '2019-05-04')

			expect(result).toBeNull()
			expect(store.currentSeries).toEqual(current)
			expect(showError).toHaveBeenCalledWith(expect.stringContaining('changed by someone else'))
		})

		it('markEpisodeWatched sets currentSeries to server payload', async () => {
			const refreshed = { id: 5, progress: 10, watchedEpisodeCount: 1 }
			api.markEpisodeWatched.mockResolvedValue({ data: { series: refreshed } })

			const result = await store.markEpisodeWatched(5, 101, true)

			expect(api.markEpisodeWatched).toHaveBeenCalledWith(5, 101, true, undefined, TODAY)
			expect(store.currentSeries).toEqual(refreshed)
			expect(result).toEqual(refreshed)
		})

		it('a late mutation answer for another show does not replace the current show', async () => {
			store.currentSeries = { id: 6, title: 'Now showing' }
			let answer
			api.markEpisodeWatched.mockImplementation(() => new Promise((resolve) => { answer = resolve }))

			const pending = store.markEpisodeWatched(5, 101, true)
			answer({ data: { series: { id: 5, title: 'Earlier show' } } })
			await pending

			expect(store.currentSeries.id).toBe(6)
		})

		it('markEpisodeWatched forwards a false flag to untick', async () => {
			const refreshed = { id: 5, progress: 0, watchedEpisodeCount: 0 }
			api.markEpisodeWatched.mockResolvedValue({ data: { series: refreshed } })

			await store.markEpisodeWatched(5, 101, false)

			expect(api.markEpisodeWatched).toHaveBeenCalledWith(5, 101, false, undefined, undefined)
			expect(store.currentSeries).toEqual(refreshed)
		})

		it('markSeasonWatched sets currentSeries to server payload', async () => {
			const refreshed = { id: 5, progress: 40 }
			api.markSeasonWatched.mockResolvedValue({ data: { series: refreshed } })

			await store.markSeasonWatched(5, 2)

			expect(api.markSeasonWatched).toHaveBeenCalledWith(5, 2, true, undefined, TODAY)
			expect(store.currentSeries).toEqual(refreshed)
		})

		it('markEpisodeWatched sends the given day instead of today', async () => {
			api.markEpisodeWatched.mockResolvedValue({ data: { series: { id: 5 } } })

			await store.markEpisodeWatched(5, 101, true, '2019-05-04')

			expect(api.markEpisodeWatched).toHaveBeenCalledWith(5, 101, true, undefined, '2019-05-04')
		})

		it('markSeasonWatched and markSeriesWatched send the given day, and today by default', async () => {
			api.markSeasonWatched.mockResolvedValue({ data: { series: { id: 5 } } })
			api.markSeriesWatched.mockResolvedValue({ data: { series: { id: 5 } } })

			await store.markSeasonWatched(5, 2, true, '2018-03-02')
			await store.markSeriesWatched(5, true, '2018-03-02')
			await store.markSeriesWatched(5)

			expect(api.markSeasonWatched).toHaveBeenCalledWith(5, 2, true, undefined, '2018-03-02')
			expect(api.markSeriesWatched).toHaveBeenNthCalledWith(1, 5, true, undefined, '2018-03-02')
			expect(api.markSeriesWatched).toHaveBeenNthCalledWith(2, 5, true, undefined, TODAY)
		})

		it('unmarking sends no day', async () => {
			api.markSeriesWatched.mockResolvedValue({ data: { series: { id: 5 } } })

			await store.markSeriesWatched(5, false, '2018-03-02')

			expect(api.markSeriesWatched).toHaveBeenCalledWith(5, false, undefined, undefined)
		})

		it('markSeriesWatched sets currentSeries to server payload', async () => {
			const refreshed = { id: 5, progress: 100, caughtUp: true }
			api.markSeriesWatched.mockResolvedValue({ data: { series: refreshed } })

			await store.markSeriesWatched(5)

			expect(store.currentSeries).toEqual(refreshed)
		})

		it('returns null and leaves currentSeries untouched on error', async () => {
			store.currentSeries = { id: 5, progress: 0 }
			api.markEpisodeWatched.mockRejectedValue(new Error('fail'))

			const result = await store.markEpisodeWatched(5, 101)

			expect(result).toBeNull()
			expect(store.currentSeries.progress).toBe(0)
		})
	})

	describe('resetFilters', () => {
		it('resets to defaults without a platform key', () => {
			store.filters.genre = 16
			store.filters.search = 'x'
			store.page = 4

			store.resetFilters()

			expect(store.filters.genre).toBeNull()
			expect(store.filters.search).toBe('')
			expect(store.page).toBe(1)
			expect('platform' in store.filters).toBe(false)
		})
	})

	describe('watch status filter', () => {
		it('sends the status filter to the API', async () => {
			api.getSeries.mockResolvedValue({ data: { series: [], total: 0, page: 1, totalPages: 0 } })

			store.setFilters({ watchStatus: 'in_progress' })
			await Promise.resolve()

			expect(api.getSeries.mock.calls[0][0].watchStatus).toBe('in_progress')
		})

		it('omits the status for "all shows"', async () => {
			api.getSeries.mockResolvedValue({ data: { series: [], total: 0, page: 1, totalPages: 0 } })

			store.setFilters({ watchStatus: null })
			await Promise.resolve()

			expect('watchStatus' in api.getSeries.mock.calls[0][0]).toBe(false)
		})

		it('remembers the status across visits and resets', () => {
			api.getSeries.mockResolvedValue({ data: { series: [], total: 0, page: 1, totalPages: 0 } })
			store.setFilters({ watchStatus: 'finished' })

			store.resetFilters()
			expect(store.filters.watchStatus).toBe('finished')

			// A fresh store (new page load) starts with the remembered status too.
			setActivePinia(createPinia())
			expect(useSeriesStore().filters.watchStatus).toBe('finished')
		})

		it('ignores an unknown stored status', () => {
			localStorage.setItem('moviedb_seriesStatusFilter', 'bogus')
			setActivePinia(createPinia())

			expect(useSeriesStore().filters.watchStatus).toBeNull()
		})

		it('forgets the status when switching back to all shows', () => {
			api.getSeries.mockResolvedValue({ data: { series: [], total: 0, page: 1, totalPages: 0 } })
			store.setFilters({ watchStatus: 'stopped' })
			store.setFilters({ watchStatus: null })

			expect(localStorage.getItem('moviedb_seriesStatusFilter')).toBeNull()
		})
	})

	describe('setStopped', () => {
		it('updates the open series with the server payload and shows a toast', async () => {
			store.currentSeries = { id: 5, watchStatus: 'in_progress' }
			api.setSeriesStopped.mockResolvedValue({ data: { series: { id: 5, watchStatus: 'stopped' } } })

			const result = await store.setStopped(5, true)

			expect(api.setSeriesStopped).toHaveBeenCalledWith(5, true, undefined)
			expect(store.currentSeries.watchStatus).toBe('stopped')
			expect(result.watchStatus).toBe('stopped')
			expect(showSuccess).toHaveBeenCalled()
		})

		it('leaves another open series alone and can skip the toast', async () => {
			store.currentSeries = { id: 9 }
			api.setSeriesStopped.mockResolvedValue({ data: { series: { id: 5 } } })

			await store.setStopped(5, false, { toast: false })

			expect(store.currentSeries).toEqual({ id: 9 })
			expect(showSuccess).not.toHaveBeenCalled()
		})

		it('returns null and shows an error on failure', async () => {
			api.setSeriesStopped.mockRejectedValue(new Error('nope'))
			vi.spyOn(console, 'error').mockImplementation(() => {})

			expect(await store.setStopped(5, true)).toBeNull()
			expect(showError).toHaveBeenCalled()
		})
	})
})

describe('refresh from TMDB', () => {
	let store

	beforeEach(() => {
		localStorage.clear()
		setActivePinia(createPinia())
		store = useSeriesStore()
		vi.clearAllMocks()
	})

	const result = (extra = {}) => ({ newEpisodes: 0, updatedEpisodes: 0, newSeasons: 0, ...extra })

	it('replaces the open show with the server copy and tells what changed', async () => {
		store.currentSeries = { id: 3, title: 'Old' }
		api.refreshSeries.mockResolvedValue({ data: { series: { id: 3, title: 'New' }, result: result({ newEpisodes: 2 }) } })

		const response = await store.refresh(3, 'de-DE')

		expect(api.refreshSeries).toHaveBeenCalledWith(3, 'de-DE', undefined)
		expect(store.currentSeries).toEqual({ id: 3, title: 'New' })
		expect(response.result.newEpisodes).toBe(2)
		expect(showSuccess).toHaveBeenCalledWith('{count} new episodes were added.'.replace('{count}', '2'))
	})

	it('leaves another open show alone', async () => {
		store.currentSeries = { id: 99 }
		api.refreshSeries.mockResolvedValue({ data: { series: { id: 3 }, result: result() } })

		await store.refresh(3, 'en-US')

		expect(store.currentSeries).toEqual({ id: 99 })
	})

	it.each([
		['no_api_key', 400, 'Add a TMDB API key in the settings to update this show.'],
		['tmdb_busy', 400, 'TMDB or MovieDB is busy right now. Please try again in a minute.'],
		[undefined, 429, 'TMDB or MovieDB is busy right now. Please try again in a minute.'],
		['tmdb_error', 400, 'Could not update the show from TMDB. Please try again later.'],
	])('explains a failure (%s, HTTP %s)', async (code, status, message) => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		api.refreshSeries.mockRejectedValue({ response: { status, data: { code } } })

		expect(await store.refresh(3, 'en-US')).toBeNull()
		expect(showError).toHaveBeenCalledWith(message)
	})

	it('has a fallback message for an error without a response', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		api.refreshSeries.mockRejectedValue(new Error('offline'))

		await store.refresh(3, 'en-US')

		expect(showError).toHaveBeenCalledWith('Could not update the show from TMDB. Please try again later.')
	})
})

describe('refreshMessage', () => {
	const base = { newEpisodes: 0, updatedEpisodes: 0, newSeasons: 0 }

	it('puts a new season first', () => {
		expect(refreshMessage({ ...base, newSeasons: 1, newEpisodes: 8 })).toBe('A new season was added.')
		expect(refreshMessage({ ...base, newSeasons: 2, newEpisodes: 12 })).toBe('2 new seasons were added.')
	})

	it('counts new episodes, singular and plural', () => {
		expect(refreshMessage({ ...base, newEpisodes: 1 })).toBe('1 new episode was added.')
		expect(refreshMessage({ ...base, newEpisodes: 3 })).toBe('3 new episodes were added.')
	})

	it('mentions updated details when nothing is new', () => {
		expect(refreshMessage({ ...base, updatedEpisodes: 4 })).toBe('Episode details were updated.')
	})

	it('says when everything was up to date', () => {
		expect(refreshMessage(base)).toBe('Already up to date.')
		expect(refreshMessage(undefined)).toBe('Already up to date.')
	})
})

describe('Series Store toggleFavorite (#136)', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		store = useSeriesStore()
		vi.clearAllMocks()
		store.series = [{ id: 2, title: 'Silo', isFavorite: true, watchedEpisodeCount: 3 }]
	})

	it('flips the flag right away and keeps the list fields', async () => {
		api.updateSeries.mockResolvedValue({ data: { series: { id: 2, isFavorite: false } } })

		const done = store.toggleFavorite(2)
		expect(store.series[0].isFavorite).toBe(false)
		expect(await done).toBe(true)
		expect(store.series[0]).toEqual({ id: 2, title: 'Silo', isFavorite: false, watchedEpisodeCount: 3 })
		expect(api.updateSeries).toHaveBeenCalledWith(2, expect.objectContaining({ isFavorite: false }))
		expect(showSuccess).not.toHaveBeenCalled()
	})

	it('a detail load or episode answer from before the save keeps the saved favourite (#150 review)', async () => {
		let finishSave
		const answers = []
		api.updateSeries.mockReturnValue(new Promise((resolve) => { finishSave = resolve }))
		api.getSeriesItem.mockReturnValue(new Promise((resolve) => answers.push(resolve)))
		api.markEpisodeWatched.mockReturnValue(new Promise((resolve) => answers.push(resolve)))

		const saved = store.toggleFavorite(2) // true → false
		const detail = store.fetchOne(2)
		const marked = store.markEpisodeWatched(2, 9)
		finishSave({ data: {} })
		await saved
		answers.forEach((answer) => answer({ data: { series: { id: 2, title: 'Silo', isFavorite: true } } }))

		expect((await detail).isFavorite).toBe(false)
		expect((await marked).isFavorite).toBe(false)
		expect(store.currentSeries.isFavorite).toBe(false)
	})

	it('Edit keeps the favourite out of its PUT while a heart save runs (#150 review)', async () => {
		const pending = []
		api.updateSeries.mockImplementation((id, body) => new Promise((resolve) => pending.push({ body, resolve })))

		store.toggleFavorite(2) // heart: false, still saving
		const edited = store.update(2, { title: 'Silo', isFavorite: false }) // form shows false: no change

		for (let i = 0; i < pending.length; i++) {
			pending[i].resolve({ data: { series: { id: 2, title: 'Silo', isFavorite: true } } })
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		await edited

		const bodies = pending.map((p) => p.body)
		expect(bodies.filter((b) => 'isFavorite' in b).map((b) => b.isFavorite)).toEqual([false])
		expect(bodies.find((b) => 'title' in b)).not.toHaveProperty('isFavorite')
		expect(store.series[0].isFavorite).toBe(false)
	})

	it('Edit removes a favourite with the id from the route, a string', async () => {
		store.series[0].isFavorite = true
		api.updateSeries.mockResolvedValue({ data: { series: { id: 2, title: 'Silo', isFavorite: true } } })

		await store.update('2', { title: 'Silo', isFavorite: false })

		expect(api.updateSeries.mock.calls[1]).toEqual([2, expect.objectContaining({ isFavorite: false })])
		expect(store.series[0].isFavorite).toBe(false)
	})

	it.each([[true, false], [false, true]])('Edit compares with the freshly loaded title (%s), not an older list entry', async (loaded, wanted) => {
		store.series[0].isFavorite = wanted // stale: changed on another device since
		store.currentSeries = { id: 2, title: 'Silo', isFavorite: loaded }
		api.updateSeries.mockResolvedValue({ data: { series: { id: 2, title: 'Silo', isFavorite: loaded } } })

		await store.update('2', { title: 'Silo', isFavorite: loaded }) // not touched
		expect(api.updateSeries).toHaveBeenCalledTimes(1)

		store.series[0] = { ...store.series[0], isFavorite: wanted }
		await store.update('2', { title: 'Silo', isFavorite: wanted })
		expect(api.updateSeries.mock.calls.at(-1)).toEqual([2, expect.objectContaining({ isFavorite: wanted })])
		expect(store.series[0].isFavorite).toBe(wanted)
		expect(store.currentSeries.isFavorite).toBe(wanted)
	})

	it('Edit: two heart clicks while the form saves win, although they end on the old value', async () => {
		const before = store.series[0].isFavorite
		let answer
		api.updateSeries.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
		api.updateSeries.mockResolvedValue({ data: { series: { id: 2 } } })

		const edited = store.update('2', { title: 'Silo', isFavorite: !before })
		await store.toggleFavorite(2)
		await store.toggleFavorite(2)
		answer({ data: { series: { id: 2, title: 'Silo', isFavorite: before } } })
		await edited

		const writes = api.updateSeries.mock.calls.map((c) => c[1]).filter((b) => 'isFavorite' in b)
		expect(writes.map((b) => b.isFavorite)).toEqual([!before, before])
		expect(store.series[0].isFavorite).toBe(before)
	})

	it('a rejected edit does not touch the favourite', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		const before = store.series[0].isFavorite
		api.updateSeries.mockRejectedValue(new Error('nope'))

		expect(await store.update(2, { title: 'Silo', isFavorite: !before })).toBeNull()

		expect(api.updateSeries).toHaveBeenCalledTimes(1)
		expect(store.series[0].isFavorite).toBe(before)
	})

	it('rolls back and reports the error when saving fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		api.updateSeries.mockRejectedValue(new Error('nope'))

		expect(await store.toggleFavorite(2)).toBe(false)
		expect(store.series[0].isFavorite).toBe(true)
		expect(showError).toHaveBeenCalled()
	})

	it('setFavorite saves a show that is not in the loaded list (Dashboard tile) and tells listeners', async () => {
		api.updateSeries.mockResolvedValue({ data: { series: { id: 7, isFavorite: true } } })
		const seen = []
		store.onFavoriteApplied((id, value) => seen.push([id, value]))

		expect(await store.setFavorite(7, true, false)).toBe(true)
		expect(api.updateSeries).toHaveBeenCalledWith(7, expect.objectContaining({ isFavorite: true }))
		expect(seen).toEqual([[7, true], [7, true]])
		expect(store.series).toHaveLength(1)
	})
})
