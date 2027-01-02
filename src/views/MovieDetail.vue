<template>
	<div class="movie-detail">
		<div v-if="loading" class="loading">
			<NcLoadingIcon :size="44" />
		</div>

		<template v-else-if="movie">
			<div class="movie-backdrop" :style="backdropStyle" />

			<div class="movie-content">
				<div class="back-link">
					<NcButton @click="$router.push({ name: 'movies' })">
						<template #icon>
							<ArrowLeft :size="20" />
						</template>
						{{ t('moviedb', 'Back to Movies') }}
					</NcButton>
				</div>

				<div class="movie-poster">
					<img v-if="movie.posterPath" :src="posterUrl" :alt="movie.title">
					<div v-else class="no-poster">
						{{ t('moviedb', 'No poster') }}
					</div>
				</div>

				<div class="movie-info">
					<div class="movie-header">
						<div class="movie-titles">
							<h2>{{ movie.title }}</h2>
							<p v-if="movie.originalTitle && movie.originalTitle !== movie.title" class="original-title">
								{{ movie.originalTitle }}
							</p>
						</div>
						<div class="movie-actions">
							<NcButton
								v-if="trailer"
								class="trailer-button"
								:href="trailer.url"
								target="_blank">
								<template #icon>
									<Play :size="20" />
								</template>
								{{ t('moviedb', 'Play trailer') }}
								<span class="hidden-visually">{{ t('moviedb', '(opens {site} in a new tab)', { site: trailer.site }) }}</span>
							</NcButton>
							<NcButton v-if="activeCanEdit" @click="editMovie">
								<template #icon>
									<Pencil :size="20" />
								</template>
								{{ t('moviedb', 'Edit') }}
							</NcButton>
							<NcButton
								v-if="activeCanEdit"
								variant="error"
								@click="confirmDelete">
								<template #icon>
									<Delete :size="20" />
								</template>
								{{ t('moviedb', 'Delete') }}
							</NcButton>
						</div>
					</div>

					<div class="movie-meta">
						<span v-if="movie.releaseYear">{{ movie.releaseYear }}</span>
						<span v-if="movie.runtime">{{ formatRuntime(movie.runtime) }}</span>
						<span v-if="movie.director">{{ t('moviedb', 'Director') }}: {{ movie.director }}</span>
					</div>

					<div v-if="latestWatch && latestWatch.rating" class="movie-rating">
						<RatingStars :rating="latestWatch.rating" :max="10" readonly />
						<span>{{ latestWatch.rating }}/10</span>
					</div>

					<p v-if="movie.overview" class="movie-overview">
						{{ movie.overview }}
					</p>

					<div v-if="latestWatch && latestWatch.review" class="movie-review">
						<h3>{{ t('moviedb', 'Review') }}</h3>
						<p>{{ latestWatch.review }}</p>
					</div>

					<WhereToWatch :watch="extras?.watch || null" />

					<CastList :cast="movie.castData || []" class="movie-cast" />

					<!-- Watch history -->
					<div class="watch-history">
						<div class="watch-history-header">
							<h3>{{ t('moviedb', 'Watch history') }}</h3>
							<NcButton v-if="activeCanEdit" @click="openLogDialog()">
								<template #icon>
									<Plus :size="20" />
								</template>
								{{ t('moviedb', 'Log again') }}
							</NcButton>
						</div>

						<div v-if="watchesStore.loading" class="watches-loading">
							<NcLoadingIcon :size="24" />
						</div>

						<div v-else-if="watches.length === 0" class="watches-empty">
							{{ t('moviedb', 'No watch history yet.') }}
						</div>

						<ul v-else class="watches-list">
							<li v-for="watch in watches" :key="watch.id" class="watch-entry">
								<span class="watch-date">{{ watch.watchedAt ? formatDate(watch.watchedAt) : t('moviedb', 'Unknown date') }}</span>
								<span v-if="watch.rating" class="watch-rating">★ {{ watch.rating }}/10</span>
								<span v-if="watch.platformName || getPlatformName(watch.platformId)" class="watch-platform">{{ watch.platformName || getPlatformName(watch.platformId) }}</span>
								<span v-if="watch.languageWatched" class="watch-language"><span aria-hidden="true">{{ getLanguageFlag(watch.languageWatched) }}</span> {{ getLanguageName(watch.languageWatched) }}</span>
								<span v-if="watch.review" class="watch-review-indicator" :title="watch.review">💬</span>
								<div v-if="activeCanEdit" class="watch-actions">
									<NcButton
										variant="tertiary"
										:aria-label="t('moviedb', 'Edit viewing: {date}', { date: watch.watchedAt ? formatDate(watch.watchedAt) : t('moviedb', 'Unknown date') })"
										@click="openLogDialog(watch)">
										<template #icon>
											<Pencil :size="20" />
										</template>
									</NcButton>
									<NcActions v-if="watches.length > 1">
										<NcActionButton @click="deleteWatch(watch.id)">
											<template #icon>
												<Delete :size="20" />
											</template>
											{{ t('moviedb', 'Delete') }}
										</NcActionButton>
									</NcActions>
								</div>
							</li>
						</ul>
					</div>
				</div>
			</div>
		</template>

		<NcEmptyContent v-else :name="t('moviedb', 'Movie not found')">
			<template #icon>
				<Movie :size="64" />
			</template>
		</NcEmptyContent>

		<!-- Delete Confirmation Dialog -->
		<NcDialog
			:open="showDeleteDialog"
			:name="t('moviedb', 'Delete Movie')"
			@update:open="showDeleteDialog = $event">
			<p>{{ t('moviedb', 'Are you sure you want to delete this movie?') }}</p>
			<template #actions>
				<NcButton @click="showDeleteDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="error" @click="deleteMovie">
					{{ t('moviedb', 'Delete') }}
				</NcButton>
			</template>
		</NcDialog>

		<!-- Log a viewing, or edit one of the history -->
		<NcDialog
			:open="showLogDialog"
			:name="editedWatchId === null ? t('moviedb', 'Log watch') : t('moviedb', 'Edit viewing')"
			@update:open="showLogDialog = $event">
			<div class="log-watch-form">
				<label>{{ t('moviedb', 'Date watched') }}
					<input v-model="logForm.watchedAt" type="date" class="log-input">
				</label>
				<div class="log-date-actions">
					<NcButton
						variant="tertiary"
						size="small"
						@click="setLogToday">
						{{ t('moviedb', 'Today') }}
					</NcButton>
					<NcButton
						variant="tertiary"
						size="small"
						@click="logForm.watchedAt = ''">
						{{ t('moviedb', 'Clear') }}
					</NcButton>
				</div>
				<div class="log-rating-row">
					<label>{{ t('moviedb', 'Rating') }}</label>
					<div class="log-rating-control">
						<RatingStars :rating="logForm.rating || 0" :max="10" @update="logForm.rating = $event" />
						<span v-if="logForm.rating" class="log-rating-value">{{ logForm.rating }}/10</span>
						<button v-if="logForm.rating" class="log-rating-clear" @click="logForm.rating = null">
							×
						</button>
					</div>
				</div>
				<label>{{ t('moviedb', 'Review') }}
					<textarea v-model="logForm.review" class="log-input" rows="3" />
				</label>
			</div>
			<template #actions>
				<NcButton @click="showLogDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="primary" :disabled="savingLog" @click="submitLog">
					{{ t('moviedb', 'Save') }}
				</NcButton>
			</template>
		</NcDialog>
	</div>
</template>

<script>
import { NcActionButton, NcActions, NcButton, NcDialog, NcEmptyContent, NcLoadingIcon } from '@nextcloud/vue'
import ArrowLeft from 'vue-material-design-icons/ArrowLeft.vue'
import Delete from 'vue-material-design-icons/Delete.vue'
import Movie from 'vue-material-design-icons/Movie.vue'
import Pencil from 'vue-material-design-icons/Pencil.vue'
import Play from 'vue-material-design-icons/Play.vue'
import Plus from 'vue-material-design-icons/Plus.vue'
import CastList from '../components/CastList.vue'
import RatingStars from '../components/RatingStars.vue'
import WhereToWatch from '../components/WhereToWatch.vue'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { useTmdbExtras } from '../composables/useTmdbExtras.js'
import { getLanguageFlag, getLanguageName } from '../constants.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { usePlatformsStore } from '../stores/platforms.js'
import { useSettingsStore } from '../stores/settings.js'
import { useWatchesStore } from '../stores/watches.js'
import { formatDate, formatRuntime, todayLocal } from '../utils/formatters.js'

export default {
	name: 'MovieDetail',
	components: {
		NcButton,
		NcLoadingIcon,
		NcEmptyContent,
		NcDialog,
		NcActions,
		NcActionButton,
		CastList,
		WhereToWatch,
		Play,
		Pencil,
		Delete,
		ArrowLeft,
		Movie,
		Plus,
		RatingStars,
	},

	props: {
		id: {
			type: [String, Number],
			required: true,
		},
	},

	setup(props) {
		const moviesStore = useMoviesStore()
		const platformsStore = usePlatformsStore()
		const watchesStore = useWatchesStore()
		const librariesStore = useLibrariesStore()
		const settingsStore = useSettingsStore()
		// Trailer and streaming offers of the movie of this route (never of the previous one).
		const { extras } = useTmdbExtras(
			() => {
				const current = moviesStore.currentMovie
				return current && String(current.id) === String(props.id) && current.tmdbId
					? { type: 'movie', tmdbId: current.tmdbId }
					: null
			},
			() => settingsStore.defaultLanguage || 'en-US',
		)
		return { moviesStore, platformsStore, watchesStore, librariesStore, settingsStore, extras }
	},

	data() {
		return {
			gone: false,
			showDeleteDialog: false,
			showLogDialog: false,
			/** Viewing the log dialog edits; null logs a new one */
			editedWatchId: null,
			/** What the dialog showed for it at first: only changes are saved */
			editedFrom: null,
			/** Counts the openings of the dialog: a slow save must not close a later one */
			logOpened: 0,
			savingLog: false,
			logForm: {
				watchedAt: this.settingsStore.defaultWatchDate(),
				rating: null,
				review: '',
			},
		}
	},

	computed: {
		watches() {
			// Only the history of the movie of this route (never the previous movie's).
			return String(this.watchesStore.movieId) === String(this.id) ? this.watchesStore.watches : []
		},

		movie() {
			// Only the movie of this route, never the previous one while the next is loading.
			const current = this.moviesStore.currentMovie
			return current && String(current.id) === String(this.id) ? current : null
		},

		loading() {
			return this.moviesStore.loading
		},

		trailer() {
			return this.extras?.trailer || null
		},

		platforms() {
			return this.platformsStore.platforms
		},

		latestWatch() {
			// Store returns watches sorted by watched_at DESC, so the first is latest.
			return this.watches[0] ?? null
		},

		posterUrl() {
			return getPosterUrl(this.movie?.posterPath, 'w500')
		},

		backdropStyle() {
			if (!this.movie?.backdropPath) { return {} }
			const url = getPosterUrl(this.movie.backdropPath, 'w1280')
			return {
				backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.7), var(--color-main-background)), url(${url})`,
			}
		},

		activeCanEdit() {
			return this.librariesStore.activeCanEdit
		},
	},

	watch: {
		// The router reuses this component when only the id changes. An open dialog belongs to
		// the previous movie: close it, so confirming cannot act on the new one.
		id() {
			this.showDeleteDialog = false
			this.showLogDialog = false
			this.loadMovie()
		},
	},

	created() {
		this.loadMovie()
	},

	beforeUnmount() {
		this.gone = true
	},

	methods: {
		/**
		 * Opens the dialog for a new viewing, or for one of the history.
		 *
		 * @param {object|null} watch - Viewing to edit
		 */
		openLogDialog(watch = null) {
			if (watch) {
				this.logForm = { watchedAt: watch.watchedAt ?? '', rating: watch.rating, review: watch.review ?? '' }
			} else if (this.editedWatchId !== null || this.savingLog) {
				// The form still holds the viewing edited last, or the one being saved
				this.logForm = this.emptyLogForm()
			}
			this.editedWatchId = watch?.id ?? null
			this.editedFrom = watch ? this.logData() : null
			this.logOpened++
			this.savingLog = false
			this.showLogDialog = true
		},

		emptyLogForm() {
			return { watchedAt: this.settingsStore.defaultWatchDate(), rating: null, review: '' }
		},

		logData() {
			return {
				watchedAt: this.logForm.watchedAt || null,
				rating: this.logForm.rating || null,
				review: this.logForm.review || null,
			}
		},

		setLogToday() {
			this.logForm.watchedAt = todayLocal()
		},

		async loadMovie() {
			// After every await: the page may be gone, or the route may have moved on to another
			// movie. A stale continuation must not start new requests (the newest request token
			// would let the old movie's history win).
			const id = this.id
			const stale = () => this.gone || id !== this.id
			// Wait for libraries so the active library id is known before fetching.
			await this.librariesStore.whenReady()
			if (stale()) { return }
			await this.moviesStore.fetchOne(id)
			if (stale()) { return }
			await this.watchesStore.fetchForMovie(id)
		},

		formatRuntime,
		formatDate,
		getLanguageFlag,
		getLanguageName,
		getPlatformName(platformId) {
			if (!platformId) { return null }
			return this.platforms.find((p) => p.id === platformId)?.name ?? null
		},

		editMovie() {
			this.$router.push({ name: 'edit-movie', params: { id: this.id } })
		},

		confirmDelete() {
			this.showDeleteDialog = true
		},

		async deleteMovie() {
			const success = await this.moviesStore.delete(this.id)
			if (success) {
				this.$router.push({ name: 'movies' })
			}
			this.showDeleteDialog = false
		},

		async submitLog() {
			if (this.savingLog) { return }
			this.savingLog = true
			const opened = this.logOpened
			const data = this.logData()
			let saved
			if (this.editedWatchId !== null) {
				// Only send what was edited: the rest may have changed elsewhere meanwhile
				const changes = Object.fromEntries(Object.entries(data).filter(([field, value]) => value !== this.editedFrom[field]))
				saved = !Object.keys(changes).length || await this.watchesStore.update(this.id, this.editedWatchId, changes)
			} else {
				saved = await this.watchesStore.create(this.id, data)
			}
			// Opened again meanwhile: the dialog holds another entry now
			if (opened !== this.logOpened) { return }
			this.savingLog = false
			// Keep the dialog and its values when saving failed
			if (!saved) { return }
			this.showLogDialog = false
			this.editedWatchId = null
			this.logForm = this.emptyLogForm()
		},

		async deleteWatch(watchId) {
			await this.watchesStore.delete(this.id, watchId)
		},
	},
}
</script>

<style lang="scss" scoped>
.movie-detail {
    min-height: 100%;
}

.loading {
    display: flex;
    justify-content: center;
    padding: 40px;
}

.movie-backdrop {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 300px;
    background-size: cover;
    background-position: center;
    z-index: 0;
}

.movie-content {
    position: relative;
    z-index: 1;
    display: flex;
    gap: 32px;
    padding: 20px;
    padding-top: 100px;
    max-width: 1000px;
    margin: 0 auto;
    flex-wrap: wrap;

    @media (max-width: 768px) {
        flex-direction: column;
        align-items: center;
        padding-top: 40px;
    }
}

.back-link {
    width: 100%;
    margin-bottom: 8px;
}

.movie-poster {
    flex-shrink: 0;
    width: 250px;

    img {
        width: 100%;
        border-radius: 8px;
        box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
    }

    .no-poster {
        width: 100%;
        aspect-ratio: 2/3;
        background: var(--color-background-dark);
        border-radius: 8px;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--color-main-text);
    }
}

.movie-info {
    flex: 1;
}

.movie-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    flex-wrap: wrap;
    gap: 16px;
    margin-bottom: 12px;

    .movie-titles {
        flex: 1 1 240px;
        min-width: 0;

        h2 {
            margin: 0;
            font-size: 28px;
        }

        .original-title {
            margin: 4px 0 0;
            font-size: 16px;
            color: var(--color-text-lighter);
            font-style: italic;
        }
    }

    .movie-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }

    @media (max-width: 600px) {
        flex-direction: column;

        .movie-titles h2 {
            font-size: 22px;
        }
    }
}

.movie-meta {
    display: flex;
    gap: 16px;
    color: var(--color-text-lighter);
    margin-bottom: 16px;
}

.movie-rating {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-bottom: 16px;

    span {
        font-size: 18px;
        font-weight: bold;
    }
}

.movie-overview {
    line-height: 1.6;
    margin-bottom: 16px;
}

.movie-review {
    background: var(--color-background-dark);
    border-radius: 8px;
    padding: 16px;
    margin-bottom: 16px;

    h3 {
        margin: 0 0 8px;
        font-size: 1.1em;
    }

    p {
        margin: 0;
        white-space: pre-wrap;
    }
}

.watch-history {
    margin-top: 24px;

    &-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 12px;

        h3 {
            margin: 0;
            font-size: 1.1em;
        }
    }
}

.watches-loading,
.watches-empty {
    padding: 12px 0;
    color: var(--color-text-lighter);
}

.watches-list {
    list-style: none;
    padding: 0;
    margin: 0;
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.watch-entry {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    padding: 8px 12px;
    background: var(--color-background-dark);
    border-radius: 6px;
    font-size: 14px;

    .watch-date {
        font-weight: 500;
        flex-shrink: 0;
    }

    .watch-actions {
        display: flex;
        margin-inline-start: auto;
    }

    .watch-rating {
        color: var(--color-text-maxcontrast);
    }

    .watch-platform,
    .watch-language,
    .watch-review-indicator {
        color: var(--color-text-maxcontrast);
    }

    > :last-child {
        margin-left: auto;
    }
}

.log-watch-form {
    display: flex;
    flex-direction: column;
    gap: 12px;

    label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 14px;
    }

    .log-date-actions {
        display: flex;
        justify-content: flex-end;
        gap: 4px;
        margin-top: -8px;
    }

    .log-rating-row {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 14px;
    }

    .log-rating-control {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
    }

    .log-rating-value {
        font-size: 13px;
        color: var(--color-text-maxcontrast);
    }

    .log-rating-clear {
        background: none;
        border: none;
        cursor: pointer;
        color: var(--color-text-lighter);
        font-size: 16px;
        padding: 0 4px;
        line-height: 1;

        &:hover {
            color: var(--color-main-text);
        }
    }

    .log-input {
        border: 1px solid var(--color-border);
        border-radius: 4px;
        padding: 6px 8px;
        background: var(--color-main-background);
        color: var(--color-main-text);
        font-size: 14px;
    }
}
</style>
