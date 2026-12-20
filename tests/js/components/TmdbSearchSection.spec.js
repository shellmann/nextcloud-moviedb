import { mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import TmdbSearchSection from '@/components/TmdbSearchSection.vue'
import { expectNoAxeViolations } from '../a11y.js'

// The component imports Nc* components from @nextcloud/vue, whose real modules
// pull in CSS that Vitest's Node resolver can't load. Mock them with stubs.
vi.mock('@nextcloud/vue', () => ({
	NcTextField: { template: '<input />' },
	NcButton: { template: '<button><slot /></button>' },
	NcLoadingIcon: { template: '<span></span>' },
	NcCheckboxRadioSwitch: { template: '<div><slot /></div>' },
	NcRadioGroup: { template: '<fieldset><slot /></fieldset>' },
	NcRadioGroupButton: { template: '<div></div>' },
}))

vi.mock('@/services/api.js', () => ({
	default: {
		searchTmdb: vi.fn(),
		searchTmdbSeries: vi.fn(),
	},
}))

import api from '@/services/api.js'

const IconStub = { template: '<span class="icon-stub"></span>' }
const InputStub = { template: '<input />' }

function mountComponent(props = {}) {
	return mount(TmdbSearchSection, {
		props,
		global: {
			stubs: {
				NcTextField: InputStub,
				NcButton: { template: '<button><slot /></button>' },
				NcLoadingIcon: IconStub,
				NcCheckboxRadioSwitch: { template: '<div><slot /></div>' },
				Magnify: IconStub,
			},
			mocks: {
				t: (app, text) => text,
			},
		},
	})
}

describe('TmdbSearchSection', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
	})

	it('defaults to movie media type and hides the toggle', () => {
		const wrapper = mountComponent()
		expect(wrapper.vm.mediaType).toBe('movie')
		expect(wrapper.find('.media-type-toggle').exists()).toBe(false)
	})

	it('shows the toggle and honours initialMediaType when enabled', () => {
		const wrapper = mountComponent({ allowTypeToggle: true, initialMediaType: 'series' })
		expect(wrapper.vm.mediaType).toBe('series')
		expect(wrapper.find('.media-type-toggle').exists()).toBe(true)
	})

	it('getResultTitle prefers title, falls back to name', () => {
		const wrapper = mountComponent()
		expect(wrapper.vm.getResultTitle({ title: 'Movie' })).toBe('Movie')
		expect(wrapper.vm.getResultTitle({ name: 'Show' })).toBe('Show')
		expect(wrapper.vm.getResultTitle({})).toBe('')
	})

	it('getResultYear reads release_date or first_air_date', () => {
		const wrapper = mountComponent()
		expect(wrapper.vm.getResultYear({ release_date: '2024-05-01' })).toBe('2024')
		expect(wrapper.vm.getResultYear({ first_air_date: '2019-09-10' })).toBe('2019')
		expect(wrapper.vm.getResultYear({})).toBe('')
	})

	it('switchMediaType clears prior results and resets searched flag', () => {
		const wrapper = mountComponent({ allowTypeToggle: true })
		wrapper.vm.searchResults = [{ id: 1 }]
		wrapper.vm.searched = true

		wrapper.vm.switchMediaType('series')

		expect(wrapper.vm.mediaType).toBe('series')
		expect(wrapper.vm.searchResults).toEqual([])
		expect(wrapper.vm.searched).toBe(false)
	})

	it('search calls the movie endpoint when media type is movie', async () => {
		api.searchTmdb.mockResolvedValue({ data: { results: [{ id: 1, title: 'M' }] } })
		const wrapper = mountComponent()
		wrapper.vm.searchQuery = 'matrix'

		await wrapper.vm.search()

		expect(api.searchTmdb).toHaveBeenCalled()
		expect(api.searchTmdbSeries).not.toHaveBeenCalled()
		expect(wrapper.vm.searchResults).toHaveLength(1)
		expect(wrapper.vm.searched).toBe(true)
	})

	it('search calls the series endpoint when media type is series', async () => {
		api.searchTmdbSeries.mockResolvedValue({ data: { results: [{ id: 2, name: 'S' }] } })
		const wrapper = mountComponent({ allowTypeToggle: true, initialMediaType: 'series' })
		wrapper.vm.searchQuery = 'wire'

		await wrapper.vm.search()

		expect(api.searchTmdbSeries).toHaveBeenCalled()
		expect(api.searchTmdb).not.toHaveBeenCalled()
		expect(wrapper.vm.searchResults).toHaveLength(1)
	})

	it('search is a no-op with an empty query', async () => {
		const wrapper = mountComponent()
		wrapper.vm.searchQuery = ''
		await wrapper.vm.search()
		expect(api.searchTmdb).not.toHaveBeenCalled()
	})
})

describe('TmdbSearchSection multi-select (#138)', () => {
	beforeEach(async () => {
		setActivePinia(createPinia())
		vi.clearAllMocks()
		const { useSearchSelection } = await import('@/composables/useSearchSelection.js')
		useSearchSelection().clear()
	})

	const results = [
		{ id: 1, title: 'The Matrix', release_date: '1999-03-31' },
		{ id: 2, title: 'The Matrix Reloaded', release_date: '2003-05-15' },
	]

	it('shows no checkboxes without multiSelect', async () => {
		const wrapper = mountComponent()
		await wrapper.setData({ searchResults: results })
		expect(wrapper.findAll('.result-select').length).toBe(0)
	})

	it('keeps ticked titles across searches and emits them with "Add selected"', async () => {
		const wrapper = mountComponent({ multiSelect: true })
		await wrapper.setData({ searchResults: results })
		const boxes = wrapper.findAll('.result-select input')
		expect(boxes.length).toBe(2)

		await boxes[0].setValue(true)
		// A new search replaces the results, the selection stays
		await wrapper.setData({ searchResults: [{ id: 3, title: 'Alien' }] })
		await wrapper.find('.result-select input').setValue(true)

		expect(wrapper.find('.selection-bar').exists()).toBe(true)
		const buttons = wrapper.findAll('.selection-bar button')
		await buttons[0].trigger('click')

		const [payload] = wrapper.emitted('addSelected')[0]
		expect(payload.entries.map((e) => e.item.id)).toEqual([1, 3])
		expect(payload.emptyDate).toBe(true)
	})

	it('unticks a title and hides the bar when nothing is selected', async () => {
		const wrapper = mountComponent({ multiSelect: true })
		await wrapper.setData({ searchResults: results })
		const box = wrapper.find('.result-select input')
		await box.setValue(true)
		expect(wrapper.find('.selection-bar').exists()).toBe(true)
		await box.setValue(false)
		expect(wrapper.find('.selection-bar').exists()).toBe(false)
	})

	it('has no axe violations with checkboxes and the selection bar', async () => {
		const wrapper = mountComponent({ multiSelect: true })
		await wrapper.setData({ searchResults: results })
		await wrapper.find('.result-select input').setValue(true)
		await expectNoAxeViolations(wrapper)
	})

	it('hides the watch-date option when showDateOption is off', async () => {
		const wrapper = mountComponent({ multiSelect: true, showDateOption: false })
		await wrapper.setData({ searchResults: results })
		await wrapper.find('.result-select input').setValue(true)
		expect(wrapper.find('.selection-bar').text()).not.toContain('Leave the watch date empty')
	})

	it('locks checkboxes and cards while a batch runs', async () => {
		const wrapper = mountComponent({ multiSelect: true, batchBusy: true, batchProgress: { done: 1, total: 3 } })
		await wrapper.setData({ searchResults: results })
		expect(wrapper.find('.result-select input').attributes('disabled')).toBeDefined()
		await wrapper.find('.result-item').trigger('click')
		expect(wrapper.emitted('select')).toBeUndefined()
	})
})

describe('TmdbSearchSection checkbox label', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
	})

	it('does not HTML-escape the title in the label', async () => {
		const wrapper = mount(TmdbSearchSection, {
			props: { multiSelect: true },
			global: {
				stubs: { NcTextField: InputStub, NcButton: { template: '<button><slot /></button>' }, NcLoadingIcon: IconStub, NcCheckboxRadioSwitch: { template: '<div><slot /></div>' }, Magnify: IconStub },
				// like @nextcloud/l10n: escapes unless escape: false
				mocks: { t: (app, text, vars, count, options) => text.replace(/{(\w+)}/g, (m, k) => (options?.escape === false ? vars[k] : String(vars[k]).replace(/"/g, '&quot;'))) },
			},
		})
		await wrapper.setData({ searchResults: [{ id: 5, title: 'Making "The Matrix"' }] })
		expect(wrapper.find('.result-select input').attributes('aria-label')).toBe('Select Making "The Matrix"')
	})
})
