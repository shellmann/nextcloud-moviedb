import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EditMovie from '@/views/EditMovie.vue'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useMoviesStore } from '@/stores/movies.js'

vi.mock('@nextcloud/vue', () => ({
	NcLoadingIcon: { template: '<span />' },
}))
vi.mock('@/components/MovieForm.vue', () => ({ default: { props: ['movie'], template: '<form class="movie-form" />' } }))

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
})
