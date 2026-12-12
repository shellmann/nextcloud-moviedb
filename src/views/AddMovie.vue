<template>
	<div class="add-movie">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Add Movie') }}</h2>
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
					{{ t('moviedb', 'To search for movies and fetch metadata, you need a free TMDB API key.') }}
				</p>
				<ApiKeyAdminHint />
				<NcButton variant="primary" @click="$router.push({ name: 'settings' })">
					<template #icon>
						<Cog :size="20" />
					</template>
					{{ t('moviedb', 'Open Settings') }}
				</NcButton>
			</NcNoteCard>
		</div>

		<!-- Movie Form (shown when a movie is selected) -->
		<div v-else-if="selectedMovie" class="movie-form-section">
			<div class="form-header">
				<h3>{{ t('moviedb', 'Movie Details') }}</h3>
				<NcButton @click="selectedMovie = null">
					<template #icon>
						<ArrowLeft :size="20" />
					</template>
					{{ t('moviedb', 'Back to Search') }}
				</NcButton>
			</div>
			<MovieForm
				:movie="selectedMovie"
				:platforms="platforms"
				:saving="saving"
				@submit="saveMovie"
				@cancel="selectedMovie = null" />
		</div>

		<!-- Search Section (stays mounted while a title is open, so query, results and ticks survive "Back to Search") -->
		<TmdbSearchSection
			v-if="activeCanEdit && hasApiKey"
			v-show="!selectedMovie"
			multiSelect
			:batchBusy="batchProgress !== null"
			:batchProgress="batchProgress"
			@select="selectMovie"
			@addSelected="addSelectedTitles" />

		<!-- Duplicate Movie Dialog -->
		<NcDialog
			:open="showDuplicateDialog"
			:name="t('moviedb', 'Movie already in your list')"
			@update:open="showDuplicateDialog = $event">
			<p>{{ t('moviedb', 'You have already added this movie to your list. Would you like to view the existing entry?') }}</p>
			<template #actions>
				<NcButton @click="showDuplicateDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton
					variant="primary"
					:disabled="!duplicateExistingId"
					@click="viewExistingMovie">
					{{ t('moviedb', 'View existing entry') }}
				</NcButton>
			</template>
		</NcDialog>
	</div>
</template>

<script>
import { showError } from '@nextcloud/dialogs'
import { NcButton, NcDialog, NcNoteCard } from '@nextcloud/vue'
import ArrowLeft from 'vue-material-design-icons/ArrowLeft.vue'
import Cog from 'vue-material-design-icons/Cog.vue'
import ApiKeyAdminHint from '../components/ApiKeyAdminHint.vue'
import MovieForm from '../components/MovieForm.vue'
import TmdbSearchSection from '../components/TmdbSearchSection.vue'
import { addSelected, reportBatchResult } from '../composables/useBatchAdd.js'
import { useSearchSelection } from '../composables/useSearchSelection.js'
import api from '../services/api.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { usePlatformsStore } from '../stores/platforms.js'
import { useSeriesStore } from '../stores/series.js'
import { useSettingsStore } from '../stores/settings.js'
import { todayLocal } from '../utils/formatters.js'
import { moviePayloadFromDetails } from '../utils/tmdbPayload.js'

export default {
	name: 'AddMovie',
	components: {
		NcNoteCard,
		NcButton,
		NcDialog,
		ArrowLeft,
		Cog,
		MovieForm,
		TmdbSearchSection,
		ApiKeyAdminHint,
	},

	setup() {
		const moviesStore = useMoviesStore()
		const platformsStore = usePlatformsStore()
		const settingsStore = useSettingsStore()
		const librariesStore = useLibrariesStore()
		const seriesStore = useSeriesStore()
		const selection = useSearchSelection()
		return { moviesStore, seriesStore, platformsStore, settingsStore, librariesStore, selection }
	},

	data() {
		return {
			selectedMovie: null,
			saving: false,
			showDuplicateDialog: false,
			duplicateExistingId: null,
			batchProgress: null,
			leaving: false,
		}
	},

	computed: {
		activeCanEdit() {
			return this.librariesStore.activeCanEdit
		},

		hasApiKey() {
			return this.settingsStore.hasApiKey
		},

		platforms() {
			return this.platformsStore.platforms
		},

		tmdbLanguage() {
			return this.settingsStore.defaultLanguage || 'en-US'
		},
	},

	watch: {
		// The search section is only hidden while a title is open: put the focus where the user is
		// (the "Back to Search" button, then the search field again), not on the hidden result
		selectedMovie(value) {
			this.$nextTick(() => {
				const target = value
					? this.$el?.querySelector('.form-header button')
					: this.$el?.querySelector('input[type="text"]')
				target?.focus()
			})
		},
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
				this.$router.push({ name: 'movies' })
			}
		},

		async selectMovie(movie) {
			// Fetch full details from TMDB
			try {
				const response = await api.getTmdbMovieDetails(movie.id, this.tmdbLanguage)
				const details = response.data.movie

				this.selectedMovie = moviePayloadFromDetails(details, this.settingsStore.defaultWatchDate())

				// Scroll to top to show the form
				window.scrollTo({ top: 0, behavior: 'smooth' })
			} catch (error) {
				console.error('Failed to fetch movie details:', error)
				showError(t('moviedb', 'Failed to load movie details.'))
			}
		},

		async saveMovie(movieData) {
			// Prevent double submission
			if (this.saving) { return }

			this.saving = true
			const result = await this.moviesStore.create(movieData)
			this.saving = false

			if (result?.duplicate) {
				this.duplicateExistingId = result.existingId
				this.showDuplicateDialog = true
				return
			}
			if (result) {
				this.$router.push({ name: 'movies' })
			}
		},

		viewExistingMovie() {
			if (!this.duplicateExistingId) { return }
			const id = this.duplicateExistingId
			this.showDuplicateDialog = false
			this.$router.push({ name: 'movie-detail', params: { id: String(id) } })
		},
	},
}
</script>

<style lang="scss" scoped>
.add-movie {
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

.movie-form-section {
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

.import-link {
	margin: -8px 0 16px;
}
</style>
