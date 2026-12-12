import { beforeEach, describe, expect, it, vi } from 'vitest'
import { addSelected, BATCH_CONCURRENCY } from '@/composables/useBatchAdd.js'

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

		expect(result).toEqual({ added: ['A', 'B'], duplicates: [], failed: [] })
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
