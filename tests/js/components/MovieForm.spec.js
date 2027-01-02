import { mount } from '@vue/test-utils'
import { describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import MovieForm from '@/components/MovieForm.vue'
import { expectNoAxeViolations } from '../a11y.js'

// The real @nextcloud/vue modules pull in CSS that Vitest can't load.
// The checkbox stub mirrors NcCheckboxRadioSwitch's v-model contract in nc/vue 9
// (modelValue / update:modelValue).
vi.mock('@nextcloud/vue', () => ({
	// Like the real NcTextField, which calls modelValue.toString() while rendering, puts the
	// id on its input and renders a label of its own only for a label without label-outside.
	NcTextField: {
		props: ['modelValue', 'id', 'label', 'labelOutside'],
		render() {
			const id = this.id || 'nc-input'
			return h('span', [
				h('input', { id, value: this.modelValue.toString() }),
				this.label && !this.labelOutside ? h('label', { for: id }, this.label) : null,
			])
		},
	},
	// Declares the props so they don't fall through as (invalid aria-*) attributes.
	NcSelect: { props: ['modelValue', 'options', 'placeholder', 'ariaLabelCombobox', 'clearable', 'multiple', 'label', 'inputLabel'], template: '<div />' },
	NcButton: { template: '<button><slot /></button>' },
	NcCheckboxRadioSwitch: {
		props: ['modelValue'],
		emits: ['update:modelValue'],
		template: '<label class="nc-checkbox"><input type="checkbox" :checked="modelValue" @change="$emit(\'update:modelValue\', $event.target.checked)"><slot /></label>',
	},
}))

vi.mock('@/services/api.js', () => ({
	default: { getTmdbMovieDetails: vi.fn() },
}))

function mountForm(movie) {
	return mount(MovieForm, {
		props: { movie: { title: 'Inception', ...movie } },
		global: { mocks: { t: (app, text) => text } },
	})
}

describe('MovieForm favorite switch', () => {
	it('shows the stored favorite state', () => {
		const wrapper = mountForm({ isFavorite: true })

		const checkbox = wrapper.find('.nc-checkbox input')
		expect(checkbox.element.checked).toBe(true)
		expect(wrapper.find('.nc-checkbox').text()).toBe('Mark as Favorite')
	})

	it('submits the toggled favorite state', async () => {
		const wrapper = mountForm({ isFavorite: false })

		await wrapper.find('.nc-checkbox input').setValue(true)
		wrapper.vm.submit()

		expect(wrapper.emitted('submit')[0][0].isFavorite).toBe(true)
	})
})

describe('MovieForm text fields', () => {
	// NcTextField throws on a null model value, so movies without an original
	// title or a watch date must reach the fields as empty strings.
	it('never hands null to the text fields', () => {
		const wrapper = mountForm({ originalTitle: null, dateWatched: null })

		expect(wrapper.vm.formData.title).toBe('Inception')
		expect(wrapper.vm.formData.originalTitle).toBe('')
		expect(wrapper.vm.formData.dateWatched).toBe('')
	})

	it('submits empty optional text fields as null again', () => {
		const wrapper = mountForm({ originalTitle: null, dateWatched: null })

		wrapper.vm.submit()

		const submitted = wrapper.emitted('submit')[0][0]
		expect(submitted.originalTitle).toBeNull()
		expect(submitted.dateWatched).toBeNull()
	})

	it('keeps values that are set', () => {
		const wrapper = mountForm({ originalTitle: 'Inception', dateWatched: '2026-10-31' })

		wrapper.vm.submit()

		const submitted = wrapper.emitted('submit')[0][0]
		expect(submitted.originalTitle).toBe('Inception')
		expect(submitted.dateWatched).toBe('2026-10-31')
	})
})

// KNOWN_BUGS #2 of the e2e tests: the labels were not tied to their text fields.
describe('MovieForm labels', () => {
	it('names Title, Original Title and Date Watched by their labels', async () => {
		const wrapper = mountForm({ originalTitle: 'Inception', dateWatched: '2024-06-15' })

		for (const name of ['Title', 'Original Title', 'Date Watched']) {
			const label = wrapper.findAll('label').find((l) => l.text() === name)
			expect(wrapper.find(`input#${label.attributes('for')}`).exists()).toBe(true)
		}
		await expectNoAxeViolations(wrapper)
	})
})

describe('MovieForm saving', () => {
	it('can be submitted again with the same entries after a failed save', async () => {
		const wrapper = mountForm({ review: '' })
		wrapper.vm.formData.review = 'Long text'
		wrapper.vm.submit()
		wrapper.vm.submit() // a double click
		expect(wrapper.emitted('submit')).toHaveLength(1)

		await wrapper.setProps({ saving: true })
		await wrapper.setProps({ saving: false })
		wrapper.vm.submit()

		expect(wrapper.emitted('submit')).toHaveLength(2)
		expect(wrapper.emitted('submit')[1][0].review).toBe('Long text')
	})

	it("shows and keeps another member's platform, which is not in the list", () => {
		const wrapper = mountForm({ platformId: 42, platformName: 'Arthouse' })
		expect(wrapper.vm.selectedPlatform).toEqual({ id: 42, label: 'Arthouse' })

		wrapper.vm.submit()
		expect(wrapper.emitted('submit')[0][0].platformId).toBe(42)
	})

	it('editing a viewing without a language does not add one; adding a movie starts with English', async () => {
		const wrapper = mountForm({ languageWatched: null })
		wrapper.vm.submit()
		expect(wrapper.emitted('submit')[0][0].languageWatched).toBe('en')

		await wrapper.setProps({ editMode: true, movie: { title: 'Heat', languageWatched: null } })
		wrapper.vm.submit()
		expect(wrapper.emitted('submit')[1][0].languageWatched).toBeNull()
	})

	it('a cleared platform is removed', () => {
		const wrapper = mountForm({ platformId: 42 })
		wrapper.vm.selectedPlatform = null

		wrapper.vm.submit()
		expect(wrapper.emitted('submit')[0][0].platformId).toBeNull()
	})
})
