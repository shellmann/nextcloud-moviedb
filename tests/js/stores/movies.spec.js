import { showError } from '@nextcloud/dialogs'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useMoviesStore } from '@/stores/movies.js'

// Mock API module
vi.mock('@/services/api.js', () => ({
	default: {
		getMovies: vi.fn(),
		getMovie: vi.fn(),
		createMovie: vi.fn(),
		updateMovie: vi.fn(),
		deleteMovie: vi.fn(),
	},
}))

import api from '@/services/api.js'

describe('Movies Store', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		store = useMoviesStore()
		vi.clearAllMocks()
	})

	describe('initial state', () => {
		it('should have empty movies array', () => {
			expect(store.movies).toEqual([])
		})

		it('should have loading set to false', () => {
			expect(store.loading).toBe(false)
		})

		it('should have default pagination values', () => {
			expect(store.page).toBe(1)
			expect(store.limit).toBe(24)
			expect(store.total).toBe(0)
		})

		it('should have default filter values', () => {
			expect(store.filters.sort).toBe('date_watched')
			expect(store.filters.dir).toBe('DESC')
			expect(store.filters.favorite).toBe(false)
			expect(store.filters.genre).toBeNull()
			expect(store.filters.platform).toBeNull()
			expect(store.filters.search).toBe('')
		})
	})

	describe('getters', () => {
		it('hasMovies should return false when movies array is empty', () => {
			expect(store.hasMovies).toBe(false)
		})

		it('hasMovies should return true when movies exist', () => {
			store.movies = [{ id: 1, title: 'Test Movie' }]
			expect(store.hasMovies).toBe(true)
		})
	})

	describe('fetchAll action', () => {
		it('should set loading to true while fetching', async () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			const fetchPromise = store.fetchAll()
			expect(store.loading).toBe(true)

			await fetchPromise
			expect(store.loading).toBe(false)
		})

		it('should update state with fetched movies', async () => {
			const mockMovies = [
				{ id: 1, title: 'Movie 1' },
				{ id: 2, title: 'Movie 2' },
			]
			api.getMovies.mockResolvedValue({
				data: { movies: mockMovies, total: 2, page: 1, totalPages: 1 },
			})

			await store.fetchAll()

			expect(store.movies).toEqual(mockMovies)
			expect(store.total).toBe(2)
			expect(store.totalPages).toBe(1)
		})

		it('should include filters in API call', async () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			store.filters.genre = 28
			store.filters.year = 2024
			await store.fetchAll()

			expect(api.getMovies).toHaveBeenCalledWith(expect.objectContaining({
				genre: 28,
				year: 2024,
			}))
		})

		it('should include favorite filter when set to true', async () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			store.filters.favorite = true
			await store.fetchAll()

			expect(api.getMovies).toHaveBeenCalledWith(expect.objectContaining({
				favorite: 1,
			}))
		})

		it('should not include favorite param when set to false', async () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			store.filters.favorite = false
			await store.fetchAll()

			const calledParams = api.getMovies.mock.calls[0][0]
			expect(calledParams.favorite).toBeUndefined()
		})

		it('should handle API errors gracefully', async () => {
			const { showError } = await import('@nextcloud/dialogs')
			api.getMovies.mockRejectedValue(new Error('Network error'))

			await store.fetchAll()

			expect(store.loading).toBe(false)
			expect(showError).toHaveBeenCalled()
		})
	})

	describe('create action in a fixed library (batch add)', () => {
		it('sends the given library, not the one that is active when the response arrives', async () => {
			const libraries = useLibrariesStore()
			libraries.activeLibraryId = 1
			api.createMovie.mockResolvedValue({ data: { movie: { id: 5, title: 'X' } } })

			const promise = store.create({ title: 'X' }, { silent: true, libraryId: 1 })
			libraries.activeLibraryId = 2
			const result = await promise

			expect(api.createMovie.mock.calls[0][0].libraryId).toBe(1)
			expect(result).toBeTruthy()
			// the list shows library 2 now: the new entry does not belong there
			expect(store.movies).toEqual([])
			expect(store.total).toBe(0)
		})

		it('adds to the list when the library is still the active one', async () => {
			const libraries = useLibrariesStore()
			libraries.activeLibraryId = 1
			api.createMovie.mockResolvedValue({ data: { movie: { id: 5, title: 'X' } } })

			await store.create({ title: 'X' }, { silent: true, libraryId: 1 })

			expect(store.movies).toHaveLength(1)
		})
	})

	describe('create action', () => {
		it('should add new movie to the beginning of the list', async () => {
			const newMovie = { id: 1, title: 'New Movie' }
			api.createMovie.mockResolvedValue({ data: { movie: newMovie } })

			const result = await store.create({ title: 'New Movie' })

			expect(result).toEqual(newMovie)
			expect(store.movies[0]).toEqual(newMovie)
			expect(store.total).toBe(1)
		})

		it('should show success message on create', async () => {
			const { showSuccess } = await import('@nextcloud/dialogs')
			api.createMovie.mockResolvedValue({ data: { movie: { id: 1 } } })

			await store.create({ title: 'Test' })

			expect(showSuccess).toHaveBeenCalled()
		})

		it('should return null on error', async () => {
			api.createMovie.mockRejectedValue(new Error('Create failed'))

			const result = await store.create({ title: 'Test' })

			expect(result).toBeNull()
		})
	})

	describe('update action', () => {
		it('should update movie in the list', async () => {
			store.movies = [{ id: 1, title: 'Old Title' }]
			const updatedMovie = { id: 1, title: 'New Title' }
			api.updateMovie.mockResolvedValue({ data: { movie: updatedMovie } })

			await store.update(1, { title: 'New Title' })

			expect(store.movies[0].title).toBe('New Title')
		})

		it('should update currentMovie if it matches', async () => {
			store.currentMovie = { id: 1, title: 'Old Title' }
			const updatedMovie = { id: 1, title: 'New Title' }
			api.updateMovie.mockResolvedValue({ data: { movie: updatedMovie } })

			await store.update(1, { title: 'New Title' })

			expect(store.currentMovie.title).toBe('New Title')
		})
	})

	describe('delete action', () => {
		it('should remove movie from the list', async () => {
			store.movies = [{ id: 1 }, { id: 2 }]
			store.total = 2
			api.deleteMovie.mockResolvedValue({})

			await store.delete(1)

			expect(store.movies).toHaveLength(1)
			expect(store.movies[0].id).toBe(2)
			expect(store.total).toBe(1)
		})

		it('should return true on success', async () => {
			api.deleteMovie.mockResolvedValue({})

			const result = await store.delete(1)

			expect(result).toBe(true)
		})

		it('should return false on error', async () => {
			api.deleteMovie.mockRejectedValue(new Error('Delete failed'))

			const result = await store.delete(1)

			expect(result).toBe(false)
		})
	})

	describe('setFilters action', () => {
		it('should merge new filters with existing', async () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			store.filters.genre = 28
			store.setFilters({ year: 2024 })

			expect(store.filters.genre).toBe(28)
			expect(store.filters.year).toBe(2024)
		})

		it('should reset page to 1', async () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			store.page = 5
			store.setFilters({ genre: 28 })

			expect(store.page).toBe(1)
		})
	})

	describe('resetFilters action', () => {
		it('should reset all filters to defaults', () => {
			store.filters.genre = 28
			store.filters.platform = 5
			store.filters.search = 'test'
			store.filters.sort = 'title'
			store.filters.dir = 'ASC'
			store.filters.favorite = true
			store.page = 3

			store.resetFilters()

			expect(store.filters.genre).toBeNull()
			expect(store.filters.platform).toBeNull()
			expect(store.filters.search).toBe('')
			expect(store.filters.sort).toBe('date_watched')
			expect(store.filters.dir).toBe('DESC')
			expect(store.filters.favorite).toBe(false)
			expect(store.page).toBe(1)
		})

		it('should not trigger a fetch', () => {
			api.getMovies.mockResolvedValue({
				data: { movies: [], total: 0, page: 1, totalPages: 0 },
			})

			store.resetFilters()

			expect(api.getMovies).not.toHaveBeenCalled()
		})
	})
})

describe('Movies store fetchOne ordering', () => {
	it('keeps the newest request when an older answer arrives late', async () => {
		setActivePinia(createPinia())
		const store = useMoviesStore()
		let answerFirst
		api.getMovie.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve }))
		api.getMovie.mockResolvedValueOnce({ data: { movie: { id: 6, title: 'Newer' } } })

		const first = store.fetchOne(5)
		await store.fetchOne(6)
		answerFirst({ data: { movie: { id: 5, title: 'Older' } } })
		await first

		expect(store.currentMovie.id).toBe(6)
	})
})

describe('Movies Store toggleFavorite (#136)', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		store = useMoviesStore()
		vi.clearAllMocks()
		store.movies = [{ id: 1, title: 'Heat', isFavorite: false, lastRating: 9, lastWatchedAt: '2024-01-01' }]
	})

	it('flips the flag right away, keeps the list fields and saves only the flag', async () => {
		let finish
		api.updateMovie.mockReturnValue(new Promise((resolve) => { finish = resolve }))

		const done = store.toggleFavorite(1)
		expect(store.movies[0].isFavorite).toBe(true)
		finish({ data: { movie: { id: 1, isFavorite: true } } })

		expect(await done).toBe(true)
		expect(store.movies[0]).toEqual({ id: 1, title: 'Heat', isFavorite: true, lastRating: 9, lastWatchedAt: '2024-01-01' })
		expect(api.updateMovie).toHaveBeenCalledWith(1, expect.objectContaining({ isFavorite: true }))
		expect(Object.keys(api.updateMovie.mock.calls[0][1]).filter((k) => k !== 'libraryId')).toEqual(['isFavorite'])
	})

	it('rolls back and reports the error when saving fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		const { showError } = await import('@nextcloud/dialogs')
		api.updateMovie.mockRejectedValue(new Error('nope'))

		expect(await store.toggleFavorite(1)).toBe(false)
		expect(store.movies[0].isFavorite).toBe(false)
		expect(showError).toHaveBeenCalled()
	})

	it('sends rapid clicks one after another and ends on the last one (#150 review)', async () => {
		const pending = []
		api.updateMovie.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))

		const first = store.toggleFavorite(1) // → true
		const second = store.toggleFavorite(1) // → false
		expect(store.movies[0].isFavorite).toBe(false)
		expect(api.updateMovie).toHaveBeenCalledTimes(1)

		pending[0]({ data: {} })
		await new Promise((resolve) => setTimeout(resolve, 0))
		expect(api.updateMovie).toHaveBeenCalledTimes(2)
		expect(api.updateMovie.mock.calls[1][1]).toEqual(expect.objectContaining({ isFavorite: false }))
		pending[1]({ data: {} })

		expect(await first).toBe(true)
		expect(await second).toBe(true)
		expect(store.movies[0].isFavorite).toBe(false)
	})

	it('a queued save still goes to the library of the click after a switch (#150 review)', async () => {
		const libraries = useLibrariesStore()
		libraries.libraries = [
			{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true },
			{ id: 2, name: 'Family', isPersonal: false, role: 'owner', permissionEdit: true },
		]
		libraries.activeLibraryId = 1
		const pending = []
		api.updateMovie.mockImplementation(() => new Promise((resolve) => pending.push(resolve)))

		store.toggleFavorite(1)
		const second = store.toggleFavorite(1)
		libraries.activeLibraryId = 2 // switch while the first save runs
		store.movies = [{ id: 1, title: 'Other library', isFavorite: true }]

		pending[0]({ data: {} })
		await new Promise((resolve) => setTimeout(resolve, 0))
		pending[1]({ data: {} })
		await second

		expect(api.updateMovie.mock.calls.map((c) => c[1].libraryId)).toEqual([1, 1])
		// The other library's list is not touched.
		expect(store.movies[0]).toEqual({ id: 1, title: 'Other library', isFavorite: true })
	})

	it('a list loaded while saving keeps the clicked state (#150 review)', async () => {
		let finishSave
		api.updateMovie.mockReturnValue(new Promise((resolve) => { finishSave = resolve }))
		api.getMovies.mockResolvedValue({ data: { movies: [{ id: 1, title: 'Heat', isFavorite: false }], total: 1, page: 1, totalPages: 1 } })

		const saved = store.toggleFavorite(1)
		await store.fetchAll() // the server still has the old value
		expect(store.movies[0].isFavorite).toBe(true)

		finishSave({ data: {} })
		await saved
		expect(store.movies[0].isFavorite).toBe(true)
	})

	it('a detail load that answers after the save keeps the saved favourite (#150 review)', async () => {
		let finishSave
		let answerDetail
		api.updateMovie.mockReturnValue(new Promise((resolve) => { finishSave = resolve }))
		api.getMovie.mockReturnValue(new Promise((resolve) => { answerDetail = resolve }))

		const saved = store.toggleFavorite(1) // click the heart …
		const detail = store.fetchOne(1) // … and open the movie right away
		finishSave({ data: {} })
		await saved
		answerDetail({ data: { movie: { id: 1, title: 'Heat', isFavorite: false } } }) // read before the save

		expect((await detail).isFavorite).toBe(true)
		expect(store.currentMovie.isFavorite).toBe(true)
	})

	it('a detail load started after the save trusts the server', async () => {
		api.updateMovie.mockResolvedValue({ data: {} })
		await store.toggleFavorite(1)
		api.getMovie.mockResolvedValue({ data: { movie: { id: 1, title: 'Heat', isFavorite: false } } })

		await store.fetchOne(1) // changed elsewhere since: the fresh answer wins

		expect(store.currentMovie.isFavorite).toBe(false)
	})

	it('Edit never writes the favourite in its PUT; an unchanged value sends nothing extra (#150 review)', async () => {
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 1, title: 'Heat 2', isFavorite: false } } })

		await store.update(1, { title: 'Heat 2', isFavorite: false })

		expect(api.updateMovie).toHaveBeenCalledTimes(1)
		expect(api.updateMovie.mock.calls[0][1]).not.toHaveProperty('isFavorite')
		expect(api.updateMovie.mock.calls[0][1]).toEqual(expect.objectContaining({ title: 'Heat 2' }))
	})

	it('Edit saves a changed favourite through the favourite saver', async () => {
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 1, title: 'Heat', isFavorite: false } } })

		await store.update(1, { title: 'Heat', isFavorite: true })

		const bodies = api.updateMovie.mock.calls.map((c) => c[1])
		expect(bodies.filter((b) => 'isFavorite' in b)).toEqual([expect.objectContaining({ isFavorite: true })])
		expect(bodies.filter((b) => 'title' in b).every((b) => !('isFavorite' in b))).toBe(true)
		expect(store.movies[0].isFavorite).toBe(true)
	})

	it('Edit while a heart save runs: server and tile end on the same, last value', async () => {
		const pending = []
		api.updateMovie.mockImplementation((id, body) => new Promise((resolve) => pending.push({ body, resolve })))

		store.toggleFavorite(1) // heart: true, still saving
		const edited = store.update(1, { title: 'Heat', isFavorite: false }) // the form unticked it

		// Resolve every request in the order it was sent until nothing is pending.
		for (let i = 0; i < pending.length; i++) {
			pending[i].resolve({ data: { movie: { id: 1, title: 'Heat', isFavorite: true } } })
			await new Promise((resolve) => setTimeout(resolve, 0))
		}
		await edited

		const favouriteWrites = pending.map((p) => p.body).filter((b) => 'isFavorite' in b)
		expect(favouriteWrites.map((b) => b.isFavorite)).toEqual([true, false]) // in order, last = false
		expect(store.movies[0].isFavorite).toBe(false)
	})

	it('Edit: a heart click while the form saves is not sent twice', async () => {
		let answer
		api.updateMovie.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 1 } } })

		const edited = store.update(1, { title: 'Heat', isFavorite: true })
		await store.toggleFavorite(1) // true as well
		answer({ data: { movie: { id: 1, title: 'Heat', isFavorite: false } } })
		await edited

		expect(api.updateMovie.mock.calls.filter((c) => 'isFavorite' in c[1])).toHaveLength(1)
		expect(store.movies[0].isFavorite).toBe(true)
	})

	it('Edit removes a favourite with the id from the route, a string', async () => {
		store.movies[0].isFavorite = true
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 1, title: 'Heat', isFavorite: true } } })

		await store.update('1', { title: 'Heat', isFavorite: false })

		expect(api.updateMovie.mock.calls[1]).toEqual([1, expect.objectContaining({ isFavorite: false })])
		expect(store.movies[0].isFavorite).toBe(false)
	})

	it.each([[true, false], [false, true]])('Edit compares with the freshly loaded title (%s), not an older list entry', async (loaded, wanted) => {
		store.movies[0].isFavorite = wanted // stale: changed on another device since
		store.currentMovie = { id: 1, title: 'Heat', isFavorite: loaded }
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 1, title: 'Heat', isFavorite: loaded } } })

		await store.update('1', { title: 'Heat', isFavorite: loaded }) // not touched
		expect(api.updateMovie).toHaveBeenCalledTimes(1)

		store.movies[0] = { ...store.movies[0], isFavorite: wanted }
		await store.update('1', { title: 'Heat', isFavorite: wanted })
		expect(api.updateMovie.mock.calls.at(-1)).toEqual([1, expect.objectContaining({ isFavorite: wanted })])
		expect(store.movies[0].isFavorite).toBe(wanted)
		expect(store.currentMovie.isFavorite).toBe(wanted)
	})

	it('Edit: two heart clicks while the form saves win, although they end on the old value', async () => {
		const before = store.movies[0].isFavorite
		let answer
		api.updateMovie.mockImplementationOnce(() => new Promise((resolve) => { answer = resolve }))
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 1 } } })

		const edited = store.update('1', { title: 'Heat', isFavorite: !before })
		await store.toggleFavorite(1)
		await store.toggleFavorite(1)
		answer({ data: { movie: { id: 1, title: 'Heat', isFavorite: before } } })
		await edited

		const writes = api.updateMovie.mock.calls.map((c) => c[1]).filter((b) => 'isFavorite' in b)
		expect(writes.map((b) => b.isFavorite)).toEqual([!before, before])
		expect(store.movies[0].isFavorite).toBe(before)
	})

	it('a rejected edit does not touch the favourite; a conflict is left to the caller', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		showError.mockClear()
		const onConflict = vi.fn()
		api.updateMovie.mockRejectedValue({ response: { status: 409 } })

		expect(await store.update(1, { title: 'Heat', isFavorite: true }, { onConflict })).toBeNull()
		expect(onConflict).toHaveBeenCalledTimes(1)
		expect(showError).not.toHaveBeenCalled()

		api.updateMovie.mockRejectedValue(new Error('nope'))
		expect(await store.update(1, { title: 'Heat', isFavorite: true }, { onConflict })).toBeNull()
		expect(onConflict).toHaveBeenCalledTimes(1)
		expect(showError).toHaveBeenCalledTimes(1)

		expect(api.updateMovie.mock.calls.some((c) => 'isFavorite' in c[1])).toBe(false)
		expect(store.movies[0].isFavorite).toBe(false)
	})

	it('ignores a movie that is not in the list', async () => {
		expect(await store.toggleFavorite(99)).toBe(false)
		expect(api.updateMovie).not.toHaveBeenCalled()
	})

	it('setFavorite saves a movie that is not in the loaded list (Dashboard tile) and tells listeners', async () => {
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 9, isFavorite: true } } })
		const seen = []
		const stop = store.onFavoriteApplied((id, value) => seen.push([id, value]))

		expect(await store.setFavorite(9, true, false)).toBe(true)
		expect(api.updateMovie).toHaveBeenCalledWith(9, expect.objectContaining({ isFavorite: true }))
		expect(seen).toEqual([[9, true], [9, true]]) // click, then confirmation
		expect(store.movies).toEqual([{ id: 1, title: 'Heat', isFavorite: false, lastRating: 9, lastWatchedAt: '2024-01-01' }])

		stop()
		await store.setFavorite(9, false, true)
		expect(seen).toHaveLength(2)
	})

	it('reconcileFavorites puts a value saved after the load started back on loaded items', async () => {
		api.updateMovie.mockResolvedValue({ data: { movie: { id: 9, isFavorite: true } } })
		const since = store.favoriteVersion()
		await store.setFavorite(9, true, false)

		expect(store.reconcileFavorites([{ id: 9, isFavorite: false }], since, null)).toEqual([{ id: 9, isFavorite: true }])
		expect(store.reconcileFavorites([{ id: 9, isFavorite: false }], store.favoriteVersion(), null)).toEqual([{ id: 9, isFavorite: false }])
	})
})
