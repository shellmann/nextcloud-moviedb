import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import EditSeries from '@/views/EditSeries.vue'
import { expectNoAxeViolations } from '../a11y.js'
import { useLibrariesStore } from '@/stores/libraries.js'
import { usePlatformsStore } from '@/stores/platforms.js'
import { useSeriesStore } from '@/stores/series.js'

vi.mock('@nextcloud/vue', () => ({
	NcButton: { template: '<button><slot /></button>' },
	NcCheckboxRadioSwitch: { props: ['modelValue'], template: '<label><input type="checkbox" :checked="modelValue"><slot /></label>' },
	NcLoadingIcon: { template: '<span />' },
	// Declares the props so they don't fall through as (invalid aria-*) attributes.
	NcSelect: { props: ['modelValue', 'options', 'placeholder', 'ariaLabelCombobox'], template: '<div />' },
	// Like the real NcTextField with label-outside: an input with the given id and no label of its own.
	NcTextField: { props: ['modelValue', 'id', 'label', 'labelOutside'], template: '<span><input :id="id || \'nc-input\'" :value="modelValue"><label v-if="label && !labelOutside" :for="id || \'nc-input\'">{{ label }}</label></span>' },
}))

function mountView() {
	return mount(EditSeries, {
		props: { id: '3' },
		global: { mocks: { t: (app, text) => text, $router: { push: vi.fn(), back: vi.fn() } } },
	})
}

describe('EditSeries', () => {
	let libraries
	let series

	beforeEach(() => {
		setActivePinia(createPinia())
		libraries = useLibrariesStore()
		libraries.whenReady = vi.fn().mockResolvedValue()
		usePlatformsStore().fetchAll = vi.fn().mockResolvedValue()
		series = useSeriesStore()
		series.fetchOne = vi.fn(async (id) => { series.currentSeries = { id: Number(id), title: 'Fleabag', watchedAt: '2024-06-15' } })
	})

	// KNOWN_BUGS #1 of the e2e tests: a direct load of the edit page asked the personal library.
	it('fetches the show only once the libraries are loaded', async () => {
		let ready
		libraries.whenReady = vi.fn(() => new Promise((resolve) => { ready = resolve }))

		mountView()
		await flushPromises()
		expect(series.fetchOne).not.toHaveBeenCalled()

		ready()
		await flushPromises()
		expect(series.fetchOne).toHaveBeenCalledWith('3')
	})

	// Same pattern as KNOWN_BUGS #2: the labels were not tied to their text fields.
	it('names Title and Date Watched by their labels', async () => {
		const wrapper = mountView()
		await flushPromises()

		for (const name of ['Title', 'Date Watched']) {
			const label = wrapper.findAll('label').find((l) => l.text() === name)
			expect(wrapper.find(`input#${label.attributes('for')}`).exists()).toBe(true)
		}
		await expectNoAxeViolations(wrapper)
	})

	it("shows and keeps another member's platform, which is not in the list, unless it is cleared", async () => {
		series.fetchOne = vi.fn(async () => { series.currentSeries = { id: 3, title: 'Fleabag', platformId: 42, platformName: 'Arthouse' } })
		series.update = vi.fn(async () => null)
		const wrapper = mountView()
		await flushPromises()

		expect(wrapper.vm.selectedPlatform).toEqual({ id: 42, label: 'Arthouse' })
		await wrapper.vm.saveSeries()
		expect(series.update.mock.calls[0][1]).not.toHaveProperty('platformId')

		wrapper.vm.selectedPlatform = null
		await wrapper.vm.saveSeries()
		expect(series.update.mock.calls[1][1].platformId).toBeNull()
	})

	it('sends only the edited fields', async () => {
		series.fetchOne = vi.fn(async () => { series.currentSeries = { id: 3, title: 'Fleabag', rating: 8, watchedAt: '2024-06-15', languageWatched: 'en', isFavorite: true } })
		series.update = vi.fn(async () => null)
		const wrapper = mountView()
		await flushPromises()
		wrapper.vm.formData.title = 'Fleabag 2'

		await wrapper.vm.saveSeries()
		expect(series.update).toHaveBeenCalledWith('3', { title: 'Fleabag 2', isFavorite: true })
	})

	it('never sends an untouched date, also not for a show without any details', async () => {
		series.fetchOne = vi.fn(async () => { series.currentSeries = { id: 3, title: 'Fleabag', rating: null, watchedAt: null } })
		series.update = vi.fn(async () => null)
		const wrapper = mountView()
		await flushPromises()
		wrapper.vm.formData.title = 'Fleabag 2'
		await wrapper.vm.saveSeries()
		expect(series.update).toHaveBeenLastCalledWith('3', { title: 'Fleabag 2', isFavorite: false })

		wrapper.vm.selectedRating = { id: 9 }
		await wrapper.vm.saveSeries()
		expect(series.update).toHaveBeenLastCalledWith('3', { title: 'Fleabag 2', rating: 9, isFavorite: false })
	})
})
