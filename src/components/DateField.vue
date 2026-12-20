<template>
	<div class="date-field">
		<NcTextField
			v-bind="$attrs"
			:modelValue="modelValue"
			:disabled="disabled"
			type="date"
			labelOutside
			@update:modelValue="$emit('update:modelValue', $event)" />
		<NcButton
			class="date-field__today"
			variant="tertiary"
			size="small"
			:disabled="disabled"
			@click="$emit('update:modelValue', todayLocal())">
			{{ t('moviedb', 'Today') }}
		</NcButton>
	</div>
</template>

<script>
import { NcButton, NcTextField } from '@nextcloud/vue'
import { todayLocal } from '../utils/formatters.js'

/**
 * A date input with a "Today" button that sets the field to the current day.
 */
export default {
	name: 'DateField',

	components: { NcButton, NcTextField },

	inheritAttrs: false,

	props: {
		modelValue: {
			type: String,
			default: '',
		},

		disabled: {
			type: Boolean,
			default: false,
		},
	},

	emits: ['update:modelValue'],

	methods: {
		todayLocal,
	},
}
</script>

<style scoped>
.date-field {
	display: flex;
	flex-direction: column;
	align-items: stretch;
}

.date-field__today {
	align-self: flex-end;
	margin-top: 2px;
}
</style>
