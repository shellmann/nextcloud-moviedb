<template>
	<div class="date-field">
		<NcTextField
			v-bind="$attrs"
			:modelValue="modelValue"
			:disabled="disabled"
			type="date"
			labelOutside
			@update:modelValue="$emit('update:modelValue', $event)" />
		<div class="date-field__actions">
			<NcButton
				variant="tertiary"
				size="small"
				:disabled="disabled"
				@click="$emit('update:modelValue', todayLocal())">
				{{ t('moviedb', 'Today') }}
			</NcButton>
			<!-- Stays enabled on an empty field: disabling it on click would drop the keyboard focus -->
			<NcButton
				v-if="clearable"
				variant="tertiary"
				size="small"
				:disabled="disabled"
				@click="$emit('update:modelValue', '')">
				{{ t('moviedb', 'Clear') }}
			</NcButton>
		</div>
	</div>
</template>

<script>
import { NcButton, NcTextField } from '@nextcloud/vue'
import { todayLocal } from '../utils/formatters.js'

/**
 * A date input with a "Today" button that sets the field to the current day and a
 * "Clear" button that empties it (the date picker of some phones cannot do that).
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

		/** Turn off where a date is required. */
		clearable: {
			type: Boolean,
			default: true,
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

.date-field__actions {
	display: flex;
	justify-content: flex-end;
	gap: 4px;
	margin-top: 2px;
}
</style>
