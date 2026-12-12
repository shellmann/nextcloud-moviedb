<template>
	<div class="add-to-watchlist">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Add to Watchlist') }}</h2>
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
					{{ t('moviedb', 'Please configure your TMDB API key in') }}
					<router-link :to="{ name: 'settings' }">
						{{ t('moviedb', 'Settings') }}
					</router-link>
					{{ t('moviedb', 'to search for movies.') }}
				</p>
				<ApiKeyAdminHint />
			</NcNoteCard>
		</div>

		<!-- Movie Form (shown when a movie is selected) -->
		<div v-else-if="selectedMovie" class="movie-form-section">
			<div class="form-header">
				<h3>{{ t('moviedb', 'Add to Watchlist') }}</h3>
				<NcButton @click="selectedMovie = null">
					<template #icon>
						<ArrowLeft :size="20" />
					</template>
					{{ t('moviedb', 'Back to Search') }}
				</NcButton>
			</div>

			<NcNoteCard v-if="alreadyWatched" type="warning" class="already-watched-note">
				<p>{{ t('moviedb', 'You\'ve already watched this movie. If you add it to your watchlist and mark it as watched later, it will be logged as a rewatch.') }}</p>
			</NcNoteCard>

			<div class="selected-movie">
				<div v-if="selectedMovie.posterPath" class="movie-poster">
					<img :src="getPosterUrl(selectedMovie.posterPath, 'w200')" :alt="selectedMovie.title">
				</div>
				<div class="movie-info">
					<div class="title-row">
						<h4>{{ selectedMovie.title }}</h4>
						<span class="type-badge" :class="isSeries ? 'type-tv' : 'type-movie'">
							{{ isSeries ? t('moviedb', 'TV') : t('moviedb', 'Movie') }}
						</span>
					</div>
					<p v-if="selectedMovie.releaseDate" class="year">
						{{ selectedMovie.releaseDate.substring(0, 4) }}
					</p>
					<p v-if="selectedMovie.overview" class="overview">
						{{ selectedMovie.overview }}
					</p>

					<div class="form-group">
						<label>{{ t('moviedb', 'Notes (optional)') }}</label>
						<textarea
							v-model="notes"
							rows="3"
							:placeholder="t('moviedb', 'Why do you want to watch this?')" />
					</div>

					<div class="form-group">
						<label>{{ t('moviedb', 'Priority') }}</label>
						<NcSelect
							v-model="selectedPriority"
							:options="priorityOptions"
							:placeholder="t('moviedb', 'Select priority')"
							:aria-label-combobox="t('moviedb', 'Select priority')" />
					</div>

					<div class="form-actions">
						<NcButton @click="selectedMovie = null">
							{{ t('moviedb', 'Cancel') }}
						</NcButton>
						<NcButton variant="primary" :disabled="saving" @click="addToWatchlist">
							<template #icon>
								<PlaylistPlus :size="20" />
							</template>
							{{ t('moviedb', 'Add to Watchlist') }}
						</NcButton>
					</div>
				</div>
			</div>
		</div>

		<!-- Search Section (stays mounted while a title is open, so query, results and ticks survive "Back to Search") -->
		<TmdbSearchSection
			v-if="activeCanEdit && hasApiKey"
			v-show="!selectedMovie"
			:allowTypeToggle="true"
			multiSelect
			:showDateOption="false"
			:batchBusy="batchProgress !== null"
			:batchProgress="batchProgress"
			@select="selectItem"
			@addSelected="addSelectedTitles" />
	</div>
</template>

<script>
import { showError } from '@nextcloud/dialogs'
import { NcButton, NcNoteCard, NcSelect } from '@nextcloud/vue'
import ArrowLeft from 'vue-material-design-icons/ArrowLeft.vue'
import PlaylistPlus from 'vue-material-design-icons/PlaylistPlus.vue'
import ApiKeyAdminHint from '../components/ApiKeyAdminHint.vue'
import TmdbSearchSection from '../components/TmdbSearchSection.vue'
import { addSelectedToWatchlist, reportBatchResult } from '../composables/useBatchAdd.js'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { useSearchSelection } from '../composables/useSearchSelection.js'
import { getPriorityOptions, MEDIA_TYPE } from '../constants.js'
import api from '../services/api.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { useSettingsStore } from '../stores/settings.js'
import { useWatchlistStore } from '../stores/watchlist.js'

export default {
	name: 'AddToWatchlist',
	components: {
		NcNoteCard,
		NcButton,
		NcSelect,
		ArrowLeft,
		PlaylistPlus,
		TmdbSearchSection,
		ApiKeyAdminHint,
	},

	setup() {
		const watchlistStore = useWatchlistStore()
		const settingsStore = useSettingsStore()
		const moviesStore = useMoviesStore()
		const librariesStore = useLibrariesStore()
		const selection = useSearchSelection()
		return { watchlistStore, settingsStore, moviesStore, librariesStore, selection }
	},

	data() {
		return {
			selectedMovie: null,
			mediaType: MEDIA_TYPE.MOVIE,
			alreadyWatched: false,
			notes: '',
			selectedPriority: null,
			priorityOptions: getPriorityOptions(),
			saving: false,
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

		isSeries() {
			return this.mediaType === MEDIA_TYPE.SERIES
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
		getPosterUrl,
		async addSelectedTitles({ entries }) {
			if (this.batchProgress !== null || !entries.length) { return }
			// The library is fixed now: switching it while the requests run must not split the batch
			const libraryId = this.librariesStore.activeLibraryId
			this.batchProgress = { done: 0, total: entries.length }
			const result = await addSelectedToWatchlist(entries, {
				language: this.tmdbLanguage,
				create: (data) => this.watchlistStore.create(data, { silent: true, libraryId }),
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
				this.$router.push({ name: 'watchlist' })
			}
		},

		async selectItem(item, mediaType) {
			this.mediaType = mediaType || MEDIA_TYPE.MOVIE
			if (this.mediaType === MEDIA_TYPE.SERIES) {
				await this.selectSeries(item)
			} else {
				this.selectMovie(item)
			}
		},

		selectMovie(movie) {
			this.selectedMovie = {
				tmdbId: movie.id,
				title: movie.title,
				posterPath: movie.poster_path,
				overview: movie.overview,
				releaseDate: movie.release_date,
				genreIds: movie.genre_ids || [],
			}
			this.notes = ''
			this.selectedPriority = this.priorityOptions[0]
			this.alreadyWatched = this.moviesStore.movies.some((m) => m.tmdbId === movie.id)

			// Scroll to top to show the form
			window.scrollTo({ top: 0, behavior: 'smooth' })
		},

		async selectSeries(item) {
			try {
				// Fetch details so the watchlist row carries a usable first-air year,
				// full title, poster and overview (search results are sparse).
				const response = await api.getTmdbSeriesDetails(item.id, this.tmdbLanguage)
				const details = response.data.series
				this.selectedMovie = {
					tmdbId: details.id,
					title: details.name,
					posterPath: details.poster_path,
					overview: details.overview,
					releaseDate: details.first_air_date,
					genreIds: details.genres?.map((g) => g.id) || [],
				}
			} catch (error) {
				console.error('Failed to fetch series details:', error)
				showError(t('moviedb', 'Failed to load TV show details.'))
				return
			}
			this.notes = ''
			this.selectedPriority = this.priorityOptions[0]
			// Series have no single "watched" flag — never show the rewatch note.
			this.alreadyWatched = false

			window.scrollTo({ top: 0, behavior: 'smooth' })
		},

		async addToWatchlist() {
			this.saving = true
			const result = await this.watchlistStore.create({
				tmdbId: this.selectedMovie.tmdbId,
				title: this.selectedMovie.title,
				posterPath: this.selectedMovie.posterPath,
				overview: this.selectedMovie.overview,
				releaseDate: this.selectedMovie.releaseDate,
				genreIds: this.selectedMovie.genreIds,
				notes: this.notes,
				priority: this.selectedPriority?.id || 0,
				mediaType: this.mediaType,
			})
			if (result) {
				this.$router.push({ name: 'watchlist' })
			}
			this.saving = false
		},
	},
}
</script>

<style lang="scss" scoped>
.add-to-watchlist {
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

.already-watched-note {
	margin-bottom: 16px;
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

.selected-movie {
	display: flex;
	gap: 24px;

	@media (max-width: 600px) {
		flex-direction: column;
	}
}

.movie-poster {
	flex-shrink: 0;
	width: 150px;

	img {
		width: 100%;
		border-radius: 8px;
	}
}

.movie-info {
	flex: 1;

	.title-row {
		display: flex;
		align-items: center;
		gap: 8px;
		margin: 0 0 4px;
	}

	.type-badge {
		font-size: 10px;
		padding: 2px 8px;
		border-radius: 10px;
		font-weight: bold;
		text-transform: uppercase;

		&.type-movie {
			background: var(--color-primary-element-light);
			color: var(--color-primary-element-light-text);
		}

		&.type-tv {
			background: var(--color-success);
			color: var(--color-success-text, #fff);
		}
	}

	h4 {
		margin: 0 0 4px;
		font-size: 20px;
	}

	.year {
		color: var(--color-text-lighter);
		margin: 0 0 12px;
	}

	.overview {
		margin: 0 0 16px;
		line-height: 1.5;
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
