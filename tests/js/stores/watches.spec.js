import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useWatchesStore } from '@/stores/watches.js'

vi.mock('@/services/api.js', () => ({
	default: {
		getWatches: vi.fn(),
		createWatch: vi.fn(),
		updateWatch: vi.fn(),
		deleteWatch: vi.fn(),
	},
}))

import api from '@/services/api.js'

describe('Watches Store', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		store = useWatchesStore()
		vi.clearAllMocks()
	})

	describe('initial state', () => {
		it('should have empty watches array', () => {
			expect(store.watches).toEqual([])
		})

		it('should have loading set to false', () => {
			expect(store.loading).toBe(false)
		})

		it('should have null movieId', () => {
			expect(store.movieId).toBeNull()
		})
	})

	describe('fetchForMovie', () => {
		it('should load watches and set movieId', async () => {
			const watches = [
				{ id: 1, movieId: 42, watchedAt: '2026-08-01', rating: 8 },
				{ id: 2, movieId: 42, watchedAt: '2025-12-20', rating: 7 },
			]
			api.getWatches.mockResolvedValue({ data: { watches } })

			await store.fetchForMovie(42)

			expect(api.getWatches).toHaveBeenCalledWith(42, undefined)
			expect(store.watches).toEqual(watches)
			expect(store.movieId).toBe(42)
			expect(store.loading).toBe(false)
		})

		it('keeps the newest movie when an older answer arrives late and never shows the previous history', async () => {
			let answerFirst
			api.getWatches.mockImplementationOnce(() => new Promise((resolve) => { answerFirst = resolve }))
			api.getWatches.mockResolvedValueOnce({ data: { watches: [{ id: 2, movieId: 6 }] } })
			store.watches = [{ id: 9, movieId: 4 }]
			store.movieId = 4

			const first = store.fetchForMovie(5)
			expect(store.watches).toEqual([])
			await store.fetchForMovie(6)
			answerFirst({ data: { watches: [{ id: 1, movieId: 5 }] } })
			await first

			expect(store.movieId).toBe(6)
			expect(store.watches).toEqual([{ id: 2, movieId: 6 }])
		})

		it('should show error on failure', async () => {
			api.getWatches.mockRejectedValue(new Error('Network error'))

			await store.fetchForMovie(1)

			expect(store.watches).toEqual([])
		})
	})

	describe('create', () => {
		it('should prepend new watch to list', async () => {
			const newWatch = { id: 3, movieId: 42, watchedAt: '2026-08-24', rating: 9 }
			api.createWatch.mockResolvedValue({ data: { watch: newWatch } })
			store.movieId = 42
			store.watches = [{ id: 1, movieId: 42, watchedAt: '2025-01-01', rating: 7 }]

			const result = await store.create(42, { watchedAt: '2026-08-24', rating: 9 })

			expect(result).toEqual(newWatch)
			expect(store.watches[0]).toEqual(newWatch)
			expect(store.watches).toHaveLength(2)
		})

		it('leaves the history of another movie opened meanwhile alone', async () => {
			let answer
			api.createWatch.mockReturnValue(new Promise((resolve) => { answer = resolve }))
			store.movieId = 42
			const created = store.create(42, { rating: 9 })
			store.movieId = 43
			store.watches = [{ id: 7, movieId: 43 }]
			answer({ data: { watch: { id: 3, movieId: 42, rating: 9 } } })

			expect(await created).toEqual(expect.objectContaining({ id: 3 }))
			expect(store.watches.map((w) => w.id)).toEqual([7])
		})

		it('should return null on failure', async () => {
			api.createWatch.mockRejectedValue(new Error('Server error'))

			const result = await store.create(42, {})

			expect(result).toBeNull()
		})
	})

	describe('update', () => {
		it('should replace the updated watch in the list', async () => {
			const original = { id: 1, movieId: 42, watchedAt: '2026-01-01', rating: 5 }
			const updated = { id: 1, movieId: 42, watchedAt: '2026-01-01', rating: 8 }
			store.watches = [original]
			api.updateWatch.mockResolvedValue({ data: { watch: updated } })

			await store.update(42, 1, { rating: 8 })

			expect(store.watches[0].rating).toBe(8)
		})
	})

	// Without this, a viewing whose date was cleared kept its place until the next reload.
	describe('order', () => {
		const older = { id: 1, movieId: 42, watchedAt: '2024-06-15' }
		const newer = { id: 2, movieId: 42, watchedAt: '2025-03-20' }

		it('moves a viewing to the end when its date is cleared, and back when it is set again', async () => {
			store.watches = [newer, older]
			api.updateWatch.mockResolvedValueOnce({ data: { watch: { ...newer, watchedAt: null } } })
			await store.update(42, 2, { watchedAt: null })
			expect(store.watches.map((w) => w.id)).toEqual([1, 2])

			api.updateWatch.mockResolvedValueOnce({ data: { watch: newer } })
			await store.update(42, 2, { watchedAt: '2025-03-20' })
			expect(store.watches.map((w) => w.id)).toEqual([2, 1])
		})

		it('puts a new viewing without a date last', async () => {
			store.watches = [newer, older]
			api.createWatch.mockResolvedValue({ data: { watch: { id: 3, movieId: 42, watchedAt: null } } })
			store.movieId = 42
			await store.create(42, {})
			expect(store.watches.map((w) => w.id)).toEqual([2, 1, 3])
		})
	})

	describe('delete', () => {
		it('should remove the deleted watch from the list', async () => {
			store.watches = [
				{ id: 1, movieId: 42, watchedAt: '2026-01-01' },
				{ id: 2, movieId: 42, watchedAt: '2025-01-01' },
			]
			api.deleteWatch.mockResolvedValue({})

			const result = await store.delete(42, 1)

			expect(result).toBe(true)
			expect(store.watches).toHaveLength(1)
			expect(store.watches[0].id).toBe(2)
		})
	})
})
