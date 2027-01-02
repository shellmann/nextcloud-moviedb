import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EditMovie from '@/views/EditMovie.vue'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useMoviesStore } from '@/stores/movies.js'

vi.mock('@nextcloud/vue', () => ({
	NcLoadingIcon: { template: '<span />' },
	NcNoteCard: { template: '<div class="note"><slot /></div>' },
}))
vi.mock('@/components/MovieForm.vue', () => ({ default: { name: 'MovieForm', props: ['movie', 'saving'], emits: ['submit'], template: '<form class="movie-form"><slot name="note" /></form>' } }))

// KNOWN_BUGS #1 of the e2e tests: a direct load of the edit page asked the personal library,
// because the movie was fetched before the libraries (and so the active library) were known.
describe('EditMovie', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
	})

	it('fetches the movie only once the libraries are loaded', async () => {
		let ready
		const libraries = useLibrariesStore()
		libraries.whenReady = vi.fn(() => new Promise((resolve) => { ready = resolve }))
		const movies = useMoviesStore()
		movies.fetchOne = vi.fn(async (id) => { movies.currentMovie = { id: Number(id), title: 'Inception' } })

		const wrapper = mount(EditMovie, {
			props: { id: '7' },
			global: { mocks: { t: (app, text) => text, $router: { push: vi.fn(), back: vi.fn() } } },
		})
		await flushPromises()
		expect(movies.fetchOne).not.toHaveBeenCalled()

		libraries.activeLibraryId = 4
		ready()
		await flushPromises()
		expect(movies.fetchOne).toHaveBeenCalledWith('7')
		expect(wrapper.find('.movie-form').exists()).toBe(true)
	})

	describe('saving', () => {
		const movie = { id: 7, title: 'Inception', latestWatchId: 10, rating: 8, review: null, dateWatched: '2024-06-15', platformId: null, languageWatched: 'en' }
		let movies
		let push
		let wrapper

		beforeEach(async () => {
			useLibrariesStore().whenReady = async () => {}
			movies = useMoviesStore()
			movies.fetchOne = async () => { movies.currentMovie = { ...movie } }
			push = vi.fn()
			wrapper = mount(EditMovie, {
				props: { id: '7' },
				global: { mocks: { t: (app, text) => text, $router: { push, back: vi.fn() } } },
			})
			await flushPromises()
		})

		async function submit(data) {
			wrapper.findComponent({ name: 'MovieForm' }).vm.$emit('submit', { ...movie, ...data })
			await flushPromises()
		}

		it('explains a conflict, and saving again logs a new viewing', async () => {
			movies.update = vi.fn(async (id, data, { onConflict }) => {
				if (data.newViewing) { return { id: 7 } }
				onConflict()
				return null
			})

			await submit({ rating: 9 })
			expect(push).not.toHaveBeenCalled()
			expect(wrapper.find('[role="alert"] .note').text()).toContain('as a new viewing')
			expect(wrapper.findComponent({ name: 'MovieForm' }).props('saving')).toBe(false)

			await submit({ rating: 9 })
			expect(movies.update.mock.calls[1][1]).toEqual(expect.objectContaining({ rating: 9, newViewing: true }))
			expect(push).toHaveBeenCalledTimes(1)
		})

		it('sends only the edited fields of the viewing', async () => {
			movies.update = vi.fn(async () => ({ id: 7 }))

			await submit({ rating: 9 })

			const sent = movies.update.mock.calls[0][1]
			expect(sent).toEqual(expect.objectContaining({ rating: 9, latestWatchId: 10 }))
			for (const field of ['review', 'dateWatched', 'platformId', 'languageWatched', 'newViewing']) {
				expect(sent).not.toHaveProperty(field)
			}
		})

		it('leaves the viewing out when only the movie was edited', async () => {
			movies.update = vi.fn(async () => ({ id: 7 }))

			await submit({ title: 'Inception 2' })

			const sent = movies.update.mock.calls[0][1]
			expect(sent.title).toBe('Inception 2')
			for (const field of ['rating', 'review', 'dateWatched', 'platformId', 'languageWatched']) {
				expect(sent).not.toHaveProperty(field)
			}

			await submit({ rating: 9 })
			expect(movies.update.mock.calls[1][1]).not.toHaveProperty('title')
		})
	})
})
