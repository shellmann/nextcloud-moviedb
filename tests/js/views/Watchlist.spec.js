import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'
import Watchlist from '@/views/Watchlist.vue'
import { expectNoAxeViolations } from '../a11y.js'
import api from '@/services/api.js'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useSettingsStore } from '@/stores/settings.js'
import { useWatchlistStore } from '@/stores/watchlist.js'

vi.mock('@/components/WatchlistPicker.vue', () => ({ default: { template: '<div />' } }))

vi.mock('@nextcloud/vue', () => ({
	NcButton: { emits: ['click'], template: '<button class="nc-button" @click="$emit(\'click\')"><slot /></button>' },
	NcDialog: {
		props: ['open', 'name'],
		emits: ['update:open'],
		template: '<div v-if="open" class="nc-dialog" role="dialog" :aria-label="name"><slot /><slot name="actions" /></div>',
	},
	NcEmptyContent: { template: '<div />' },
	NcLoadingIcon: { template: '<span />' },
	NcModal: { template: '<div class="nc-modal"><slot /></div>' },
	// Declares the props so they don't fall through as (invalid aria-*) attributes.
	NcSelect: { props: ['modelValue', 'options', 'placeholder', 'ariaLabelCombobox', 'clearable', 'multiple', 'label', 'inputLabel'], template: '<div />' },
	// Like the real NcTextField with label-outside: an input with the given id and no label of its own.
	NcTextField: { props: ['modelValue', 'id', 'label', 'labelOutside'], template: '<span><input :id="id || \'nc-input\'" :value="modelValue"><label v-if="label && !labelOutside" :for="id || \'nc-input\'">{{ label }}</label></span>' },
}))

const IconStub = { template: '<span />' }

const routerReplace = vi.fn()

function mountView(query = {}, route = { path: '/watchlist', query }) {
	return mount(Watchlist, {
		global: {
			stubs: {
				Check: IconStub,
				Close: IconStub,
				Delete: IconStub,
				FerrisWheel: IconStub,
				Pencil: IconStub,
				PlaylistPlay: IconStub,
				Plus: IconStub,
				TelevisionPlay: IconStub,
			},
			mocks: { t: (app, text, vars) => text.replace(/{(\w+)}/g, (m, key) => vars?.[key] ?? m), $router: { push: vi.fn(), replace: routerReplace }, $route: route },
		},
	})
}

describe('Watchlist "New date" badge', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		store = useWatchlistStore()
		store.fetchAll = vi.fn().mockResolvedValue()
		store.acknowledgeReleaseDate = vi.fn().mockResolvedValue(true)
		store.items = [
			{ id: 1, title: 'Heat 2', mediaType: 'movie', priority: 0, releaseDate: '2027-03-12', releaseDateNews: true },
			{ id: 2, title: 'Dune', mediaType: 'movie', priority: 0, releaseDate: '2021-09-15', releaseDateNews: false },
		]
	})

	it('shows the badge only on items with news', async () => {
		const wrapper = mountView()
		await flushPromises()

		const badges = wrapper.findAll('.date-news-badge')
		expect(badges).toHaveLength(1)
		expect(badges[0].text()).toContain('New date')
		expect(wrapper.findAll('.watchlist-item')[0].find('.date-news-badge').exists()).toBe(true)
	})

	it('dismisses the badge through the store', async () => {
		const wrapper = mountView()
		await flushPromises()

		await wrapper.find('.date-news-dismiss').trigger('click')

		expect(store.acknowledgeReleaseDate).toHaveBeenCalledWith(1)
	})

	it('hides the dismiss button from users without edit permission', async () => {
		useLibrariesStore().libraries = [{ id: 1, name: 'Shared', isPersonal: false, role: 'member', permissionEdit: false }]
		const wrapper = mountView()
		await flushPromises()

		expect(wrapper.find('.date-news-badge').exists()).toBe(true)
		expect(wrapper.find('.date-news-dismiss').exists()).toBe(false)
	})
})

describe('Watchlist link from a notification (?item=)', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		const store = useWatchlistStore()
		store.fetchAll = vi.fn().mockResolvedValue()
		store.items = [
			{ id: 1, title: 'Heat 2', mediaType: 'movie', priority: 0, releaseDate: '2027-03-12' },
			{ id: 2, title: 'Dune', mediaType: 'movie', priority: 0, releaseDate: '2021-09-15' },
		]
		Element.prototype.scrollIntoView = vi.fn()
	})

	it('scrolls to, focuses and highlights the linked entry', async () => {
		const wrapper = mountView({ item: '2' })
		await flushPromises()

		const entry = wrapper.find('#watchlist-item-2')
		expect(entry.classes()).toContain('watchlist-item--highlight')
		expect(wrapper.find('#watchlist-item-1').classes()).not.toContain('watchlist-item--highlight')
		expect(entry.attributes('tabindex')).toBe('-1')
		expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
		// the stale ?item= is dropped from the URL
		expect(routerReplace).toHaveBeenCalledWith({ path: '/watchlist', query: {} })
	})

	it('ignores an item that is not in the list', async () => {
		const wrapper = mountView({ item: '99' })
		await flushPromises()

		expect(wrapper.findAll('.watchlist-item--highlight')).toHaveLength(0)
	})
})

describe('Watchlist link to an entry on a later page', () => {
	let store
	const pages = {
		1: [{ id: 1, title: 'Heat 2', mediaType: 'movie', priority: 0 }],
		2: [{ id: 60, title: 'Dune', mediaType: 'movie', priority: 0 }],
	}

	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		store = useWatchlistStore()
		store.totalPages = 2
		store.fetchAll = vi.fn(async () => { store.items = pages[store.page] })
		Element.prototype.scrollIntoView = vi.fn()
	})

	it('looks through the pages until the entry shows up', async () => {
		const wrapper = mountView({ item: '60' })
		await flushPromises()

		expect(store.page).toBe(2)
		expect(wrapper.find('#watchlist-item-60').classes()).toContain('watchlist-item--highlight')
	})

	it('goes back to the first page when the entry does not exist any more', async () => {
		const wrapper = mountView({ item: '999' })
		await flushPromises()

		expect(store.page).toBe(1)
		expect(wrapper.findAll('.watchlist-item--highlight')).toHaveLength(0)
	})
})

describe('Watchlist already open when a link arrives', () => {
	let store
	const pages = {
		1: [{ id: 1, title: 'Heat 2', mediaType: 'movie', priority: 0 }],
		2: [{ id: 60, title: 'Dune', mediaType: 'movie', priority: 0 }],
	}

	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		store = useWatchlistStore()
		store.totalPages = 2
		store.fetchAll = vi.fn(async () => { store.items = pages[store.page] })
		Element.prototype.scrollIntoView = vi.fn()
	})

	it('reloads and reveals the entry when ?item= is added to the open route', async () => {
		const route = reactive({ path: '/watchlist', query: {} })
		const wrapper = mountView({}, route)
		await flushPromises()
		expect(wrapper.findAll('.watchlist-item--highlight')).toHaveLength(0)

		route.query = { item: '60' }
		await flushPromises()

		expect(wrapper.find('#watchlist-item-60').classes()).toContain('watchlist-item--highlight')
	})

	it('a newer user action cancels the search for the linked entry', async () => {
		let releasePage2
		store.fetchAll = vi.fn(async () => {
			if (store.page === 2) {
				await new Promise((resolve) => { releasePage2 = resolve })
			}
			store.items = pages[store.page]
		})
		const wrapper = mountView({ item: '60' })
		await flushPromises()
		expect(store.page).toBe(2)

		wrapper.vm.onTypeChange(null) // the user picks another filter while the scan waits
		releasePage2()
		await flushPromises()

		expect(wrapper.findAll('.watchlist-item--highlight')).toHaveLength(0)
		// the filter change reset the page itself; the old scan did not move it again
		expect(store.page).toBe(1)
	})
})

describe('Watchlist cold links and removed links', () => {
	let store
	let libraries
	const pages = {
		1: [{ id: 1, title: 'Heat 2', mediaType: 'movie', priority: 0 }],
		2: [{ id: 60, title: 'Dune', mediaType: 'movie', priority: 0 }],
	}

	beforeEach(() => {
		setActivePinia(createPinia())
		libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = null
		store = useWatchlistStore()
		store.totalPages = 2
		store.fetchAll = vi.fn(async () => { store.items = pages[store.page] })
		Element.prototype.scrollIntoView = vi.fn()
	})

	it('a cold link survives the libraries finishing to load (the active library appears meanwhile)', async () => {
		let ready
		libraries.whenReady = vi.fn(() => new Promise((resolve) => { ready = resolve }))
		const wrapper = mountView({ item: '60' })
		await flushPromises()

		libraries.activeLibraryId = 1 // the initial library load switches the library
		await flushPromises()
		ready()
		await flushPromises()

		expect(wrapper.find('#watchlist-item-60').classes()).toContain('watchlist-item--highlight')
	})

	it('removing ?item= from the URL ends a running search', async () => {
		libraries.whenReady = vi.fn().mockResolvedValue()
		let releasePage2
		store.fetchAll = vi.fn(async () => {
			if (store.page === 2) {
				await new Promise((resolve) => { releasePage2 = resolve })
			}
			store.items = pages[store.page]
		})
		const route = reactive({ path: '/watchlist', query: { item: '60' } })
		const wrapper = mountView({}, route)
		await flushPromises()

		const callsBefore = store.fetchAll.mock.calls.length
		route.query = {} // back to the plain watchlist while page 2 is still loading
		await flushPromises()
		releasePage2()
		await flushPromises()

		expect(wrapper.findAll('.watchlist-item--highlight')).toHaveLength(0)
		// a fresh request for the list replaces the page the scan had moved to
		expect(store.fetchAll.mock.calls.length).toBeGreaterThan(callsBefore)
		// ... for the page the user was on, not the one the scan had moved to
		expect(store.page).toBe(1)
	})

	it('a stale scan does not restore its start page after the user chose another page or filter', async () => {
		libraries.whenReady = vi.fn().mockResolvedValue()
		let releasePage2
		store.fetchAll = vi.fn(async () => {
			if (store.page === 2) {
				await new Promise((resolve) => { releasePage2 = resolve })
			}
			store.items = pages[store.page]
		})
		const route = reactive({ path: '/watchlist', query: { item: '60' } })
		const wrapper = mountView({}, route)
		await flushPromises()

		wrapper.vm.onTypeChange(null) // the user's own choice takes over while the scan waits
		releasePage2()
		await flushPromises()
		const callsBefore = store.fetchAll.mock.calls.length
		route.query = {} // the link is removed later
		await flushPromises()

		expect(store.fetchAll.mock.calls.length).toBe(callsBefore) // nothing is requested behind the user's back
		expect(wrapper.exists()).toBe(true)
	})
})

describe('Watchlist "Mark as Watched" date (#137)', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		const store = useWatchlistStore()
		store.fetchAll = vi.fn().mockResolvedValue()
		store.items = [{ id: 1, title: 'Dune', mediaType: 'movie', priority: 0 }]
	})

	it('starts with today by default', async () => {
		vi.useFakeTimers()
		vi.setSystemTime(new Date(2026, 10, 23, 12))
		const wrapper = mountView()
		await wrapper.vm.openWatchedModal({ id: 1, title: 'Dune', mediaType: 'movie' })
		expect(wrapper.vm.watchedData.dateWatched).toBe('2026-11-23')
		vi.useRealTimers()
	})

	it('starts empty when prefilling is switched off', async () => {
		useSettingsStore().prefillWatchDate = false
		const wrapper = mountView()
		await wrapper.vm.openWatchedModal({ id: 1, title: 'Dune', mediaType: 'movie' })
		expect(wrapper.vm.watchedData.dateWatched).toBe('')
	})

	// KNOWN_BUGS #4 of the e2e tests: the date field had a <label> that was not tied to it.
	it('ties the "Date Watched" label to its field', async () => {
		const wrapper = mountView()
		await flushPromises()
		await wrapper.vm.openWatchedModal({ id: 1, title: 'Dune', mediaType: 'movie' })
		await flushPromises()

		const modal = wrapper.find('.watched-modal')
		const input = modal.find('input')
		expect(modal.find(`label[for="${input.attributes('id')}"]`).text()).toBe('Date Watched')
		await expectNoAxeViolations(modal)
	})
})

describe('Watchlist "Add to TV Shows" double-click (#147)', () => {
	let store

	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		store = useWatchlistStore()
		store.fetchAll = vi.fn().mockResolvedValue()
		store.items = [{ id: 5, title: 'Silo', mediaType: 'series', priority: 0 }]
	})

	it('starts the import only once while it runs, and again after it ended', async () => {
		let finish
		store.moveToWatched = vi.fn().mockReturnValueOnce(new Promise((resolve) => { finish = resolve }))
		const wrapper = mountView()
		const item = { id: 5, title: 'Silo', mediaType: 'series' }

		const first = wrapper.vm.openWatchedModal(item)
		await wrapper.vm.openWatchedModal(item)
		expect(store.moveToWatched).toHaveBeenCalledTimes(1)

		finish(null)
		await first
		store.moveToWatched.mockResolvedValueOnce(null)
		await wrapper.vm.openWatchedModal(item)
		expect(store.moveToWatched).toHaveBeenCalledTimes(2)
	})
})

describe('Watchlist "Where to watch"', () => {
	let libraries
	const offers = { region: 'DE', link: 'https://www.themoviedb.org/movie/1/watch', stream: [{ id: 8, name: 'Netflix', logoPath: null }], free: [], rent: [], buy: [] }
	const watchButton = (wrapper, title) => wrapper.find(`button[aria-label="Where to watch: ${title}"]`)

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.restoreAllMocks()
		libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		useSettingsStore().defaultLanguage = 'de-DE'
		const store = useWatchlistStore()
		store.fetchAll = vi.fn().mockResolvedValue()
		store.items = [
			{ id: 1, title: 'Heat 2', mediaType: 'movie', tmdbId: 101, priority: 0 },
			{ id: 2, title: 'Severance', mediaType: 'series', tmdbId: 95396, priority: 0 },
			{ id: 3, title: 'Home video', mediaType: 'movie', tmdbId: null, priority: 0 },
		]
	})

	it('offers the button only for entries with a TMDB id, also to read-only members', async () => {
		libraries.libraries = [{ id: 1, name: 'Shared', isPersonal: false, role: 'viewer', permissionEdit: false }]
		const extras = vi.spyOn(api, 'getTmdbExtras')
		const wrapper = mountView()
		await flushPromises()

		expect(watchButton(wrapper, 'Heat 2').exists()).toBe(true)
		expect(watchButton(wrapper, 'Severance').exists()).toBe(true)
		expect(watchButton(wrapper, 'Home video').exists()).toBe(false)
		expect(extras).not.toHaveBeenCalled() // nothing is loaded with the list
	})

	it('loads the offers of one entry when opened and shows them', async () => {
		let answer
		const extras = vi.spyOn(api, 'getTmdbExtras').mockReturnValue(new Promise((resolve) => { answer = resolve }))
		const wrapper = mountView()
		await flushPromises()

		await watchButton(wrapper, 'Severance').trigger('click')
		await flushPromises()
		expect(wrapper.find('.nc-dialog').text()).toContain('Loading streaming offers…')
		answer({ data: { trailer: null, watch: offers } })
		await flushPromises()

		expect(extras).toHaveBeenCalledTimes(1)
		expect(extras).toHaveBeenCalledWith('tv', '95396', 'de-DE')
		const dialog = wrapper.find('.nc-dialog')
		expect(dialog.attributes('aria-label')).toBe('Where to watch: Severance')
		expect(dialog.text()).toContain('Netflix')
		await expectNoAxeViolations(dialog)
	})

	it('tells a failed load apart from a title without offers', async () => {
		vi.spyOn(api, 'getTmdbExtras').mockRejectedValue(new Error('Bad Gateway'))
		const wrapper = mountView()
		await flushPromises()

		await watchButton(wrapper, 'Heat 2').trigger('click')
		await flushPromises()
		const text = wrapper.find('.nc-dialog').text()
		expect(text).toContain('The streaming offers could not be loaded. Please try again later.')
		expect(text).not.toContain('No streaming offers known.')
	})

	it('asks for a TMDB key when none is set', async () => {
		vi.spyOn(api, 'getTmdbExtras').mockResolvedValue({ data: { trailer: null, watch: null, reason: 'no_api_key' } })
		const wrapper = mountView()
		await flushPromises()

		await watchButton(wrapper, 'Heat 2').trigger('click')
		await flushPromises()
		const text = wrapper.find('.nc-dialog').text()
		expect(text).toContain('Add a TMDB API key in the settings to see where to watch.')
		expect(text).not.toContain('No streaming offers known.')
	})

	it('says "no offers" only for a title TMDB knows without offers', async () => {
		vi.spyOn(api, 'getTmdbExtras').mockResolvedValue({ data: { trailer: null, watch: null } })
		const wrapper = mountView()
		await flushPromises()

		await watchButton(wrapper, 'Heat 2').trigger('click')
		await flushPromises()
		expect(wrapper.find('.nc-dialog').text()).toContain('No streaming offers known.')
	})

	it('closes, loads nothing more, and loads again for the next entry', async () => {
		const extras = vi.spyOn(api, 'getTmdbExtras').mockResolvedValue({ data: { trailer: null, watch: offers } })
		const wrapper = mountView()
		await flushPromises()

		await watchButton(wrapper, 'Heat 2').trigger('click')
		await flushPromises()
		wrapper.vm.closeWhereToWatch()
		await flushPromises()
		expect(wrapper.find('.nc-dialog').exists()).toBe(false)

		await watchButton(wrapper, 'Heat 2').trigger('click')
		await flushPromises()
		expect(extras).toHaveBeenCalledTimes(2)
		expect(extras).toHaveBeenLastCalledWith('movie', '101', 'de-DE')
	})
})
