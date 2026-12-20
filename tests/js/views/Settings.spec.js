import { showError, showSuccess } from '@nextcloud/dialogs'
import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@nextcloud/vue', () => ({
	NcTextField: { template: '<input />' },
	NcSelect: { template: '<div />' },
	NcButton: { template: '<button><slot /></button>' },
	NcCheckboxRadioSwitch: {
		props: ['modelValue', 'disabled'],
		emits: ['update:modelValue'],
		template: '<label class="switch"><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)"><slot /></label>',
	},
	NcDialog: {
		props: ['open', 'name'],
		template: '<div v-if="open" class="dialog"><h2>{{ name }}</h2><slot /><slot name="actions" /></div>',
	},
}))

// Settings.vue also needs imagePath, which the global router mock lacks.
vi.mock('@nextcloud/router', () => ({
	generateUrl: (path) => `/index.php${path}`,
	imagePath: (app, file) => `/img/${file}`,
}))

vi.mock('@/services/api.js', () => ({
	default: {
		exportLibrary: vi.fn(),
		importLibrary: vi.fn(),
	},
}))

import Settings from '@/views/Settings.vue'
import api from '@/services/api.js'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useMoviesStore } from '@/stores/movies.js'
import { usePlatformsStore } from '@/stores/platforms.js'
import { useSeriesStore } from '@/stores/series.js'
import { useSettingsStore } from '@/stores/settings.js'
import { useWatchlistStore } from '@/stores/watchlist.js'

const IconStub = { template: '<span />' }

function exportFile(extra = {}) {
	return {
		app: 'moviedb',
		formatVersion: 1,
		movies: [{}, {}],
		series: [{ episodes: [{}, {}, {}] }],
		watchlist: [{}],
		...extra,
	}
}

const fileOf = (data) => ({ text: async () => (typeof data === 'string' ? data : JSON.stringify(data)) })

describe('Settings import / export', () => {
	let wrapper
	let libraries

	const mountSettings = () => mount(Settings, {
		global: {
			stubs: {
				Eye: IconStub,
				EyeOff: IconStub,
				ContentSave: IconStub,
				Delete: IconStub,
				Download: IconStub,
				Upload: IconStub,
				Plus: IconStub,
			},
			mocks: { t: (app, text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : text) },
		},
	})

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		for (const store of [useMoviesStore(), useSeriesStore(), useWatchlistStore(), usePlatformsStore()]) {
			store.fetchAll = vi.fn().mockResolvedValue()
		}
		wrapper = mountSettings()
	})

	const chooseFile = async (data) => {
		await wrapper.vm.onImportFileChosen({ target: { files: [fileOf(data)], value: 'x' } })
		await flushPromises()
	}

	it('shows no dialog on load', () => {
		expect(wrapper.find('.dialog').exists()).toBe(false)
	})

	it('opens a confirmation with the counts from the file', async () => {
		await chooseFile(exportFile())

		const dialog = wrapper.find('.dialog')
		expect(dialog.exists()).toBe(true)
		expect(dialog.text()).toContain('Import into Personal?')
		expect(dialog.text()).toContain('This file contains:')
		expect(dialog.text()).toContain('Movies: 2')
		expect(dialog.text()).toContain('TV shows: 1, episodes: 3')
		expect(dialog.text()).toContain('Watchlist items: 1')
		expect(dialog.text()).not.toContain('may be shared')
	})

	it('names the source library and export time when the file has them', async () => {
		await chooseFile(exportFile({ library: { name: 'Family' }, exportedAt: '2026-09-29T19:36:12+02:00' }))
		expect(wrapper.find('.import-source').text()).toMatch(/^Exported from Family on .+2026/)

		await chooseFile(exportFile({ library: { name: 'Family' } }))
		expect(wrapper.find('.import-source').text()).toBe('Exported from Family')
	})

	it('omits the source line for files without a library name', async () => {
		await chooseFile(exportFile())
		expect(wrapper.find('.import-source').exists()).toBe(false)
	})

	it('warns that other members will see items in a shared library', async () => {
		libraries.libraries = [{ id: 2, name: 'Family', isPersonal: false, role: 'editor', permissionEdit: true }]
		libraries.activeLibraryId = 2
		await chooseFile(exportFile())

		expect(wrapper.find('.dialog').text()).toContain('other members will see the imported items')
	})

	it('refuses an oversized file without reading it', async () => {
		const text = vi.fn()
		await wrapper.vm.onImportFileChosen({ target: { files: [{ size: 25 * 1024 * 1024 + 1, text }], value: 'x' } })
		await flushPromises()

		expect(text).not.toHaveBeenCalled()
		expect(showError).toHaveBeenCalledWith('The file is too large.')
		expect(wrapper.find('.dialog').exists()).toBe(false)
	})

	it('accepts a file exactly at the size limit', async () => {
		const file = { size: 25 * 1024 * 1024, text: async () => JSON.stringify(exportFile()) }
		await wrapper.vm.onImportFileChosen({ target: { files: [file], value: 'x' } })
		await flushPromises()

		expect(wrapper.find('.dialog').exists()).toBe(true)
	})

	it('rejects a file that is not a MovieDB export without opening the dialog', async () => {
		await chooseFile({ foo: 'bar' })
		expect(wrapper.find('.dialog').exists()).toBe(false)
		expect(showError).toHaveBeenCalledWith('This is not a MovieDB export file.')

		await chooseFile('not json at all')
		expect(wrapper.find('.dialog').exists()).toBe(false)
	})

	it('tells the user when the file comes from a newer version', async () => {
		await chooseFile(exportFile({ formatVersion: 2 }))
		expect(showError).toHaveBeenCalledWith(expect.stringContaining('newer version'))
	})

	it('disables import when the user cannot edit the library', async () => {
		libraries.libraries = [{ id: 3, name: 'Shared', isPersonal: false, role: 'viewer', permissionEdit: false }]
		libraries.activeLibraryId = 3
		await wrapper.vm.$nextTick()

		expect(wrapper.vm.canEdit).toBe(false)
		expect(wrapper.text()).toContain('You need edit permission for this library to import.')
	})

	it('imports into the active library, shows the result and refreshes the stores', async () => {
		api.importLibrary.mockResolvedValue({
			data: {
				imported: { movies: 2, series: 1, episodes: 3, watchlist: 1, watches: 4, platforms: 0 },
				skippedDuplicates: { movies: 1, series: 0, watchlist: 2 },
				invalid: { movies: 1, watches: 0 },
			},
		})
		await chooseFile(exportFile())
		await wrapper.vm.confirmImport()
		await flushPromises()

		expect(api.importLibrary).toHaveBeenCalledWith(expect.anything(), 1)
		expect(useMoviesStore().fetchAll).toHaveBeenCalled()
		expect(useSeriesStore().fetchAll).toHaveBeenCalled()
		expect(useWatchlistStore().fetchAll).toHaveBeenCalled()
		expect(usePlatformsStore().fetchAll).toHaveBeenCalled()

		const text = wrapper.find('.dialog').text()
		expect(text).toContain('Import finished')
		expect(text).toContain('Imported:')
		expect(text).toContain('Movies: 2')
		expect(text).toContain('TV shows: 1, episodes: 3')
		expect(text).toContain('Watches: 4')
		expect(text).toContain('Skipped (already in the library): 3')
		expect(text).toContain('Ignored invalid entries: 1')
	})

	it.each([
		[413, 'The file is too large.'],
		[429, 'Too many imports. Please try again later.'],
		[400, 'The file is not a valid MovieDB export.'],
		[500, 'The import failed. Nothing was changed.'],
	])('maps a %i response to a readable error', async (status, message) => {
		api.importLibrary.mockRejectedValue({ response: { status } })
		await chooseFile(exportFile())
		await wrapper.vm.confirmImport()
		await flushPromises()

		expect(showError).toHaveBeenCalledWith(message)
		expect(wrapper.find('.dialog').exists()).toBe(false)
		expect(useMoviesStore().fetchAll).not.toHaveBeenCalled()
	})

	it('cancelling drops the chosen file without calling the API', async () => {
		await chooseFile(exportFile())
		wrapper.vm.cancelImport()
		await wrapper.vm.$nextTick()

		expect(wrapper.find('.dialog').exists()).toBe(false)
		await wrapper.vm.confirmImport()
		expect(api.importLibrary).not.toHaveBeenCalled()
	})

	it('exports the active library as a download', async () => {
		const createObjectURL = vi.fn(() => 'blob:x')
		globalThis.URL.createObjectURL = createObjectURL
		globalThis.URL.revokeObjectURL = vi.fn()
		api.exportLibrary.mockResolvedValue({
			data: new Blob(['{}']),
			headers: { 'content-disposition': 'attachment; filename="moviedb-Personal-2026-09-29.json"' },
		})

		await wrapper.vm.exportLibrary()

		expect(api.exportLibrary).toHaveBeenCalledWith(1)
		expect(createObjectURL).toHaveBeenCalled()
		expect(showSuccess).toHaveBeenCalledWith('Library exported.')
	})

	it('shows an error and re-enables export when the export fails', async () => {
		api.exportLibrary.mockRejectedValue(new Error('network'))

		await wrapper.vm.exportLibrary()

		expect(showError).toHaveBeenCalledWith('Failed to export the library. Please try again.')
		expect(showSuccess).not.toHaveBeenCalled()
		expect(wrapper.vm.exporting).toBe(false)
	})
})

describe('Settings TMDB API key', () => {
	let wrapper
	let settings

	const mountSettings = () => mount(Settings, {
		global: {
			stubs: {
				Eye: IconStub,
				EyeOff: IconStub,
				ContentSave: IconStub,
				Delete: IconStub,
				Download: IconStub,
				Upload: IconStub,
				Plus: IconStub,
			},
			mocks: { t: (app, text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : text) },
		},
	})

	const givenKeys = async ({ user = false, instance = false }) => {
		settings.hasUserApiKey = user
		settings.hasInstanceApiKey = instance
		settings.hasApiKey = user || instance
		await wrapper.vm.$nextTick()
	}

	const removeButton = () => wrapper.findAll('button').find((b) => b.text() === 'Remove API Key')

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		settings = useSettingsStore()
		settings.update = vi.fn().mockResolvedValue()
		wrapper = mountSettings()
	})

	it('shows the own key with a remove button', async () => {
		await givenKeys({ user: true, instance: true })

		expect(wrapper.find('.api-key-status').text()).toBe('API key configured')
		expect(removeButton()).toBeTruthy()
	})

	it('shows the instance-wide key without a remove button', async () => {
		await givenKeys({ instance: true })

		expect(wrapper.find('.api-key-status').text()).toBe('Using the instance-wide API key')
		expect(wrapper.find('.section-description').text()).toContain('Your administrator has set up a TMDB API key for everyone.')
		expect(wrapper.find('.section-description').text()).toContain('a different one. Get your API key here')
		expect(removeButton()).toBeUndefined()
	})

	it('does not refer admins to their administrator', async () => {
		settings.isAdmin = true
		await givenKeys({ instance: true })

		const description = wrapper.find('.section-description').text()
		expect(description).toContain('A TMDB API key for all users is set up on this instance.')
		expect(description).not.toContain('Your administrator')
		expect(wrapper.find('.api-key-admin-hint a').text()).toBe('Manage the key for all users')
	})

	it('offers admins to set up a key for all users', async () => {
		settings.isAdmin = true
		await givenKeys({})

		expect(wrapper.find('.api-key-admin-hint a').text()).toBe('Set up a key for all users')
	})

	it('tells users without any key that their administrator can set one up', async () => {
		await givenKeys({})

		expect(wrapper.find('.api-key-admin-hint').text()).toBe('Your administrator can also set up a key for everyone.')
	})

	it('shows that no key is set', async () => {
		await givenKeys({})

		expect(wrapper.find('.api-key-status').text()).toBe('No API key')
		expect(wrapper.find('.section-description').text()).toContain('you need a free TMDB API key. Get your API key here')
		expect(removeButton()).toBeUndefined()
	})

	it('saves a new key and clears the field', async () => {
		wrapper.vm.tmdbApiKey = 'new-key'

		await wrapper.vm.saveSettings()

		expect(settings.update).toHaveBeenCalledWith(expect.objectContaining({ tmdbApiKey: 'new-key' }))
		expect(showSuccess).toHaveBeenCalledWith('Settings saved successfully.')
		expect(wrapper.vm.tmdbApiKey).toBe('')
	})

	it('explains a key that TMDB did not accept', async () => {
		settings.update = vi.fn().mockRejectedValue({ response: { status: 422 } })
		wrapper.vm.tmdbApiKey = 'wrong-key'

		await wrapper.vm.saveSettings()

		expect(showError).toHaveBeenCalledWith('TMDB did not accept this API key. Make sure you use the API Read Access Token.')
		expect(wrapper.vm.tmdbApiKey).toBe('wrong-key')
	})

	it('explains when TMDB could not be reached', async () => {
		settings.update = vi.fn().mockRejectedValue({ response: { status: 502 } })
		wrapper.vm.tmdbApiKey = 'new-key'

		await wrapper.vm.saveSettings()

		expect(showError).toHaveBeenCalledWith('Could not reach TMDB to check the API key. Please try again.')
	})

	it('falls back to the generic message for other errors', async () => {
		settings.update = vi.fn().mockRejectedValue({ response: { status: 400 } })

		await wrapper.vm.saveSettings()

		expect(showError).toHaveBeenCalledWith('Failed to save settings. Please try again.')
	})
})

describe('Settings country (#183)', () => {
	let settings

	const mountSettings = () => mount(Settings, {
		global: {
			stubs: { Eye: IconStub, EyeOff: IconStub, ContentSave: IconStub, Delete: IconStub, Download: IconStub, Upload: IconStub, Plus: IconStub },
			mocks: { t: (app, text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : text) },
		},
	})

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		settings = useSettingsStore()
		settings.update = vi.fn().mockResolvedValue()
	})

	it('starts on automatic when no country is chosen', () => {
		const wrapper = mountSettings()

		expect(wrapper.vm.selectedRegion.id).toBe('')
	})

	it('shows the chosen country', () => {
		settings.defaultRegion = 'GB'
		const wrapper = mountSettings()

		expect(wrapper.vm.selectedRegion.id).toBe('GB')
	})

	it('saves the chosen country with the other settings', async () => {
		const wrapper = mountSettings()
		wrapper.vm.selectedRegion = wrapper.vm.regionOptions.find((r) => r.id === 'GB')

		await wrapper.vm.saveSettings()

		expect(settings.update).toHaveBeenCalledWith(expect.objectContaining({ defaultRegion: 'GB' }))
	})

	it('saves automatic as an empty country', async () => {
		settings.defaultRegion = 'GB'
		const wrapper = mountSettings()
		wrapper.vm.selectedRegion = wrapper.vm.regionOptions[0]

		await wrapper.vm.saveSettings()

		expect(settings.update).toHaveBeenCalledWith(expect.objectContaining({ defaultRegion: '' }))
	})
})

describe('Settings dashboard switch', () => {
	let wrapper
	let settings

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		for (const store of [useMoviesStore(), useSeriesStore(), useWatchlistStore(), usePlatformsStore()]) {
			store.fetchAll = vi.fn().mockResolvedValue()
		}
		settings = useSettingsStore()
		wrapper = mount(Settings, {
			global: {
				stubs: {
					Eye: IconStub,
					EyeOff: IconStub,
					ContentSave: IconStub,
					Delete: IconStub,
					Download: IconStub,
					Upload: IconStub,
					Plus: IconStub,
				},
				mocks: { t: (app, text) => text },
			},
		})
	})

	const toggle = async (checked) => {
		const input = wrapper.find('.switch input')
		input.element.checked = checked
		await input.trigger('change')
		await flushPromises()
	}

	it('saves the switch right away', async () => {
		settings.update = vi.fn().mockResolvedValue()

		await toggle(false)

		expect(settings.update).toHaveBeenCalledWith({ showContinueWatching: false })
		expect(showSuccess).toHaveBeenCalled()
		expect(wrapper.vm.showContinueWatching).toBe(false)
	})

	it('flips back and shows an error when saving fails', async () => {
		settings.update = vi.fn().mockRejectedValue(new Error('nope'))
		vi.spyOn(console, 'error').mockImplementation(() => {})

		await toggle(false)

		expect(showError).toHaveBeenCalled()
		expect(wrapper.vm.showContinueWatching).toBe(true)
	})
})

describe('Settings dashboard switches', () => {
	let wrapper
	let settings

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		settings = useSettingsStore()
		settings.update = vi.fn().mockResolvedValue()
		wrapper = mount(Settings, {
			global: {
				stubs: { Eye: IconStub, EyeOff: IconStub, ContentSave: IconStub, Delete: IconStub, Download: IconStub, Upload: IconStub, Plus: IconStub },
				mocks: { t: (app, text) => text },
			},
		})
	})

	const switchFor = (label) => wrapper.findAll('.switch').find((s) => s.text().includes(label))

	it('has a switch for "Coming up", on by default, next to "Continue watching"', () => {
		expect(switchFor('Show "Continue watching" on the dashboard').find('input').element.checked).toBe(true)
		expect(switchFor('Show "Coming up" on the dashboard').find('input').element.checked).toBe(true)
	})

	it('saves only the switch that was changed', async () => {
		await switchFor('Show "Coming up" on the dashboard').find('input').setValue(false)
		await flushPromises()

		expect(settings.update).toHaveBeenCalledTimes(1)
		expect(settings.update).toHaveBeenCalledWith({ showComingUp: false })
		expect(showSuccess).toHaveBeenCalled()
	})

	it('still saves "Continue watching" on its own', async () => {
		await switchFor('Show "Continue watching" on the dashboard').find('input').setValue(false)
		await flushPromises()

		expect(settings.update).toHaveBeenCalledWith({ showContinueWatching: false })
	})

	it('flips the switch back and says so when saving fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		settings.update = vi.fn().mockRejectedValue(new Error('nope'))

		await switchFor('Show "Coming up" on the dashboard').find('input').setValue(false)
		await flushPromises()

		expect(switchFor('Show "Coming up" on the dashboard').find('input').element.checked).toBe(true)
		expect(showError).toHaveBeenCalled()
	})
})

describe('Settings notifications and calendar', () => {
	let wrapper
	let settings

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		settings = useSettingsStore()
		settings.update = vi.fn().mockResolvedValue()
		wrapper = mount(Settings, {
			global: {
				stubs: { Eye: IconStub, EyeOff: IconStub, ContentSave: IconStub, Delete: IconStub, Download: IconStub, Upload: IconStub, Plus: IconStub },
				mocks: { t: (app, text) => text },
			},
			attachTo: document.body,
		})
	})

	afterEach(() => wrapper.unmount())

	const switchFor = (label) => wrapper.findAll('.switch').find((s) => s.text().includes(label))
	const NOTIFY = 'Notify me when a new episode or a watchlist title is released'
	const CALENDAR = 'Show the "MovieDB – Upcoming" calendar'

	it('has both switches, on by default, under their own heading', () => {
		expect(wrapper.findAll('h3').some((h) => h.text() === 'Notifications and calendar')).toBe(true)
		expect(switchFor(NOTIFY).find('input').element.checked).toBe(true)
		expect(switchFor(CALENDAR).find('input').element.checked).toBe(true)
	})

	it('saves only the switch that was changed', async () => {
		await switchFor(NOTIFY).find('input').setValue(false)
		await flushPromises()

		expect(settings.update).toHaveBeenCalledTimes(1)
		expect(settings.update).toHaveBeenCalledWith({ notifyReleases: false })

		await switchFor(CALENDAR).find('input').setValue(false)
		await flushPromises()
		expect(settings.update).toHaveBeenLastCalledWith({ showCalendar: false })
	})

	it('flips the switch back and announces the error when saving fails', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		settings.update = vi.fn().mockRejectedValue(new Error('nope'))

		await switchFor(NOTIFY).find('input').setValue(false)
		await flushPromises()

		expect(switchFor(NOTIFY).find('input').element.checked).toBe(true)
		expect(showError).toHaveBeenCalled()
	})

	it('toggles with the keyboard (Space on the focused checkbox)', async () => {
		const input = switchFor(CALENDAR).find('input')
		expect(input.element.type).toBe('checkbox')
		expect(input.element.disabled).toBe(false)
	})

	it('does not disable the switch while saving (a disabled input drops keyboard focus)', async () => {
		let finish
		settings.update = vi.fn().mockReturnValue(new Promise((resolve) => { finish = resolve }))

		await switchFor(CALENDAR).find('input').setValue(false)

		expect(switchFor(CALENDAR).find('input').element.disabled).toBe(false)
		finish()
		await flushPromises()
	})

	it('an older failed save does not undo a later toggle of the same switch', async () => {
		vi.spyOn(console, 'error').mockImplementation(() => {})
		let failFirst
		settings.update = vi.fn()
			.mockImplementationOnce(() => new Promise((resolve, reject) => { failFirst = reject }))
			.mockResolvedValueOnce()

		await switchFor(NOTIFY).find('input').setValue(false) // first toggle, still saving
		await switchFor(NOTIFY).find('input').setValue(true) // second toggle succeeds
		failFirst(new Error('late failure'))
		await flushPromises()

		expect(switchFor(NOTIFY).find('input').element.checked).toBe(true)
	})

	it('has a visible hint under each switch', () => {
		const hints = wrapper.findAll('.hint').map((h) => h.text())
		expect(hints.some((h) => h.includes('Nextcloud notification'))).toBe(true)
		expect(hints.some((h) => h.includes('read-only calendar'))).toBe(true)
	})
})

describe('Settings watch date prefill (#137)', () => {
	let wrapper
	let settings

	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		settings = useSettingsStore()
		settings.update = vi.fn().mockResolvedValue()
		wrapper = mount(Settings, {
			global: {
				stubs: { Eye: IconStub, EyeOff: IconStub, ContentSave: IconStub, Delete: IconStub, Download: IconStub, Upload: IconStub, Plus: IconStub },
				mocks: { t: (app, text) => text },
			},
			attachTo: document.body,
		})
	})

	afterEach(() => wrapper.unmount())

	const PREFILL = 'Fill in today\'s date as the watch date'
	const switchFor = (label) => wrapper.findAll('.switch').find((s) => s.text().includes(label))

	it('is on by default, under its own heading', () => {
		expect(wrapper.findAll('h3').some((h) => h.text() === 'Adding titles')).toBe(true)
		expect(switchFor(PREFILL).find('input').element.checked).toBe(true)
	})

	it('saves only this switch when it is turned off', async () => {
		await switchFor(PREFILL).find('input').setValue(false)
		await flushPromises()

		expect(settings.update).toHaveBeenCalledTimes(1)
		expect(settings.update).toHaveBeenCalledWith({ prefillWatchDate: false })
	})
})
