<template>
	<div class="movie-form">
		<div class="form-row">
			<div v-if="movie.posterPath" class="form-poster">
				<img :src="posterUrl" :alt="movie.title">
			</div>
			<div class="form-fields">
				<div class="form-group">
					<label for="moviedb-movie-title">{{ t('moviedb', 'Title') }}</label>
					<NcTextField
						id="moviedb-movie-title"
						v-model="formData.title"
						labelOutside
						required />
				</div>

				<div class="form-group">
					<label for="moviedb-movie-original-title">{{ t('moviedb', 'Original Title') }}</label>
					<NcTextField
						id="moviedb-movie-original-title"
						v-model="formData.originalTitle"
						labelOutside
						:disabled="true" />
				</div>

				<div class="form-row-inline">
					<div class="form-group">
						<label>{{ t('moviedb', 'Platform') }}</label>
						<NcSelect
							v-model="selectedPlatform"
							:options="platformOptions"
							:placeholder="t('moviedb', 'Select platform')"
							:aria-label-combobox="t('moviedb', 'Select platform')" />
					</div>
					<div class="form-group">
						<label>{{ t('moviedb', 'Language Watched') }}</label>
						<NcSelect
							v-model="selectedLanguage"
							:options="languageOptions"
							:placeholder="t('moviedb', 'Select language')"
							:aria-label-combobox="t('moviedb', 'Select language')"
							@update:modelValue="onLanguageChange" />
					</div>
				</div>

				<div class="form-row-inline">
					<div class="form-group">
						<label for="moviedb-movie-date-watched">{{ t('moviedb', 'Date Watched') }}</label>
						<DateField
							id="moviedb-movie-date-watched"
							v-model="formData.dateWatched" />
					</div>
					<div class="form-group">
						<label>{{ t('moviedb', 'Rating') }}</label>
						<NcSelect
							v-model="selectedRating"
							:options="ratingOptions"
							:placeholder="t('moviedb', 'Select rating')"
							:aria-label-combobox="t('moviedb', 'Select rating')" />
					</div>
				</div>

				<div class="form-group">
					<NcCheckboxRadioSwitch v-model="formData.isFavorite">
						{{ t('moviedb', 'Mark as Favorite') }}
					</NcCheckboxRadioSwitch>
				</div>

				<div class="form-group">
					<label>{{ t('moviedb', 'Review / Notes') }}</label>
					<textarea
						v-model="formData.review"
						rows="4"
						:placeholder="t('moviedb', 'Write your thoughts about the movie…')" />
				</div>
			</div>
		</div>

		<!-- @slot Notes shown right above the buttons -->
		<slot name="note" />

		<div class="form-actions">
			<NcButton @click="$emit('cancel')">
				{{ t('moviedb', 'Cancel') }}
			</NcButton>
			<NcButton variant="primary" :disabled="saving || isSubmitting" @click="submit">
				{{ editMode ? t('moviedb', 'Update Movie') : t('moviedb', 'Save Movie') }}
			</NcButton>
		</div>
	</div>
</template>

<script>
import { showError } from '@nextcloud/dialogs'
import { NcButton, NcCheckboxRadioSwitch, NcSelect, NcTextField } from '@nextcloud/vue'
import DateField from './DateField.vue'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { getRatingOptions, LANGUAGE_OPTIONS } from '../constants.js'
import api from '../services/api.js'

/**
 * Copies a movie into form state. NcTextField fails to render on null, and
 * older movies can lack an original title or a watch date.
 *
 * @param {object} movie - Movie to edit or add
 * @return {object} Form data with text fields defaulted to empty strings
 */
function toFormData(movie) {
	return {
		...movie,
		title: movie.title ?? '',
		originalTitle: movie.originalTitle ?? '',
		dateWatched: movie.dateWatched ?? '',
	}
}

/**
 * The value to submit for a select.
 *
 * @param {object|null|undefined} option - Chosen option, undefined when the stored value is not offered
 * @param {number|string|null|undefined} stored - Value the movie came with
 * @return {number|string|null} Value to save
 */
function chosen(option, stored) {
	return (option === undefined ? stored : option?.id) || null
}

/**
 * MovieForm component - Form for creating or editing movie entries.
 * Handles movie metadata input including platform, language, rating, and review.
 */
export default {
	name: 'MovieForm',
	components: {
		DateField,
		NcTextField,
		NcSelect,
		NcButton,
		NcCheckboxRadioSwitch,
	},

	props: {
		/**
		 * Movie object with TMDB data and user-editable fields
		 *
		 * @type {{ title: string, originalTitle?: string, tmdbId?: number, posterPath?: string, platformId?: number, languageWatched?: string, dateWatched?: string, rating?: number, isFavorite?: boolean, review?: string }}
		 */
		movie: {
			type: Object,
			required: true,
		},

		/**
		 * Available streaming platforms for selection
		 *
		 * @type {Array<{ id: number, name: string }>}
		 */
		platforms: {
			type: Array,
			default: () => [],
		},

		/**
		 * Whether the form is currently saving (shows loading state)
		 */
		saving: {
			type: Boolean,
			default: false,
		},

		/**
		 * Whether the form is in edit mode (vs create mode)
		 */
		editMode: {
			type: Boolean,
			default: false,
		},
	},

	emits: [
		/**
		 * Emitted when form is submitted with complete movie data
		 *
		 * @param {object} movieData - The form data to save
		 */
		'submit',
		/**
		 * Emitted when user cancels the form
		 */
		'cancel',
	],

	data() {
		return {
			formData: toFormData(this.movie),
			selectedPlatform: null,
			selectedLanguage: null,
			selectedRating: null,
			languageOptions: LANGUAGE_OPTIONS,
			ratingOptions: getRatingOptions(),
			isInitializing: false,
			isSubmitting: false,
		}
	},

	computed: {
		platformOptions() {
			return this.platforms.map((p) => ({ id: p.id, label: p.name }))
		},

		posterUrl() {
			return getPosterUrl(this.movie.posterPath, 'w300')
		},
	},

	watch: {
		// Saving ended and the form is still open: it failed, so allow another try.
		saving(saving) {
			if (!saving) { this.isSubmitting = false }
		},

		movie: {
			immediate: true,
			handler(movie) {
				this.isInitializing = true
				this.isSubmitting = false
				this.formData = toFormData(movie)
				// undefined: a stored value the lists don't offer, such as another member's own
				// platform. It is kept on save unless the user picks or clears something.
				this.selectedPlatform = movie.platformId ? this.platformOptions.find((p) => p.id === movie.platformId) : null
				this.selectedRating = movie.rating ? this.ratingOptions.find((r) => r.id === movie.rating) : null
				if (movie.languageWatched) {
					this.selectedLanguage = this.languageOptions.find((l) => l.id === movie.languageWatched)
				} else {
					// English (first in list) is the default for a new movie. An existing viewing
					// without a language must not look edited.
					this.selectedLanguage = this.editMode ? null : this.languageOptions[0]
				}
				this.$nextTick(() => {
					this.isInitializing = false
				})
			},
		},
	},

	methods: {
		/**
		 * Handles language selection change by fetching localized movie title.
		 *
		 * @param {object} language - Selected language option
		 */
		async onLanguageChange(language) {
			// Skip API call during initialization (watcher sets language)
			if (this.isInitializing) { return }
			if (!language || !this.formData.tmdbId) { return }

			// Fetch movie title in the selected language
			try {
				const response = await api.getTmdbMovieDetails(this.formData.tmdbId, language.tmdbCode)
				const details = response.data.movie
				if (details.title) {
					this.formData.title = details.title
				}
			} catch (error) {
				console.error('Failed to fetch localized title:', error)
				showError(t('moviedb', 'Failed to fetch localized title.'))
			}
		},

		/**
		 * Submits the form data to the parent component.
		 */
		submit() {
			// Prevent double submission
			if (this.saving || this.isSubmitting) { return }
			this.isSubmitting = true

			this.$emit('submit', {
				...this.formData,
				originalTitle: this.formData.originalTitle || null,
				dateWatched: this.formData.dateWatched || null,
				platformId: chosen(this.selectedPlatform, this.movie.platformId),
				languageWatched: chosen(this.selectedLanguage, this.movie.languageWatched),
				rating: chosen(this.selectedRating, this.movie.rating),
			})
		},
	},
}
</script>

<style lang="scss" scoped>
.movie-form {
    .form-row {
        display: flex;
        gap: 24px;

        @media (max-width: 600px) {
            flex-direction: column;
        }
    }

    .form-poster {
        flex-shrink: 0;
        width: 150px;

        img {
            width: 100%;
            border-radius: 8px;
        }
    }

    .form-fields {
        flex: 1;
        min-width: 0;
    }

    .form-row-inline {
        display: flex;
        gap: 16px;

        > .form-group {
            flex: 1;
            min-width: 0;
        }

        @media (max-width: 500px) {
            flex-direction: column;
            gap: 0;
        }
    }

    .form-group {
        margin-bottom: 16px;

        label {
            display: block;
            margin-bottom: 4px;
            font-weight: 500;
        }

        textarea {
            width: 100%;
            padding: 8px;
            border: 1px solid var(--color-border);
            border-radius: 4px;
            background: var(--color-main-background);
            color: var(--color-main-text);
            resize: vertical;

            &:focus {
                border-color: var(--color-primary-element);
                outline: none;
            }
        }

        // NcSelect has a top margin that NcTextField lacks, which pushes a
        // select below a text field in the same row (#70).
        // Its 260px min-width also pushes the select past the card in narrow rows.
        :deep(.nc-select.v-select.select) {
            margin-top: 0;
            min-width: 0;
            width: 100%;
        }
    }

    .form-actions {
        display: flex;
        justify-content: flex-end;
        gap: 12px;
        margin-top: 24px;
        padding-top: 16px;
        border-top: 1px solid var(--color-border);
    }
}
</style>
