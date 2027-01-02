import { mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import DateField from '@/components/DateField.vue'
import { expectNoAxeViolations } from '../a11y.js'

vi.mock('@nextcloud/vue', () => ({
	NcTextField: {
		props: ['modelValue', 'type', 'disabled'],
		emits: ['update:modelValue'],
		template: '<input :type="type" :value="modelValue" :disabled="disabled" aria-label="Date" @input="$emit(\'update:modelValue\', $event.target.value)" />',
	},
	NcButton: {
		props: ['disabled'],
		emits: ['click'],
		template: '<button type="button" :disabled="disabled" @click="$emit(\'click\')"><slot /></button>',
	},
}))

function mountField(props = {}) {
	return mount(DateField, {
		props,
		global: { mocks: { t: (app, text) => text } },
	})
}

describe('DateField', () => {
	beforeEach(() => {
		vi.useFakeTimers()
		// 23:30 local: the UTC date may already be the next day in zones west of UTC
		vi.setSystemTime(new Date(2026, 11, 20, 23, 30))
	})

	afterEach(() => {
		vi.useRealTimers()
	})

	it('renders a date input with the value', () => {
		const wrapper = mountField({ modelValue: '2026-01-02' })
		const input = wrapper.find('input')
		expect(input.attributes('type')).toBe('date')
		expect(input.element.value).toBe('2026-01-02')
	})

	it('sets the field to the local date when "Today" is clicked', async () => {
		const wrapper = mountField({ modelValue: '2020-05-05' })
		await wrapper.find('button').trigger('click')
		expect(wrapper.emitted('update:modelValue')).toEqual([['2026-12-20']])
	})

	it('empties the field when "Clear" is clicked and stays usable on an empty field', async () => {
		const wrapper = mountField({ modelValue: '2020-05-05' })
		const clear = wrapper.findAll('button').find((button) => button.text() === 'Clear')
		await clear.trigger('click')
		expect(wrapper.emitted('update:modelValue')).toEqual([['']])
		// Disabling or hiding it would drop the keyboard focus
		await wrapper.setProps({ modelValue: '' })
		expect(clear.exists()).toBe(true)
		expect(clear.attributes('disabled')).toBeUndefined()
	})

	it('has no "Clear" button where a date is required', () => {
		const wrapper = mountField({ modelValue: '2020-05-05', clearable: false })
		expect(wrapper.findAll('button').map((button) => button.text())).toEqual(['Today'])
	})

	it('disables the input and both buttons', async () => {
		const wrapper = mountField({ modelValue: '', disabled: true })
		expect(wrapper.find('input').attributes('disabled')).toBeDefined()
		for (const button of wrapper.findAll('button')) {
			expect(button.attributes('disabled')).toBeDefined()
			await button.trigger('click')
		}
		expect(wrapper.emitted('update:modelValue')).toBeUndefined()
	})

	it('passes typed values through', async () => {
		const wrapper = mountField({ modelValue: '' })
		await wrapper.find('input').setValue('2025-03-04')
		expect(wrapper.emitted('update:modelValue')).toEqual([['2025-03-04']])
	})

	it('has no axe violations', async () => {
		vi.useRealTimers() // axe-core relies on real timers
		const wrapper = mountField({ modelValue: '2026-01-02' })
		await expectNoAxeViolations(wrapper)
	})
})
