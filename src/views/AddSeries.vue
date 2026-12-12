<template>
	<div class="add-series">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Add TV Show') }}</h2>
		</div>
		<p v-if="activeCanEdit && hasApiKey" class="import-link">
			<router-link :to="{ name: 'import-list' }">
				{{ t('moviedb', 'Add a whole list of titles instead') }}
			</router-link>
		</p>

		<div v-if="!activeCanEdit" class="viewer-notice">
			<NcNoteCard type="info">
				<p>{{ t('moviedb', 'You have view-only access to this library and cannot add items.') }}</p>
			</NcNoteCard>
		</div>

		<div v-else-if="!hasApiKey" class="api-key-warning">
			<NcNoteCard type="warning">
				<p>
					<strong>{{ t('moviedb', 'TMDB API Key Required') }}</strong><br>
					{{ t('moviedb', 'To search for TV shows and fetch metadata, you need a free TMDB API key.') }}
					<router-link :to="{ name: 'settings' }">
						{{ t('moviedb', 'Settings') }}
					</router-link>
				</p>
				<ApiKeyAdminHint />
			</NcNoteCard>
		</div>

		<!-- Confirm section (shown when a series is selected) -->
		<div v-else-if="selectedSeries" class="series-form-section">
			<div class="form-header">
				<h3>{{ t('moviedb', 'TV Show Details') }}</h3>
				<NcButton @click="selectedSeries = null">
					<template #icon>
						<ArrowLeft :size="20" />
					</template>
					{{ t('moviedb', 'Back to Search') }}
				</NcButton>
			</div>

			<div class="series-preview">
				<div v-if="selectedSeries.posterPath" class="preview-poster">
					<img :src="posterUrl" :alt="selectedSeries.title">
				</div>
				<div class="preview-info">
					<h4>{{ selectedSeries.title }}</h4>
					<p v-if="selectedSeries.firstAirDate" class="preview-meta">
						{{ selectedSeries.firstAirDate.substring(0, 4) }} ·
						{{ t('moviedb', '{n} seasons', { n: selectedSeries.numberOfSeasons || 0 }) }} ·
						{{ t('moviedb', '{n} episodes', { n: selectedSeries.numberOfEpisodes || 0 }) }}
					</p>
					<p v-if="selectedSeries.overview" class="preview-overview">
						{{ selectedSeries.overview }}
					</p>
					<NcCheckboxRadioSwitch v-model="isFavorite" class="favorite-toggle">
						{{ t('moviedb', 'Mark as Favorite') }}
					</NcCheckboxRadioSwitch>

					<!-- Series-level watch metadata (the show owns these, like a movie). -->
					<div class="watch-meta">
						<div class="watch-meta-row">
							<div class="watch-meta-field">
								<label>{{ t('moviedb', 'Platform') }}</label>
								<NcSelect
									v-model="selectedPlatform"
									:options="platformOptions"
									:placeholder="t('moviedb', 'Select platform')"
									:aria-label-combobox="t('moviedb', 'Select platform')" />
							</div>
							<div class="watch-meta-field">
								<label>{{ t('moviedb', 'Language Watched') }}</label>
								<NcSelect
									v-model="selectedLanguage"
									:options="languageOptions"
									:placeholder="t('moviedb', 'Select language')"
									:aria-label-combobox="t('moviedb', 'Select language')" />
							</div>
						</div>
						<div class="watch-meta-row">
							<div class="watch-meta-field">
								<label for="moviedb-add-series-date-watched">{{ t('moviedb', 'Date Watched') }}</label>
								<NcTextField
									id="moviedb-add-series-date-watched"
									v-model="dateWatched"
									type="date"
									labelOutside />
							</div>
							<div class="watch-meta-field">
								<label>{{ t('moviedb', 'Rating') }}</label>
								<NcSelect
									v-model="selectedRating"
									:options="ratingOptions"
									:placeholder="t('moviedb', 'Select rating')"
									:aria-label-combobox="t('moviedb', 'Select rating')" />
							</div>
						</div>
					</div>

					<NcNoteCard type="info">
						{{ t('moviedb', 'All seasons and episodes will be imported. You can then mark episodes, seasons, or the whole show as watched.') }}
					</NcNoteCard>
				</div>
			</div>

			<div class="form-actions">
				<NcButton @click="selectedSeries = null">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="primary" :disabled="saving" @click="saveSeries">
					<template v-if="saving" #icon>
						<NcLoadingIcon :size="20" />
					</template>
					{{ saving ? t('moviedb', 'Importing episodes…') : t('moviedb', 'Add TV Show') }}
				</NcButton>
			</div>
		</div>

		<!-- Search Section (shown when no series is selected) -->
		<TmdbSearchSection
			v-if="activeCanEdit && hasApiKey"
			v-show="!selectedSeries"
			initialMediaType="series"
			multiSelect
			:batchBusy="batchProgress !== null"
			:batchProgress="batchProgress"
			@select="selectSeries"
			@addSelected="addSelectedTitles" />

		<!-- Duplicate Dialog -->
		<NcDialog
			:open="showDuplicateDialog"
			:name="t('moviedb', 'TV show already in your list')"
			@update:open="showDuplicateDialog = $event">
			<p>{{ t('moviedb', 'You have already added this TV show. Would you like to view the existing entry?') }}</p>
			<template #actions>
				<NcButton @click="showDuplicateDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton
					variant="primary"
					:disabled="!duplicateExistingId"
					@click="viewExistingSeries">
					{{ t('moviedb', 'View existing entry') }}
				</NcButton>
			</template>
		</NcDialog>
	</div>
</template>

<script>
import { showError } from '@nextcloud/dialogs'
import { NcButton, NcCheckboxRadioSwitch, NcDialog, NcLoadingIcon, NcNoteCard, NcSelect, NcTextField } from '@nextcloud/vue'
import ArrowLeft from 'vue-material-design-icons/ArrowLeft.vue'
import ApiKeyAdminHint from '../components/ApiKeyAdminHint.vue'
import TmdbSearchSection from '../components/TmdbSearchSection.vue'
import { addSelected, reportBatchResult } from '../composables/useBatchAdd.js'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { useSearchSelection } from '../composables/useSearchSelection.js'
import { getRatingOptions, LANGUAGE_OPTIONS } from '../constants.js'
import api from '../services/api.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { usePlatformsStore } from '../stores/platforms.js'
import { useSeriesStore } from '../stores/series.js'
import { useSettingsStore } from '../stores/settings.js'
import { todayLocal } from '../utils/formatters.js'
import { seriesPayloadFromDetails } from '../utils/tmdbPayload.js'

export default {
	name: 'AddSeries',
	components: {
		NcNoteCard,
		NcButton,
		NcCheckboxRadioSwitch,
		NcDialog,
		NcLoadingIcon,
		NcSelect,
		NcTextField,
		ArrowLeft,
		TmdbSearchSection,
		ApiKeyAdminHint,
	},

	setup() {
		const seriesStore = useSeriesStore()
		const settingsStore = useSettingsStore()
		const platformsStore = usePlatformsStore()
		const librariesStore = useLibrariesStore()
		const moviesStore = useMoviesStore()
		const selection = useSearchSelection()
		return { seriesStore, moviesStore, settingsStore, platformsStore, librariesStore, selection }
	},

	data() {
		return {
			selectedSeries: null,
			isFavorite: false,
			saving: false,
			batchProgress: null,
			leaving: false,
			showDuplicateDialog: false,
			duplicateExistingId: null,
			selectedPlatform: null,
			selectedLanguage: null,
			selectedRating: null,
			dateWatched: '',
			languageOptions: LANGUAGE_OPTIONS,
			ratingOptions: getRatingOptions(),
		}
	},

	computed: {
		activeCanEdit() {
			return this.librariesStore.activeCanEdit
		},

		hasApiKey() {
			return this.settingsStore.hasApiKey
		},

		tmdbLanguage() {
			return this.settingsStore.defaultLanguage || 'en-US'
		},

		posterUrl() {
			return getPosterUrl(this.selectedSeries?.posterPath, 'w300')
		},

		platformOptions() {
			return this.platformsStore.platforms.map((p) => ({ id: p.id, label: p.name }))
		},
	},

	watch: {
		// The search section is only hidden while a title is open: put the focus where the user is
		// (the "Back to Search" button, then the search field again), not on the hidden result
		selectedSeries(value) {
			this.$nextTick(() => {
				const target = value
					? this.$el?.querySelector('.form-header button')
					: this.$el?.querySelector('input[type="text"]')
				target?.focus()
			})
		},
	},

	created() {
		this.platformsStore.fetchAll()
	},

	beforeUnmount() {
		// A running batch stops starting new titles and leaves the shared selection and the router alone
		this.leaving = true
		this.selection.clear()
	},

	methods: {
		async addSelectedTitles({ entries, emptyDate }) {
			if (this.batchProgress !== null || !entries.length) { return }
			// The library is fixed now: switching it while the requests run must not split the batch
			const libraryId = this.librariesStore.activeLibraryId
			this.batchProgress = { done: 0, total: entries.length }
			const result = await addSelected(entries, {
				language: this.tmdbLanguage,
				dateWatched: emptyDate ? '' : todayLocal(),
				createMovie: (data) => this.moviesStore.create(data, { silent: true, libraryId }),
				createSeries: (data) => this.seriesStore.create(data, { silent: true, libraryId }),
				shouldStop: () => this.leaving,
				onProgress: (done, total) => { this.batchProgress = { done, total } },
			})
			this.batchProgress = null
			// The library was switched while the requests ran: the titles are in the old one
			const switched = libraryId !== this.librariesStore.activeLibraryId
			reportBatchResult(result, switched ? this.librariesStore.libraries.find((l) => l.id === libraryId)?.name ?? '' : null)
			if (this.leaving) { return }
			this.selection.clear()
			if (result.added.length && !switched) {
				this.$router.push({ name: 'series' })
			}
		},

		async selectSeries(item) {
			try {
				const response = await api.getTmdbSeriesDetails(item.id, this.tmdbLanguage)
				const details = response.data.series

				this.selectedSeries = seriesPayloadFromDetails(details)
				this.isFavorite = false
				this.selectedPlatform = null
				this.selectedLanguage = this.languageOptions.find((l) => l.id === this.tmdbLanguage) || null
				this.selectedRating = null
				this.dateWatched = this.settingsStore.defaultWatchDate()
				window.scrollTo({ top: 0, behavior: 'smooth' })
			} catch (error) {
				console.error('Failed to fetch series details:', error)
				showError(t('moviedb', 'Failed to load TV show details.'))
			}
		},

		async saveSeries() {
			if (this.saving) { return }

			this.saving = true
			const result = await this.seriesStore.create({
				...this.selectedSeries,
				isFavorite: this.isFavorite,
				language: this.tmdbLanguage,
				platformId: this.selectedPlatform?.id || null,
				languageWatched: this.selectedLanguage?.id || null,
				rating: this.selectedRating?.id || null,
				watchedAt: this.dateWatched || null,
			})
			this.saving = false

			if (result?.duplicate) {
				this.duplicateExistingId = result.existingId
				this.showDuplicateDialog = true
				return
			}
			if (result) {
				this.$router.push({ name: 'series-detail', params: { id: String(result.id) } })
			}
		},

		viewExistingSeries() {
			if (!this.duplicateExistingId) { return }
			const id = this.duplicateExistingId
			this.showDuplicateDialog = false
			this.$router.push({ name: 'series-detail', params: { id: String(id) } })
		},
	},
}
</script>

<style lang="scss" scoped>
.add-series {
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

.api-key-warning {
	margin-bottom: 20px;
}

.series-form-section {
	background: var(--color-background-dark);
	border-radius: 8px;
	padding: 20px;

	.form-header {
		display: flex;
		justify-content: space-between;
		align-items: center;
		margin-bottom: 16px;

		h3 {
			margin: 0;
		}
	}
}

.series-preview {
	display: flex;
	gap: 24px;

	@media (max-width: 600px) {
		flex-direction: column;
	}
}

.preview-poster {
	flex-shrink: 0;
	width: 150px;

	img {
		width: 100%;
		border-radius: 8px;
	}
}

.preview-info {
	flex: 1;
	min-width: 0;

	h4 {
		margin: 0 0 8px;
		font-size: 20px;
	}

	.preview-meta {
		color: var(--color-text-lighter);
		margin: 0 0 12px;
	}

	.preview-overview {
		line-height: 1.5;
		margin: 0 0 16px;
	}

	.favorite-toggle {
		margin-bottom: 16px;
	}
}

.watch-meta {
	display: flex;
	flex-direction: column;
	gap: 12px;
	margin-bottom: 16px;

	.watch-meta-row {
		display: flex;
		gap: 16px;

		@media (max-width: 600px) {
			flex-direction: column;
		}
	}

	.watch-meta-field {
		flex: 1;
		min-width: 0;

		label {
			display: block;
			margin-bottom: 4px;
			font-size: 14px;
		}

		// NcSelect has a top margin that NcTextField lacks, which pushes a
		// select below a text field in the same row (#70).
		:deep(.nc-select.v-select.select) {
			margin-top: 0;
			min-width: 0;
			width: 100%;
		}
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

.import-link {
	margin: -8px 0 16px;
}
</style>
