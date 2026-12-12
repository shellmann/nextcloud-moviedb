import { beforeEach, describe, expect, it, vi } from 'vitest'
import { showWarning } from '@nextcloud/dialogs'
import { addSelected, addSelectedToWatchlist, BATCH_CONCURRENCY, reportBatchResult } from '@/composables/useBatchAdd.js'

vi.mock('@nextcloud/dialogs', () => ({
	showError: vi.fn(),
	showSuccess: vi.fn(),
	showWarning: vi.fn(),
}))

vi.mock('@/services/api.js', () => ({
	default: {
		getTmdbMovieDetails: vi.fn(),
		getTmdbSeriesDetails: vi.fn(),
	},
}))

import api from '@/services/api.js'

const movie = (id, title) => ({ mediaType: 'movie', item: { id, title } })
const show = (id, name) => ({ mediaType: 'series', item: { id, name } })

describe('addSelected', () => {
	beforeEach(() => {
		vi.clearAllMocks()
		api.getTmdbMovieDetails.mockImplementation(async (id) => ({ data: { movie: { id, title: `m${id}` } } }))
		api.getTmdbSeriesDetails.mockImplementation(async (id) => ({ data: { series: { id, name: `s${id}` } } }))
	})

	it('creates movies and shows without a watch date and reports each title', async () => {
		const createMovie = vi.fn().mockResolvedValue({ id: 1 })
		const createSeries = vi.fn().mockResolvedValue({ id: 2 })
		const progress = vi.fn()

		const result = await addSelected([movie(1, 'A'), show(2, 'B')], {
			language: 'de-DE', dateWatched: '', createMovie, createSeries, onProgress: progress,
		})

		expect(result).toEqual({ added: ['A', 'B'], duplicates: [], failed: [], failedEntries: [] })
		expect(createMovie.mock.calls[0][0]).toMatchObject({ tmdbId: 1, dateWatched: '' })
		expect(createSeries.mock.calls[0][0]).toMatchObject({ tmdbId: 2, watchedAt: null, isFavorite: false, language: 'de-DE' })
		expect(progress).toHaveBeenLastCalledWith(2, 2)
	})

	it('sorts duplicates and failures apart and keeps going', async () => {
		api.getTmdbMovieDetails.mockImplementation(async (id) => {
			if (id === 3) { throw new Error('TMDB down') }
			return { data: { movie: { id, title: `m${id}` } } }
		})
		const createMovie = vi.fn()
			.mockResolvedValueOnce({ duplicate: true, existingId: 9 })
			.mockResolvedValueOnce(null)
			.mockResolvedValue({ id: 5 })

		const result = await addSelected([movie(1, 'Dup'), movie(2, 'Null'), movie(3, 'Boom'), movie(4, 'Ok')], {
			language: 'en-US', dateWatched: '', createMovie, createSeries: vi.fn(),
		})

		expect(result.duplicates).toEqual(['Dup'])
		expect(result.failed.sort()).toEqual(['Boom', 'Null'])
		expect(result.added).toEqual(['Ok'])
	})

	it('never runs more than BATCH_CONCURRENCY titles at once', async () => {
		let running = 0
		let peak = 0
		const createMovie = vi.fn(async () => {
			running++
			peak = Math.max(peak, running)
			await new Promise((resolve) => setTimeout(resolve, 5))
			running--
			return { id: 1 }
		})

		const entries = Array.from({ length: 10 }, (_, i) => movie(i + 1, `T${i}`))
		const result = await addSelected(entries, { language: 'en-US', dateWatched: '', createMovie, createSeries: vi.fn() })

		expect(result.added).toHaveLength(10)
		expect(peak).toBeLessThanOrEqual(BATCH_CONCURRENCY)
		expect(peak).toBeGreaterThan(1)
	})
})

describe('addSelected when the page is left', () => {
	it('stops starting new titles', async () => {
		api.getTmdbMovieDetails.mockImplementation(async (id) => ({ data: { movie: { id, title: `m${id}` } } }))
		let leaving = false
		const createMovie = vi.fn(async () => {
			leaving = true
			return { id: 1 }
		})
		const entries = Array.from({ length: 12 }, (_, i) => movie(i + 1, `T${i}`))

		const result = await addSelected(entries, {
			language: 'en-US', dateWatched: '', createMovie, createSeries: vi.fn(), shouldStop: () => leaving,
		})

		// Only the titles already under way (at most the concurrency) finish
		expect(result.added.length).toBeLessThanOrEqual(BATCH_CONCURRENCY)
		expect(createMovie.mock.calls.length).toBeLessThan(12)
	})
})

describe('addSelectedToWatchlist', () => {
	beforeEach(() => {
		vi.clearAllMocks()
		api.getTmdbSeriesDetails.mockImplementation(async (id) => ({
			data: { series: { id, name: `s${id}`, first_air_date: '2020-01-01', genres: [{ id: 18 }] } },
		}))
	})

	it('adds movies from the search result without a TMDB call and shows with their details', async () => {
		const create = vi.fn().mockResolvedValue({ item: {} })
		const movieEntry = { mediaType: 'movie', item: { id: 7, title: 'Alien', release_date: '1979-05-25', genre_ids: [27] } }

		const result = await addSelectedToWatchlist([movieEntry, show(8, 'Show')], { language: 'en-US', create })

		expect(result.added).toEqual(['Alien', 'Show'])
		expect(api.getTmdbMovieDetails).not.toHaveBeenCalled()
		const calls = create.mock.calls.map((c) => c[0])
		expect(calls.find((c) => c.tmdbId === 7)).toMatchObject({ mediaType: 'movie', releaseDate: '1979-05-25', genreIds: [27] })
		expect(calls.find((c) => c.tmdbId === 8)).toMatchObject({ mediaType: 'series', title: 's8', releaseDate: '2020-01-01', genreIds: [18] })
	})

	it('reports a duplicate and a failure', async () => {
		const create = vi.fn().mockResolvedValueOnce({ duplicate: true }).mockResolvedValueOnce(null)
		const result = await addSelectedToWatchlist([movie(1, 'A'), movie(2, 'B')], { language: 'en-US', create })
		expect(result.duplicates).toEqual(['A'])
		expect(result.failed).toEqual(['B'])
	})
})

describe('reportBatchResult', () => {
	beforeEach(() => vi.clearAllMocks())

	it('says where the titles went when the library was switched meanwhile', () => {
		reportBatchResult({ added: ['A'], duplicates: [], failed: [] }, 'Family')
		expect(showWarning).toHaveBeenCalledWith(expect.stringContaining('Family'))
	})

	it('stays quiet about the library when it was not switched', () => {
		reportBatchResult({ added: ['A'], duplicates: [], failed: [], failedEntries: [] })
		expect(showWarning).not.toHaveBeenCalled()
	})
})
