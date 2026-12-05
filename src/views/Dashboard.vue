<template>
	<div class="dashboard">
		<div class="dashboard-header">
			<h2>{{ t('moviedb', 'Dashboard') }}</h2>
		</div>

		<div v-if="!hasApiKey" class="api-key-warning">
			<NcNoteCard type="warning">
				<p>
					<strong>{{ t('moviedb', 'TMDB API Key Required') }}</strong><br>
					{{ t('moviedb', 'To search for movies and fetch metadata, you need a free TMDB API key.') }}
					<router-link :to="{ name: 'settings' }">
						{{ t('moviedb', 'Settings') }}
					</router-link>.
				</p>
				<ApiKeyAdminHint />
			</NcNoteCard>
		</div>

		<div class="stats-grid">
			<div
				class="stat-card clickable accent-primary"
				role="link"
				tabindex="0"
				@click="$router.push({ name: 'movies' })"
				@keydown.enter="$router.push({ name: 'movies' })">
				<div class="stat-value">
					{{ stats.totalMovies }}
				</div>
				<div class="stat-label">
					{{ t('moviedb', 'Movies Watched') }}
				</div>
			</div>
			<div
				class="stat-card clickable accent-success"
				role="link"
				tabindex="0"
				@click="$router.push({ name: 'series' })"
				@keydown.enter="$router.push({ name: 'series' })">
				<div class="stat-value">
					{{ stats.totalSeries }}
				</div>
				<div class="stat-label">
					{{ t('moviedb', 'TV Shows') }}
				</div>
			</div>
			<div class="stat-card accent-warning">
				<div class="stat-value">
					{{ stats.totalEpisodesWatched }}
				</div>
				<div class="stat-label">
					{{ t('moviedb', 'Episodes Watched') }}
				</div>
			</div>
			<div class="stat-card accent-maxcontrast">
				<div class="stat-value">
					{{ stats.totalRuntimeHours }}h
				</div>
				<div class="stat-label">
					{{ t('moviedb', 'Total Runtime') }}
				</div>
			</div>
			<div class="stat-card accent-favorite">
				<div class="stat-value">
					{{ stats.averageRating || '-' }}
				</div>
				<div class="stat-label">
					{{ t('moviedb', 'Avg Rating') }}
				</div>
			</div>
			<div
				class="stat-card clickable accent-primary-light"
				role="link"
				tabindex="0"
				@click="$router.push({ name: 'watchlist' })"
				@keydown.enter="$router.push({ name: 'watchlist' })">
				<div class="stat-value">
					{{ stats.watchlistCount }}
				</div>
				<div class="stat-label">
					{{ t('moviedb', 'In Watchlist') }}
				</div>
			</div>
		</div>

		<div class="dashboard-sections">
			<!-- Hidden when switched off in the settings or when nothing is left to watch. -->
			<div v-if="showContinueWatching && continueWatching.length" class="section continue-section">
				<h3 id="continue-heading">
					{{ t('moviedb', 'Continue watching') }}
				</h3>
				<ul class="movie-row continue-row" aria-labelledby="continue-heading" role="list">
					<li v-for="item in continueWatching" :key="'continue-' + item.id">
						<ContinueWatchingCard
							:series="item"
							:canEdit="librariesStore.activeCanEdit"
							:libraryId="librariesStore.activeLibraryId"
							@open="goToSeries(item.id)"
							@changed="refreshAfterChange"
							@stopped="onStopped" />
					</li>
				</ul>
			</div>

			<!-- Shows you are up to date on whose next episode is announced. Hidden when
				 switched off in the settings or when nothing airs soon. -->
			<div v-if="showComingUp && comingUp.length" class="section coming-section">
				<h3 id="coming-heading">
					{{ t('moviedb', 'Coming up') }}
				</h3>
				<ul class="movie-row coming-row" aria-labelledby="coming-heading" role="list">
					<li v-for="item in comingUp" :key="'coming-' + item.id">
						<ComingUpCard :series="item" @open="goToSeries(item.id)" />
					</li>
				</ul>
			</div>

			<div class="section">
				<!-- Focus target when the last "continue watching" card disappears. -->
				<h3 ref="recentHeading" tabindex="-1">
					{{ t('moviedb', 'Recently Watched') }}
				</h3>
				<div v-if="recentItems.length" class="movie-row">
					<template v-for="item in recentItems">
						<MovieCard
							v-if="item._type === 'movie'"
							:key="'movie-' + item.id"
							:movie="item"
							:canEdit="librariesStore.activeCanEdit"
							@click="goToMovie(item.id)"
							@toggleFavorite="toggleFavorite(item)" />
						<SeriesCard
							v-else
							:key="'series-' + item.id"
							:series="item"
							:canEdit="librariesStore.activeCanEdit"
							@click="goToSeries(item.id)"
							@toggleFavorite="toggleFavorite(item)" />
					</template>
				</div>
				<p v-else class="empty-message">
					{{ t('moviedb', 'No movies watched yet') }}
				</p>
			</div>

			<div class="section">
				<h3>{{ t('moviedb', 'Top Rated') }}</h3>
				<div v-if="topRatedItems.length" class="movie-row">
					<template v-for="item in topRatedItems">
						<MovieCard
							v-if="item._type === 'movie'"
							:key="'movie-' + item.id"
							:movie="item"
							:canEdit="librariesStore.activeCanEdit"
							@click="goToMovie(item.id)"
							@toggleFavorite="toggleFavorite(item)" />
						<SeriesCard
							v-else
							:key="'series-' + item.id"
							:series="item"
							:canEdit="librariesStore.activeCanEdit"
							@click="goToSeries(item.id)"
							@toggleFavorite="toggleFavorite(item)" />
					</template>
				</div>
				<p v-else class="empty-message">
					{{ t('moviedb', 'Rate some movies to see them here') }}
				</p>
			</div>

			<div class="section">
				<div class="section-header">
					<h3>{{ t('moviedb', 'Watch Statistics') }}</h3>
					<NcSelect
						v-model="selectedChartMediaType"
						class="chart-media-filter"
						:options="chartMediaTypeOptions"
						:clearable="false"
						:aria-label-combobox="t('moviedb', 'Show')"
						@update:modelValue="onChartMediaTypeChange" />
				</div>
				<h4>{{ t('moviedb', 'Watches by Year') }}</h4>
				<YearChart :data="statsByYear" />
				<h4>{{ t('moviedb', 'Watches by Platform') }}</h4>
				<PlatformChart :data="statsByPlatform" />
			</div>
		</div>
	</div>
</template>

<script>
import { showUndo } from '@nextcloud/dialogs'
import { translate as t } from '@nextcloud/l10n'
import { NcNoteCard, NcSelect } from '@nextcloud/vue'
import ApiKeyAdminHint from '../components/ApiKeyAdminHint.vue'
import ComingUpCard from '../components/ComingUpCard.vue'
import ContinueWatchingCard from '../components/ContinueWatchingCard.vue'
import MovieCard from '../components/MovieCard.vue'
import PlatformChart from '../components/PlatformChart.vue'
import SeriesCard from '../components/SeriesCard.vue'
import YearChart from '../components/YearChart.vue'
import api from '../services/api.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { useSeriesStore } from '../stores/series.js'
import { useSettingsStore } from '../stores/settings.js'

export default {
	name: 'Dashboard',
	components: {
		NcNoteCard,
		NcSelect,
		MovieCard,
		SeriesCard,
		YearChart,
		PlatformChart,
		ApiKeyAdminHint,
		ComingUpCard,
		ContinueWatchingCard,
	},

	setup() {
		const settingsStore = useSettingsStore()
		const librariesStore = useLibrariesStore()
		const moviesStore = useMoviesStore()
		const seriesStore = useSeriesStore()
		return { settingsStore, librariesStore, moviesStore, seriesStore }
	},

	data() {
		return {
			stats: {
				totalMovies: 0,
				totalSeries: 0,
				totalEpisodesWatched: 0,
				totalRuntimeHours: 0,
				averageRating: 0,
				watchlistCount: 0,
			},

			continueWatching: [],
			comingUp: [],
			recentMovies: [],
			recentSeries: [],
			topRatedMovies: [],
			topRatedSeries: [],
			statsByYear: {},
			statsByPlatform: [],
			loading: true,

			selectedChartMediaType: null,
			chartMediaTypeOptions: [
				{ id: 'all', label: t('moviedb', 'All') },
				{ id: 'movie', label: t('moviedb', 'Movies') },
				{ id: 'series', label: t('moviedb', 'TV Shows') },
			],

			// Used by loadChartData()'s race guard — do not remove without
			// also removing the `seq`/`this.chartRequestSeq` check there.
			chartRequestSeq: 0,
		}
	},

	computed: {
		hasApiKey() {
			return this.settingsStore.hasApiKey
		},

		showContinueWatching() {
			return this.settingsStore.showContinueWatching
		},

		showComingUp() {
			return this.settingsStore.showComingUp
		},

		recentItems() {
			const movies = this.recentMovies.map((m) => ({ ...m, _type: 'movie' }))
			const series = this.recentSeries.map((s) => ({ ...s, _type: 'series' }))
			return [...movies, ...series]
				.sort((a, b) => (b.lastWatchedAt || '').localeCompare(a.lastWatchedAt || ''))
				.slice(0, 10)
		},

		topRatedItems() {
			const movies = this.topRatedMovies.map((m) => ({ ...m, _type: 'movie' }))
			const series = this.topRatedSeries.map((s) => ({ ...s, _type: 'series' }))
			return [...movies, ...series]
				.sort((a, b) => (b.lastRating ?? b.rating ?? 0) - (a.lastRating ?? a.rating ?? 0))
				.slice(0, 10)
		},
	},

	async created() {
		// The tile hearts share the ordered saver of the lists (#136): every value it shows
		// (click, confirmation, rollback) is put on this page's own copies of the items.
		this.stopFavoriteSync = [
			this.moviesStore.onFavoriteApplied((id, value, libraryId) => {
				this.applyFavorite(['recentMovies', 'topRatedMovies'], id, value, libraryId)
			}),
			this.seriesStore.onFavoriteApplied((id, value, libraryId) => {
				this.applyFavorite(['recentSeries', 'topRatedSeries'], id, value, libraryId)
			}),
		]
		this.selectedChartMediaType = this.chartMediaTypeOptions[0]
		// Wait for libraries so the active library id is known before fetching.
		await this.librariesStore.whenReady()
		await this.loadDashboardData()
	},

	beforeUnmount() {
		this.stopFavoriteSync?.forEach((stop) => stop())
	},

	methods: {
		/**
		 * Flips the favourite heart of a Recently Watched / Top Rated tile.
		 *
		 * @param {object} item - The tile's movie or show (with `_type`)
		 */
		toggleFavorite(item) {
			const store = item._type === 'movie' ? this.moviesStore : this.seriesStore
			const current = Boolean(item.isFavorite)
			store.setFavorite(item.id, !current, current)
		},

		/**
		 * Shows a favourite value on every row that holds the item (a movie can be both
		 * recently watched and top rated), if the rows belong to the library it was set in.
		 *
		 * @param {string[]} rows - Data keys of the rows of this type
		 * @param {number} id - Item ID
		 * @param {boolean} value - The value to show
		 * @param {number|null} libraryId - Library the value was set in
		 */
		applyFavorite(rows, id, value, libraryId) {
			if (this.librariesStore.activeLibraryId !== libraryId) { return }
			for (const row of rows) {
				if (this[row].some((x) => x.id === id && Boolean(x.isFavorite) !== value)) {
					this[row] = this[row].map((x) => (x.id === id ? { ...x, isFavorite: value } : x))
				}
			}
		},

		async loadDashboardData() {
			this.loading = true
			try {
				const libraryId = this.librariesStore.activeLibraryId
				const lid = libraryId !== null ? libraryId : undefined
				// An answer may predate a heart click saved meanwhile (#136).
				const moviesSince = this.moviesStore.favoriteVersion()
				const seriesSince = this.seriesStore.favoriteVersion()
				const [statsRes, recentRes, topRatedRes] = await Promise.all([
					api.getStats(lid),
					api.getRecentMovies(5, lid),
					api.getTopRatedMovies(5, lid),
					this.loadContinueWatching(),
					this.loadComingUp(),
				])
				this.stats = statsRes.data
				const movies = (items) => this.moviesStore.reconcileFavorites(items || [], moviesSince, libraryId)
				const series = (items) => this.seriesStore.reconcileFavorites(items || [], seriesSince, libraryId)
				this.recentMovies = movies(recentRes.data.movies)
				this.recentSeries = series(recentRes.data.series)
				this.topRatedMovies = movies(topRatedRes.data.movies)
				this.topRatedSeries = series(topRatedRes.data.series)
				await this.loadChartData()
			} catch (error) {
				console.error('Failed to load dashboard data:', error)
			} finally {
				this.loading = false
			}
		},

		/**
		 * Loads the "continue watching" row; skipped when the user switched it off.
		 * A failure only hides the row, the rest of the dashboard still loads.
		 */
		async loadContinueWatching() {
			if (!this.showContinueWatching) {
				this.continueWatching = []
				return
			}
			try {
				const libraryId = this.librariesStore.activeLibraryId
				const response = await api.getContinueWatching(10, libraryId !== null ? libraryId : undefined)
				this.continueWatching = response.data.series || []
			} catch (error) {
				console.error('Failed to load continue watching:', error)
				this.continueWatching = []
			}
		},

		/**
		 * Loads the "coming up" row; skipped when the user switched it off.
		 * A failure only hides the row, like "continue watching".
		 */
		async loadComingUp() {
			if (!this.showComingUp) {
				this.comingUp = []
				return
			}
			try {
				const libraryId = this.librariesStore.activeLibraryId
				const response = await api.getComingUp(10, libraryId !== null ? libraryId : undefined)
				this.comingUp = response.data.series || []
			} catch (error) {
				console.error('Failed to load coming up:', error)
				this.comingUp = []
			}
		},

		/**
		 * A card marked an episode watched: reload, and keep the focus in the row.
		 *
		 * @param {object} series - The show the episode belongs to
		 */
		async refreshAfterChange(series) {
			const index = this.continueIndex(series)
			await this.loadDashboardData()
			await this.restoreFocus(series, index)
		},

		/**
		 * @param {object} series - A show of the row
		 * @return {number} Its position in the row, -1 if absent
		 */
		continueIndex(series) {
			return series ? this.continueWatching.findIndex((s) => s.id === series.id) : -1
		},

		/**
		 * After a reload the card that held the focus may be gone (show stopped or
		 * finished). Keep the keyboard user in place: the same card's "Watched"
		 * button if it is still there, else the card now at that position, else
		 * the next section heading.
		 *
		 * @param {object|undefined} series - The show the action was for
		 * @param {number} index - Its position in the row before the reload
		 */
		async restoreFocus(series, index) {
			if (!series || index < 0) { return }
			await this.$nextTick()
			const root = this.$el
			const same = root.querySelector(`.continue-card[data-series-id="${series.id}"] .watched-button`)
			if (same) {
				same.focus()
				return
			}
			const links = root.querySelectorAll('.continue-card .title-link')
			const target = links[Math.min(index, links.length - 1)] ?? this.$refs.recentHeading
			target?.focus()
		},

		/**
		 * A card stopped a show: reload (the card disappears) and offer an undo.
		 *
		 * @param {object} series - The show that was stopped
		 */
		async onStopped(series) {
			const index = this.continueIndex(series)
			await this.loadDashboardData()
			await this.restoreFocus(series, index)
			showUndo(t('moviedb', 'You stopped watching {title}.', { title: series.title }), async () => {
				if (await this.seriesStore.setStopped(series.id, false, { toast: false })) {
					await this.loadDashboardData()
				}
			})
		},

		async loadChartData() {
			// Guard against out-of-order responses: if the user switches the
			// media-type filter again before this request resolves, a stale
			// response must not overwrite the data for the newer selection.
			const seq = ++this.chartRequestSeq
			try {
				const libraryId = this.librariesStore.activeLibraryId
				const lid = libraryId !== null ? libraryId : undefined
				const mediaType = this.selectedChartMediaType?.id !== 'all' ? this.selectedChartMediaType?.id : undefined
				const [byYearRes, byPlatformRes] = await Promise.all([
					api.getStatsByYear(lid, mediaType),
					api.getStatsByPlatform(lid, mediaType),
				])
				if (seq !== this.chartRequestSeq) { return }
				this.statsByYear = byYearRes.data.years || {}
				this.statsByPlatform = byPlatformRes.data.platforms || []
			} catch (error) {
				console.error('Failed to load chart data:', error)
			}
		},

		onChartMediaTypeChange() {
			this.loadChartData()
		},

		goToMovie(id) {
			this.$router.push({ name: 'movie-detail', params: { id } })
		},

		goToSeries(id) {
			this.$router.push({ name: 'series-detail', params: { id } })
		},
	},
}
</script>

<style lang="scss" scoped>
@use '../assets/design-tokens' as tokens;

.dashboard {
    padding: 20px;
    max-width: 1200px;
    margin: 0 auto;
}

.dashboard-header {
    margin-bottom: 20px;

    h2 {
        margin: 0;
        font-size: 24px;
    }
}

.api-key-warning {
    margin-bottom: 20px;
}

.stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 16px;
    margin-bottom: 32px;
}

.stat-card {
    position: relative;
    background: var(--color-background-dark);
    border-radius: tokens.$radius-md;
    border-top: 3px solid var(--color-primary-element);
    box-shadow: tokens.$shadow-sm;
    padding: 20px;
    text-align: center;
    transition: transform tokens.$transition-base, box-shadow tokens.$transition-base;

    &.accent-success { border-top-color: var(--color-success); }
    &.accent-warning { border-top-color: var(--color-warning); }
    &.accent-maxcontrast { border-top-color: var(--color-text-maxcontrast); }
    &.accent-favorite { border-top-color: #e74c3c; }
    &.accent-primary-light { border-top-color: var(--color-primary-element-light-text); }

    &.clickable {
        cursor: pointer;

        &:hover,
        &:focus-visible {
            transform: translateY(-4px);
            box-shadow: tokens.$shadow-md;
        }

        &:focus-visible {
            outline: 2px solid var(--color-primary-element);
            outline-offset: 2px;
        }
    }

    .stat-value {
        font-size: 32px;
        font-weight: bold;
        color: var(--color-primary-element);
    }

    .stat-label {
        font-size: 14px;
        color: var(--color-text-lighter);
        margin-top: 4px;
    }
}

.dashboard-sections {
    display: flex;
    flex-direction: column;
    gap: 32px;
}

.section {
    h3 {
        margin: 0 0 16px;
        font-size: 19px;
        font-weight: 700;
        letter-spacing: -0.01em;
    }

    h4 {
        margin: 24px 0 12px;
        font-size: 15px;
        font-weight: 600;
        color: var(--color-text-lighter);

        &:first-of-type {
            margin-top: 0;
        }
    }
}

.section-header {
    display: flex;
    flex-wrap: wrap;
    justify-content: space-between;
    align-items: center;
    gap: 8px 16px;

    h3 {
        margin: 0 0 16px;
    }
}

.chart-media-filter {
    width: 160px;
    max-width: 100%;
    margin-bottom: 16px;
}

.section h3:focus-visible {
    outline: 2px solid var(--color-main-text);
    outline-offset: 2px;
}

.movie-row {
    display: flex;
    gap: 16px;
    overflow-x: auto;
    padding-bottom: 8px;

    > * {
        flex: 0 0 140px;
        width: 140px;
    }

    // Room for the next episode and the quick actions.
    &.continue-row > *,
    &.coming-row > * {
        flex-basis: 170px;
        width: 170px;
    }
}

// The rows are lists for screen readers; drop the bullets and let each card fill its item.
ul.movie-row {
    list-style: none;
    margin: 0;
    padding: 0 0 8px;

    > li {
        display: flex;

        > * {
            flex: 1;
            min-width: 0;
        }
    }
}

.empty-message {
    color: var(--color-text-lighter);
    font-style: italic;
}

@media (max-width: 600px) {
    .dashboard {
        padding: 12px;
    }

    .movie-row > * {
        flex-basis: 110px;
        width: 110px;
    }

    .movie-row.continue-row > *,
    .movie-row.coming-row > * {
        flex-basis: 150px;
        width: 150px;
    }

    .section-header {
        h3 {
            margin: 0 0 8px;
        }
    }

    .chart-media-filter {
        width: 100%;
    }
}
</style>
