import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import ImportList from '@/views/ImportList.vue'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useMoviesStore } from '@/stores/movies.js'
import { useSettingsStore } from '@/stores/settings.js'
import { useWatchlistStore } from '@/stores/watchlist.js'
import { expectNoAxeViolations } from '../a11y.js'

vi.mock('@nextcloud/vue', () => ({
	NcButton: { template: '<button type="button"><slot /></button>' },
	NcLoadingIcon: { template: '<span />' },
	NcNoteCard: { template: '<div><slot /></div>' },
	NcCheckboxRadioSwitch: {
		props: ['modelValue', 'type', 'value'],
		emits: ['update:modelValue'],
		template: '<label><input :type="type === \'radio\' ? \'radio\' : \'checkbox\'" :checked="type === \'radio\' ? modelValue === value : modelValue" @change="$emit(\'update:modelValue\', type === \'radio\' ? value : $event.target.checked)"><slot /></label>',
	},
}))
vi.mock('@nextcloud/dialogs', () => ({ showError: vi.fn(), showSuccess: vi.fn(), showWarning: vi.fn() }))
vi.mock('@/components/ApiKeyAdminHint.vue', () => ({ default: { template: '<span />' } }))
vi.mock('@/services/api.js', () => ({
	default: {
		searchTmdb: vi.fn(),
		searchTmdbSeries: vi.fn(),
		getTmdbMovieDetails: vi.fn(),
		getTmdbSeriesDetails: vi.fn(),
	},
}))

import api from '@/services/api.js'
import { showError } from '@nextcloud/dialogs'

const MATRIX = { id: 603, title: 'The Matrix', release_date: '1999-03-30', poster_path: '/m.jpg' }
const CHERNOBYL = { id: 87108, name: 'Chernobyl', first_air_date: '2019-05-06', poster_path: null }

function mountView(libraryRole = 'owner') {
	const libraries = useLibrariesStore()
	libraries.libraries = [{ id: 1, name: 'Personal', role: libraryRole, permissionEdit: libraryRole === 'owner' }]
	libraries.activeLibraryId = 1
	const settings = useSettingsStore()
	settings.hasApiKey = true
	settings.defaultLanguage = 'en-US'
	return mount(ImportList, {
		global: {
			stubs: { Upload: true, Download: true },
			mocks: { t: (app, text, vars = {}) => text.replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? `{${k}}`), $router: { push: vi.fn() } },
		},
	})
}

async function chooseFile(wrapper, text, name = 'list.csv') {
	const input = wrapper.find('input[type="file"]')
	const file = new File([text], name, { type: 'text/csv' })
	Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
	await input.trigger('change')
	await flushPromises()
}

describe('ImportList', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		api.searchTmdb.mockImplementation(async (query) => ({ data: { results: query === 'The Matrix' ? [MATRIX] : [] } }))
		api.searchTmdbSeries.mockImplementation(async (query) => ({ data: { results: query === 'Chernobyl' ? [CHERNOBYL] : [] } }))
	})

	it('explains itself, has no violations and does not search before a file is chosen', async () => {
		const wrapper = mountView()
		expect(wrapper.text()).toContain('Import a list of titles')
		expect(api.searchTmdb).not.toHaveBeenCalled()
		await expectNoAxeViolations(wrapper)
	})

	it('says which library the titles go to', () => {
		const wrapper = mountView()
		expect(wrapper.find('.library-line').text()).toBe('The titles are added to the library “Personal”.')
	})

	it('keeps naming the library of a running batch when another one is switched to', async () => {
		api.getTmdbMovieDetails.mockResolvedValue({ data: { movie: { id: 603, title: 'The Matrix', genres: [] } } })
		const wrapper = mountView()
		const libraries = useLibrariesStore()
		libraries.libraries.push({ id: 2, name: 'Family', role: 'owner', permissionEdit: true })
		let finish
		useMoviesStore().create = vi.fn(() => new Promise((resolve) => { finish = resolve }))
		await chooseFile(wrapper, 'The Matrix (1999)')
		await wrapper.findAll('button').find((b) => b.text() === 'Add selected').trigger('click')
		await flushPromises()

		libraries.activeLibraryId = 2
		await flushPromises()
		expect(wrapper.find('.library-line').text()).toContain('“Personal”')

		finish({ id: 1 })
		await flushPromises()
	})

	it('shows a notice instead of the form for a viewer', () => {
		const wrapper = mountView('viewer')
		expect(wrapper.find('input[type="file"]').exists()).toBe(false)
		expect(wrapper.text()).toContain('view-only')
	})

	it('looks up the rows, preselects sure matches and lists the rest', async () => {
		const wrapper = mountView()
		await chooseFile(wrapper, 'title,year,type\nThe Matrix,1999,movie\nChernobyl,2019,tv\nNoSuchThing,,')

		const rows = wrapper.findAll('.review-row')
		expect(rows).toHaveLength(2)
		expect(rows.every((r) => r.find('input[type="checkbox"]').element.checked)).toBe(true)
		// A row with a type searches only that type
		expect(api.searchTmdb).toHaveBeenCalledTimes(2) // The Matrix + NoSuchThing (no type)
		expect(api.searchTmdbSeries).toHaveBeenCalledTimes(2) // Chernobyl + NoSuchThing
		expect(wrapper.find('.missing').text()).toContain('NoSuchThing')
		expect(wrapper.text()).toContain('2 of 2 selected.')
		await expectNoAxeViolations(wrapper)
	})

	it('does not preselect a doubtful match', async () => {
		api.searchTmdb.mockResolvedValue({ data: { results: [MATRIX] } })
		const wrapper = mountView()
		await chooseFile(wrapper, 'Matrx\n')
		const row = wrapper.find('.review-row')
		expect(row.classes()).toContain('unsure')
		expect(row.find('input[type="checkbox"]').element.checked).toBe(false)
		expect(wrapper.text()).toContain('Not sure, please check')
	})

	it('adds the checked titles with their own watch date and the library from the start', async () => {
		api.getTmdbMovieDetails.mockResolvedValue({ data: { movie: { id: 603, title: 'The Matrix', genres: [] } } })
		const wrapper = mountView()
		const movies = useMoviesStore()
		movies.create = vi.fn(async () => ({ id: 1 }))
		await chooseFile(wrapper, 'title,year,type,watched\nThe Matrix,1999,movie,2023-05-17')

		const add = wrapper.findAll('button').find((b) => b.text() === 'Add selected')
		await add.trigger('click')
		await flushPromises()

		expect(movies.create).toHaveBeenCalledTimes(1)
		const [data, options] = movies.create.mock.calls[0]
		expect(data).toMatchObject({ tmdbId: 603, dateWatched: '2023-05-17' })
		expect(options).toMatchObject({ silent: true, libraryId: 1 })
		// Everything went in: back to the list
		expect(wrapper.vm.$router.push).toHaveBeenCalledWith({ name: 'movies' })
	})

	it('puts titles on the watchlist when asked to', async () => {
		const wrapper = mountView()
		const watchlist = useWatchlistStore()
		watchlist.create = vi.fn(async () => ({ id: 1 }))
		await chooseFile(wrapper, 'The Matrix (1999)')
		const radios = wrapper.findAll('input[type="radio"]')
		await radios[1].trigger('change')
		await wrapper.findAll('button').find((b) => b.text() === 'Add selected').trigger('click')
		await flushPromises()

		expect(watchlist.create).toHaveBeenCalledTimes(1)
		expect(watchlist.create.mock.calls[0][0]).toMatchObject({ tmdbId: 603, mediaType: 'movie' })
	})

	it('keeps a title that could not be added in the list', async () => {
		api.getTmdbMovieDetails.mockResolvedValue({ data: { movie: { id: 603, title: 'The Matrix', genres: [] } } })
		const wrapper = mountView()
		useMoviesStore().create = vi.fn(async () => null)
		await chooseFile(wrapper, 'The Matrix (1999)')
		await wrapper.findAll('button').find((b) => b.text() === 'Add selected').trigger('click')
		await flushPromises()

		expect(wrapper.findAll('.review-row')).toHaveLength(1)
		expect(wrapper.vm.$router.push).not.toHaveBeenCalled()
	})

	it('keeps only the failed one when two rows share a title', async () => {
		const heat = (id, year) => ({ id, title: 'Heat', release_date: `${year}-01-01` })
		api.searchTmdb.mockResolvedValue({ data: { results: [heat(1, 1995), heat(2, 1986)] } })
		api.getTmdbMovieDetails.mockImplementation(async (id) => ({ data: { movie: { id, title: 'Heat', genres: [] } } }))
		const wrapper = mountView()
		useMoviesStore().create = vi.fn(async (data) => (data.tmdbId === 1 ? null : { id: 9 }))
		await chooseFile(wrapper, 'Heat (1995)\nHeat (1986)')
		expect(wrapper.findAll('.review-row')).toHaveLength(2)
		await wrapper.findAll('button').find((b) => b.text() === 'Add selected').trigger('click')
		await flushPromises()

		// The 1986 one went in, only the 1995 one stays
		const rows = wrapper.findAll('.review-row')
		expect(rows).toHaveLength(1)
		expect(rows[0].text()).toContain('1995')
	})

	it('goes back to the list when everything was already there', async () => {
		api.getTmdbMovieDetails.mockResolvedValue({ data: { movie: { id: 603, title: 'The Matrix', genres: [] } } })
		const wrapper = mountView()
		useMoviesStore().create = vi.fn(async () => ({ duplicate: true }))
		await chooseFile(wrapper, 'The Matrix (1999)')
		await wrapper.findAll('button').find((b) => b.text() === 'Add selected').trigger('click')
		await flushPromises()

		expect(wrapper.vm.$router.push).toHaveBeenCalledWith({ name: 'movies' })
	})

	it('reports a file without titles', async () => {
		const wrapper = mountView()
		await chooseFile(wrapper, '\n# nothing\n')
		expect(showError).toHaveBeenCalled()
		expect(wrapper.find('.review').exists()).toBe(false)
	})
})
