<template>
	<div class="edit-series">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Edit TV Show') }}</h2>
		</div>

		<div v-if="loading" class="loading">
			<NcLoadingIcon :size="44" />
		</div>

		<div v-else-if="formData" class="series-form-section">
			<div class="form-group">
				<label for="moviedb-series-title">{{ t('moviedb', 'Title') }}</label>
				<NcTextField
					id="moviedb-series-title"
					v-model="formData.title"
					labelOutside
					required />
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
						:aria-label-combobox="t('moviedb', 'Select language')" />
				</div>
			</div>

			<div class="form-row-inline">
				<div class="form-group">
					<label for="moviedb-series-date-watched">{{ t('moviedb', 'Date Watched') }}</label>
					<DateField
						id="moviedb-series-date-watched"
						v-model="formData.watchedAt" />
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

			<div class="form-actions">
				<NcButton @click="$router.back()">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="primary" :disabled="saving" @click="saveSeries">
					{{ t('moviedb', 'Update TV Show') }}
				</NcButton>
			</div>
		</div>
	</div>
</template>

<script>
import { NcButton, NcCheckboxRadioSwitch, NcLoadingIcon, NcSelect, NcTextField } from '@nextcloud/vue'
import DateField from '../components/DateField.vue'
import { getRatingOptions, LANGUAGE_OPTIONS } from '../constants.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { usePlatformsStore } from '../stores/platforms.js'
import { useSeriesStore } from '../stores/series.js'
import { getPlatformOptions } from '../utils/platformOptions.js'

export default {
	name: 'EditSeries',
	components: {
		DateField,
		NcLoadingIcon,
		NcTextField,
		NcButton,
		NcCheckboxRadioSwitch,
		NcSelect,
	},

	props: {
		id: {
			type: [String, Number],
			required: true,
		},
	},

	setup() {
		const seriesStore = useSeriesStore()
		const platformsStore = usePlatformsStore()
		const librariesStore = useLibrariesStore()
		return { seriesStore, platformsStore, librariesStore }
	},

	data() {
		return {
			formData: null,
			saving: false,
			selectedPlatform: null,
			selectedLanguage: null,
			selectedRating: null,
			languageOptions: LANGUAGE_OPTIONS,
			ratingOptions: getRatingOptions(),
		}
	},

	computed: {
		series() {
			return this.seriesStore.currentSeries
		},

		loading() {
			return this.seriesStore.loading
		},

		platformOptions() {
			return getPlatformOptions(this.platformsStore.platforms, this.series)
		},
	},

	watch: {
		series: {
			immediate: true,
			handler(series) {
				if (series) {
					this.formData = {
						title: series.title,
						isFavorite: !!series.isFavorite,
						watchedAt: series.watchedAt || '',
					}
					this.selectedPlatform = this.platformOptions.find((p) => p.id === series.platformId) ?? null
					this.selectedLanguage = series.languageWatched
						? this.languageOptions.find((l) => l.id === series.languageWatched) || null
						: null
					this.selectedRating = series.rating
						? this.ratingOptions.find((r) => r.id === series.rating) || null
						: null
				}
			},
		},
	},

	created() {
		this.platformsStore.fetchAll()
		this.loadSeries()
	},

	methods: {
		async loadSeries() {
			// The active library id is only known once the libraries are loaded; without it
			// a direct load of this page would ask the personal library.
			await this.librariesStore.whenReady()
			await this.seriesStore.fetchOne(this.id)
		},

		async saveSeries() {
			this.saving = true
			const watch = {
				platformId: this.selectedPlatform?.id || null,
				languageWatched: this.selectedLanguage?.id || null,
				rating: this.selectedRating?.id || null,
				watchedAt: this.formData.watchedAt || null,
			}
			const data = { title: this.formData.title, ...watch }
			// Only send what was edited: the rest may have changed elsewhere meanwhile.
			Object.keys(data)
				.filter((field) => data[field] === (this.series[field] || null))
				.forEach((field) => delete data[field])
			// Without a date, the first details of a show would be saved as watched today.
			if (!Object.keys(watch).some((field) => this.series[field])) {
				data.watchedAt = watch.watchedAt
			}
			const series = await this.seriesStore.update(this.id, { ...data, isFavorite: this.formData.isFavorite })
			if (series) {
				this.$router.push({ name: 'series-detail', params: { id: this.id } })
			}
			this.saving = false
		},
	},
}
</script>

<style lang="scss" scoped>
.edit-series {
    padding: 20px;
    max-width: 900px;
    margin: 0 auto;
}

.page-header {
    margin-bottom: 20px;

    h2 {
        margin: 0;
        font-size: 24px;
    }
}

.loading {
    display: flex;
    justify-content: center;
    padding: 40px;
}

.series-form-section {
    background: var(--color-background-dark);
    border-radius: 8px;
    padding: 20px;

    .form-group {
        margin-bottom: 16px;

        label {
            display: block;
            margin-bottom: 4px;
            font-weight: 500;
        }

        // NcSelect has a top margin that NcTextField lacks, which pushes a
        // select below a text field in the same row (#70).
        :deep(.nc-select.v-select.select) {
            margin-top: 0;
        }
    }

    .form-row-inline {
        display: flex;
        gap: 16px;

        .form-group {
            flex: 1;
        }

        @media (max-width: 600px) {
            flex-direction: column;
            gap: 0;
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
