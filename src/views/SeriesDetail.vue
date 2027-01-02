<template>
	<div class="series-detail">
		<div v-if="loading && !series" class="loading">
			<NcLoadingIcon :size="44" />
		</div>

		<template v-else-if="series">
			<div class="series-backdrop" :style="backdropStyle" />

			<div class="series-content">
				<div class="back-link">
					<NcButton @click="$router.push({ name: 'series' })">
						<template #icon>
							<ArrowLeft :size="20" />
						</template>
						{{ t('moviedb', 'Back to TV Shows') }}
					</NcButton>
				</div>

				<div class="series-poster">
					<img v-if="series.posterPath" :src="posterUrl" :alt="series.title">
					<div v-else class="no-poster">
						{{ t('moviedb', 'No poster') }}
					</div>
				</div>

				<div class="series-info">
					<div class="series-header">
						<div class="series-titles">
							<h2>{{ series.title }}</h2>
							<p v-if="series.originalTitle && series.originalTitle !== series.title" class="original-title">
								{{ series.originalTitle }}
							</p>
						</div>
						<div class="series-actions">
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
							<!-- aria-disabled instead of disabled: a disabled button drops keyboard focus mid-update. -->
							<NcButton
								v-if="activeCanEdit && series.tmdbId"
								class="refresh-button"
								:aria-busy="refreshing ? 'true' : 'false'"
								:aria-disabled="refreshing ? 'true' : null"
								@click="refreshFromTmdb">
								<template #icon>
									<NcLoadingIcon v-if="refreshing" :size="20" />
									<Refresh v-else :size="20" />
								</template>
								{{ t('moviedb', 'Update from TMDB') }}
							</NcButton>
							<NcButton v-if="activeCanEdit" @click="editSeries">
								<template #icon>
									<Pencil :size="20" />
								</template>
								{{ t('moviedb', 'Edit') }}
							</NcButton>
							<NcButton
								v-if="activeCanEdit"
								variant="error"
								@click="showDeleteDialog = true">
								<template #icon>
									<Delete :size="20" />
								</template>
								{{ t('moviedb', 'Delete') }}
							</NcButton>
						</div>
					</div>

					<dl class="series-meta">
						<div v-if="series.firstAirYear" class="meta-item">
							<dt class="hidden-visually">
								{{ t('moviedb', 'First aired') }}
							</dt>
							<dd>{{ series.firstAirYear }}</dd>
						</div>
						<div v-if="series.status" class="meta-item">
							<dt class="hidden-visually">
								{{ t('moviedb', 'Status') }}
							</dt>
							<dd>{{ statusText }}</dd>
						</div>
						<div v-if="series.seriesType" class="meta-item">
							<dt>{{ t('moviedb', 'Type') }}</dt>
							<dd>{{ typeText }}</dd>
						</div>
						<div v-if="networks.length" class="meta-item">
							<dt>{{ t('moviedb', 'Network') }}</dt>
							<dd class="networks">
								<template v-for="(network, index) in networks" :key="`${index}-${network.name}`">
									<!-- TMDB logos are often dark on transparent: a light chip keeps them readable in dark mode. -->
									<span v-if="network.logoPath" class="network-logo">
										<img :src="networkLogoUrl(network)" :alt="network.name" height="20">
									</span>
									<span v-else>{{ network.name }}</span>
								</template>
							</dd>
						</div>
						<div v-if="series.director" class="meta-item">
							<dt>{{ t('moviedb', 'Creator') }}</dt>
							<dd>{{ series.director }}</dd>
						</div>
						<div v-if="scoreText" class="meta-item">
							<dt>{{ t('moviedb', 'TMDB user score') }}</dt>
							<dd>{{ scoreText }}</dd>
						</div>
					</dl>

					<!-- Series-level watch metadata (the show owns rating/platform/
						 language/date, just like a movie). -->
					<div v-if="hasWatchMeta" class="series-watch-summary">
						<span v-if="series.rating" class="watch-meta-rating">
							★ {{ series.rating }}/10
						</span>
						<span v-if="series.platformName">
							{{ t('moviedb', 'Watched on') }}: {{ series.platformName }}
						</span>
						<span v-if="series.languageWatched">
							{{ t('moviedb', 'Language') }}: <span aria-hidden="true">{{ getLanguageFlag(series.languageWatched) }}</span> {{ languageLabel(series.languageWatched) }}
						</span>
						<span v-if="series.watchedAt">
							{{ t('moviedb', 'Date watched') }}: {{ formatDate(series.watchedAt) }}
						</span>
					</div>

					<!-- Overall progress -->
					<div class="progress-block">
						<!-- Nothing to track yet: no progress, nothing to mark or stop. -->
						<p v-if="!hasAiredEpisodes" class="no-episodes">
							{{ hasEpisodes ? t('moviedb', 'No episodes have aired yet.') : t('moviedb', 'No episodes are known for this show yet.') }}
						</p>
						<div v-if="hasAiredEpisodes" class="progress-label">
							<span>{{ t('moviedb', 'Progress') }}</span>
							<span class="progress-value">
								{{ series.watchedEpisodeCount }} / {{ series.airedEpisodeCount }}
								({{ series.progress }}%)
							</span>
						</div>
						<NcProgressBar v-if="hasAiredEpisodes" :value="series.progress" size="medium" />
						<div v-if="activeCanEdit && (hasAiredEpisodes || stopped)" class="progress-actions">
							<NcButton
								v-if="hasAiredEpisodes"
								:disabled="series.caughtUp || marking"
								@click="openDateDialog({ kind: 'series' })">
								<template #icon>
									<CheckAll :size="20" />
								</template>
								{{ series.caughtUp ? t('moviedb', 'Caught up') : t('moviedb', 'Mark series watched') }}
							</NcButton>
							<NcButton
								v-if="series.watchedEpisodeCount > 0"
								:disabled="marking"
								@click="markSeriesWatched(false)">
								{{ t('moviedb', 'Mark series unwatched') }}
							</NcButton>
							<NcButton
								:disabled="marking"
								@click="setStopped(!stopped)">
								<template #icon>
									<PlayCircleOutline v-if="stopped" :size="20" />
									<EyeOff v-else :size="20" />
								</template>
								{{ stopped ? t('moviedb', 'Resume watching') : t('moviedb', 'Stop watching') }}
							</NcButton>
						</div>
						<p v-if="stopped" class="stopped-note">
							<EyeOff :size="16" />
							{{ t('moviedb', 'You stopped watching this show. It no longer appears in "Continue watching".') }}
						</p>
					</div>

					<!-- Next episode -->
					<div v-if="series.nextEpisode" class="next-episode">
						<h3>{{ t('moviedb', 'Up next') }}</h3>
						<div class="next-episode-card">
							<div class="next-episode-info">
								<strong>{{ episodeCode(series.nextEpisode) }}</strong>
								<span>{{ series.nextEpisode.name }}</span>
								<span v-if="series.nextEpisode.airDate" class="next-episode-date">{{ formatDate(series.nextEpisode.airDate) }}</span>
							</div>
							<NcButton
								v-if="activeCanEdit"
								variant="primary"
								:disabled="marking"
								@click="toggleEpisode(series.nextEpisode, true)">
								<template #icon>
									<Check :size="20" />
								</template>
								{{ t('moviedb', 'Mark watched') }}
							</NcButton>
						</div>
					</div>

					<p v-if="series.overview" class="series-overview">
						{{ series.overview }}
					</p>

					<WhereToWatch :watch="extras?.watch || null" />

					<CastList :cast="series.castData || []" class="series-cast" />

					<!-- Seasons -->
					<div class="seasons">
						<div
							v-for="season in series.seasons"
							:key="season.seasonNumber"
							class="season">
							<div class="season-header">
								<h3>
									<button
										type="button"
										class="season-toggle"
										:aria-expanded="expandedSeasons.includes(season.seasonNumber) ? 'true' : 'false'"
										:aria-controls="'season-episodes-' + season.seasonNumber"
										@click="toggleSeason(season.seasonNumber)">
										<ChevronDown v-if="expandedSeasons.includes(season.seasonNumber)" :size="20" aria-hidden="true" />
										<ChevronRight v-else :size="20" aria-hidden="true" />
										<!-- One line on purpose: the space between the spans is part of the button's accessible name. -->
										<span class="season-name">{{ seasonLabel(season.seasonNumber) }}</span> <span v-if="season.seasonNumber !== 0" class="season-progress">{{ season.watchedCount }} / {{ season.airedCount }} ({{ season.progress }}%)</span>
									</button>
								</h3>
								<NcButton
									v-if="season.seasonNumber !== 0 && activeCanEdit"
									:disabled="marking || season.watchedCount >= season.airedCount"
									@click="openDateDialog({ kind: 'season', seasonNumber: season.seasonNumber })">
									{{ t('moviedb', 'Mark season watched') }}
								</NcButton>
							</div>

							<ul
								v-show="expandedSeasons.includes(season.seasonNumber)"
								:id="'season-episodes-' + season.seasonNumber"
								class="episode-list">
								<li
									v-for="ep in season.episodes"
									:key="ep.id"
									class="episode-row"
									:class="{ watched: ep.watched, unaired: !ep.aired }">
									<span class="episode-check">
										<NcCheckboxRadioSwitch
											:modelValue="ep.watched"
											:disabled="!ep.aired || marking || !activeCanEdit"
											:aria-label="t('moviedb', '{episode} watched', { episode: episodeCode(ep) + ' ' + (ep.name || t('moviedb', 'Episode {n}', { n: ep.episodeNumber })) })"
											@update:modelValue="toggleEpisode(ep, $event)" />
									</span>
									<span class="episode-code">{{ ep.episodeNumber }}</span>
									<span class="episode-name">{{ ep.name || t('moviedb', 'Episode {n}', { n: ep.episodeNumber }) }}</span>
									<span v-if="ep.airDate" class="episode-air">{{ formatDate(ep.airDate) }}</span>
									<span v-if="ep.watched && ep.watchedAt" class="episode-watched-at">
										{{ t('moviedb', 'Watched {date}', { date: formatDate(ep.watchedAt) }) }}
									</span>
									<span v-if="ep.runtime" class="episode-runtime">{{ formatRuntime(ep.runtime) }}</span>
									<span v-if="!ep.aired" class="episode-badge unaired-badge">{{ t('moviedb', 'Unaired') }}</span>
									<NcButton
										v-if="ep.watched && activeCanEdit"
										class="episode-date-edit"
										variant="tertiary"
										size="small"
										:disabled="marking"
										:aria-label="t('moviedb', 'Change watched date of {episode}', { episode: episodeCode(ep) + ' ' + (ep.name || t('moviedb', 'Episode {n}', { n: ep.episodeNumber })) })"
										@click="openDateDialog({ kind: 'episode', episode: ep })">
										<template #icon>
											<Pencil :size="16" />
										</template>
									</NcButton>
								</li>
							</ul>
						</div>
					</div>

					<p v-if="series.tmdbId && refreshedOn" class="refreshed-note">
						{{ t('moviedb', 'Last synced with TMDB: {date}', { date: refreshedOn }) }}
					</p>
				</div>
			</div>
		</template>

		<NcEmptyContent v-else :name="t('moviedb', 'TV show not found')">
			<template #icon>
				<Television :size="64" />
			</template>
		</NcEmptyContent>

		<!-- Watched date: for a season or the series (new episodes only) or to change one episode's day -->
		<NcDialog
			:open="dateDialog !== null"
			:name="dateDialogTitle"
			@update:open="closeDateDialog">
			<div class="watched-date-form">
				<label for="moviedb-watched-date-dialog">{{ t('moviedb', 'Date Watched') }}</label>
				<DateField id="moviedb-watched-date-dialog" v-model="dateValue" :clearable="false" />
				<p v-if="dateDialog && dateDialog.kind !== 'episode'" class="watched-date-hint">
					{{ t('moviedb', 'Episodes you already marked as watched keep their date.') }}
				</p>
			</div>
			<template #actions>
				<NcButton @click="closeDateDialog">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="primary" :disabled="!dateValue || marking" @click="confirmDateDialog">
					{{ dateDialog && dateDialog.kind === 'episode' ? t('moviedb', 'Save') : t('moviedb', 'Mark as watched') }}
				</NcButton>
			</template>
		</NcDialog>

		<!-- Delete Confirmation Dialog -->
		<NcDialog
			:open="showDeleteDialog"
			:name="t('moviedb', 'Delete TV Show')"
			@update:open="showDeleteDialog = $event">
			<p>{{ t('moviedb', 'Are you sure you want to delete this TV show? All episodes and watch history will be removed.') }}</p>
			<template #actions>
				<NcButton @click="showDeleteDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="error" @click="deleteSeries">
					{{ t('moviedb', 'Delete') }}
				</NcButton>
			</template>
		</NcDialog>
	</div>
</template>

<script>
import { NcButton, NcCheckboxRadioSwitch, NcDialog, NcEmptyContent, NcLoadingIcon, NcProgressBar } from '@nextcloud/vue'
import ArrowLeft from 'vue-material-design-icons/ArrowLeft.vue'
import Check from 'vue-material-design-icons/Check.vue'
import CheckAll from 'vue-material-design-icons/CheckAll.vue'
import ChevronDown from 'vue-material-design-icons/ChevronDown.vue'
import ChevronRight from 'vue-material-design-icons/ChevronRight.vue'
import Delete from 'vue-material-design-icons/Delete.vue'
import EyeOff from 'vue-material-design-icons/EyeOff.vue'
import Pencil from 'vue-material-design-icons/Pencil.vue'
import Play from 'vue-material-design-icons/Play.vue'
import PlayCircleOutline from 'vue-material-design-icons/PlayCircleOutline.vue'
import Refresh from 'vue-material-design-icons/Refresh.vue'
import Television from 'vue-material-design-icons/Television.vue'
import CastList from '../components/CastList.vue'
import DateField from '../components/DateField.vue'
import WhereToWatch from '../components/WhereToWatch.vue'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { useTmdbExtras } from '../composables/useTmdbExtras.js'
import { getLanguageFlag, LANGUAGE_OPTIONS } from '../constants.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useSeriesStore } from '../stores/series.js'
import { useSettingsStore } from '../stores/settings.js'
import { episodeCode, formatDate, formatRuntime, todayLocal } from '../utils/formatters.js'
import { statusLabel, typeLabel } from '../utils/tmdbLabels.js'

export default {
	name: 'SeriesDetail',
	components: {
		NcButton,
		NcLoadingIcon,
		NcEmptyContent,
		NcDialog,
		NcProgressBar,
		NcCheckboxRadioSwitch,
		CastList,
		DateField,
		WhereToWatch,
		Play,
		Pencil,
		Delete,
		ArrowLeft,
		Television,
		Check,
		CheckAll,
		ChevronDown,
		ChevronRight,
		EyeOff,
		PlayCircleOutline,
		Refresh,
	},

	props: {
		id: {
			type: [String, Number],
			required: true,
		},
	},

	setup(props) {
		const seriesStore = useSeriesStore()
		const librariesStore = useLibrariesStore()
		const settingsStore = useSettingsStore()
		// Trailer and streaming offers of the show of this route (never of the previous one).
		const { extras } = useTmdbExtras(
			() => {
				const current = seriesStore.currentSeries
				return current && String(current.id) === String(props.id) && current.tmdbId
					? { type: 'tv', tmdbId: current.tmdbId }
					: null
			},
			() => settingsStore.defaultLanguage || 'en-US',
		)
		return { seriesStore, librariesStore, settingsStore, extras }
	},

	data() {
		return {
			gone: false,
			showDeleteDialog: false,
			marking: false,
			refreshing: false,
			expandedSeasons: [],
			// What the watched-date dialog is for: { kind: 'season' | 'series' | 'episode', ... } or null when closed.
			dateDialog: null,
			dateValue: '',
		}
	},

	computed: {
		dateDialogTitle() {
			switch (this.dateDialog?.kind) {
				case 'season': return this.t('moviedb', 'Mark season watched')
				case 'series': return this.t('moviedb', 'Mark series watched')
				default: return this.t('moviedb', 'Change watched date')
			}
		},

		series() {
			// Only the show of this route: while another id is loading, the previous show must not
			// be shown (and its Delete / Mark buttons must not act on the new id).
			const current = this.seriesStore.currentSeries
			return current && String(current.id) === String(this.id) ? current : null
		},

		statusText() {
			return statusLabel(this.series?.status)
		},

		typeText() {
			return typeLabel(this.series?.seriesType)
		},

		networks() {
			return (this.series?.networks || []).filter((n) => n && n.name)
		},

		trailer() {
			return this.extras?.trailer || null
		},

		scoreText() {
			const s = this.series
			if (!s || !s.tmdbVoteCount || s.tmdbRating === null || s.tmdbRating === undefined) {
				return ''
			}
			return this.t('moviedb', '{score} % ({count} votes)', { score: s.tmdbRating, count: s.tmdbVoteCount })
		},

		loading() {
			return this.seriesStore.loading
		},

		posterUrl() {
			return getPosterUrl(this.series?.posterPath, 'w500')
		},

		backdropStyle() {
			if (!this.series?.backdropPath) { return {} }
			const url = getPosterUrl(this.series.backdropPath, 'w1280')
			return {
				backgroundImage: `linear-gradient(to bottom, rgba(0,0,0,0.7), var(--color-main-background)), url(${url})`,
			}
		},

		hasWatchMeta() {
			return !!(this.series
				&& (this.series.rating || this.series.platformName
					|| this.series.languageWatched || this.series.watchedAt))
		},

		/** When the show was last synced with TMDB: the last refresh, else when it was added. */
		refreshedOn() {
			return formatDate((this.series?.tmdbRefreshedAt || this.series?.createdAt || '').slice(0, 10))
		},

		activeCanEdit() {
			return this.librariesStore.activeCanEdit
		},

		stopped() {
			return this.series?.watchStatus === 'stopped'
		},

		hasAiredEpisodes() {
			return (this.series?.airedEpisodeCount ?? 0) > 0
		},

		hasEpisodes() {
			return (this.series?.seasons ?? []).some((s) => s.episodes?.length)
		},
	},

	watch: {
		// Vue Router reuses this component when only the id changes (e.g. from one
		// notification to the next), so load the new show instead of keeping the old one.
		id() {
			// An open dialog belongs to the previous show: confirming must not delete the new one.
			this.showDeleteDialog = false
			this.closeDateDialog()
			this.loadSeries()
		},
	},

	created() {
		this.loadSeries()
	},

	beforeUnmount() {
		this.gone = true
	},

	methods: {
		networkLogoUrl(network) {
			return getPosterUrl(network.logoPath, 'w92')
		},

		async loadSeries() {
			const id = this.id
			// Wait for libraries so the active library id is known before fetching.
			await this.librariesStore.whenReady()
			if (this.gone || id !== this.id) { return }
			await this.seriesStore.fetchOne(id)
			if (this.gone || id !== this.id) { return }
			// Expand the first non-special season by default.
			const first = this.series?.seasons?.find((s) => s.seasonNumber !== 0)
				?? this.series?.seasons?.[0]
			this.expandedSeasons = first ? [first.seasonNumber] : []
		},

		getLanguageFlag,
		formatDate,
		formatRuntime,
		languageLabel(code) {
			return LANGUAGE_OPTIONS.find((l) => l.id === code)?.label || code
		},

		episodeCode,

		seasonLabel(seasonNumber) {
			if (seasonNumber === 0) {
				return t('moviedb', 'Specials')
			}
			return t('moviedb', 'Season {n}', { n: seasonNumber })
		},

		async refreshFromTmdb() {
			if (this.refreshing) { return }
			this.refreshing = true
			try {
				await this.seriesStore.refresh(this.series.id, this.settingsStore.defaultLanguage || 'en-US')
			} finally {
				this.refreshing = false
			}
		},

		toggleSeason(seasonNumber) {
			const idx = this.expandedSeasons.indexOf(seasonNumber)
			if (idx === -1) {
				this.expandedSeasons.push(seasonNumber)
			} else {
				this.expandedSeasons.splice(idx, 1)
			}
		},

		editSeries() {
			this.$router.push({ name: 'edit-series', params: { id: this.id } })
		},

		async deleteSeries() {
			const success = await this.seriesStore.delete(this.id)
			this.showDeleteDialog = false
			if (success) {
				this.$router.push({ name: 'series' })
			}
		},

		async toggleEpisode(ep, watched) {
			if (this.marking) { return }
			this.marking = true
			await this.seriesStore.markEpisodeWatched(this.id, ep.id, watched)
			this.marking = false
		},

		openDateDialog(target) {
			this.dateValue = target.kind === 'episode' && target.episode.watchedAt ? target.episode.watchedAt : todayLocal()
			// The show the dialog was opened for: it must not act on another one later.
			this.dateDialog = { ...target, seriesId: this.id }
		},

		closeDateDialog() {
			this.dateDialog = null
		},

		async confirmDateDialog() {
			const target = this.dateDialog
			if (!target || !this.dateValue || this.marking) { return }
			this.marking = true
			let result
			try {
				if (target.kind === 'season') {
					result = await this.seriesStore.markSeasonWatched(target.seriesId, target.seasonNumber, true, this.dateValue)
				} else if (target.kind === 'series') {
					result = await this.seriesStore.markSeriesWatched(target.seriesId, true, this.dateValue)
				} else {
					result = await this.seriesStore.setEpisodeWatchedDate(target.seriesId, target.episode.id, this.dateValue)
				}
			} finally {
				this.marking = false
			}
			// A failed save (e.g. the day was changed by someone else) keeps the dialog and the input.
			if (result !== null) {
				this.dateDialog = null
			}
		},

		async markSeriesWatched(watched) {
			if (this.marking) { return }
			this.marking = true
			await this.seriesStore.markSeriesWatched(this.id, watched)
			this.marking = false
		},

		async setStopped(stopped) {
			if (this.marking) { return }
			this.marking = true
			await this.seriesStore.setStopped(this.series.id, stopped)
			this.marking = false
		},
	},
}
</script>

<style lang="scss" scoped>
.series-detail {
    min-height: 100%;
}

.loading {
    display: flex;
    justify-content: center;
    padding: 40px;
}

.series-backdrop {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 300px;
    background-size: cover;
    background-position: center;
    z-index: 0;
}

.series-content {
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

.series-poster {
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

.series-info {
    flex: 1;
    min-width: 0;

    // In the stacked layout the column is centred, so the width would follow the widest
    // unbreakable content and run off a 320px screen (WCAG reflow).
    @media (max-width: 768px) {
        width: 100%;
    }
}

.series-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    // With three buttons the actions drop below the title on a narrow window
    // instead of squeezing the title or running off the right edge.
    flex-wrap: wrap;
    gap: 12px 16px;
    margin-bottom: 12px;

    .series-titles {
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

    .series-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
    }

    @media (max-width: 600px) {
        flex-direction: column;

        .series-titles h2 {
            font-size: 22px;
        }
    }
}

.series-meta {
    display: flex;
    gap: 4px 16px;
    color: var(--color-text-maxcontrast);
    margin: 0 0 16px;
    flex-wrap: wrap;

    .meta-item {
        display: flex;
        gap: 4px;
    }

    // Nextcloud core gives <dt> a fixed, right-aligned column; here the labels sit inline
    dt:not(.hidden-visually) {
        width: auto;
        min-width: 0;
        text-align: start;
    }

    dt::after {
        content: ':';
    }

    dd {
        margin: 0;
    }

    .networks {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 4px 8px;
    }
}

// TMDB network logos are often dark on transparent, so they sit on a light chip in both themes
.network-logo {
    display: inline-flex;
    padding: 3px 8px;
    background: #fff;
    border-radius: var(--border-radius-small, 6px);

    img {
        display: block;
        height: 20px;
        width: auto;
        max-width: 96px;
        object-fit: contain;
    }
}

.series-cast {
    margin-bottom: 24px;
}

.series-watch-summary {
    display: flex;
    gap: 16px;
    color: var(--color-text-maxcontrast);
    font-size: 14px;
    margin-bottom: 16px;
    flex-wrap: wrap;

    .watch-meta-rating {
        color: var(--color-warning, #e9a800);
        font-weight: 500;
    }
}

.no-episodes {
    margin: 0;
    color: var(--color-text-maxcontrast);
}

.stopped-note {
    display: flex;
    align-items: center;
    gap: 6px;
    margin: 8px 0 0;
    color: var(--color-text-maxcontrast);
}

.progress-block {
    background: var(--color-background-dark);
    border-radius: 8px;
    padding: 16px;
    margin-bottom: 16px;

    .progress-label {
        display: flex;
        justify-content: space-between;
        margin-bottom: 8px;
        font-weight: 500;

        .progress-value {
            color: var(--color-text-maxcontrast);
        }
    }

    .progress-actions {
        margin-top: 12px;
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
    }
}

.next-episode {
    margin-bottom: 16px;

    h3 {
        margin: 0 0 8px;
        font-size: 1.1em;
    }

    .next-episode-card {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        background: var(--color-primary-element-light);
        border-radius: 8px;
        padding: 12px 16px;
    }

    .next-episode-info {
        display: flex;
        flex-direction: column;
        gap: 2px;

        strong {
            font-size: 14px;
        }

        .next-episode-date {
            font-size: 12px;
            color: var(--color-text-maxcontrast);
        }
    }
}

.series-overview {
    line-height: 1.6;
    margin-bottom: 16px;
}

.seasons {
    margin-top: 8px;
}

.season {
    border: 1px solid var(--color-border);
    border-radius: 8px;
    margin-bottom: 12px;
    overflow: hidden;
}

.season-header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 8px;
    padding: 0 16px 4px 0;
    background: var(--color-background-dark);

    // Room for the title and its progress; "Mark season watched" drops to its own line on a narrow window.
    h3 {
        margin: 0;
        font-size: 15px;
        flex: 1 1 200px;
        min-width: 0;
    }

    > :not(h3) {
        margin-inline-start: 16px;
    }
}

// The whole title row is one button: reachable by keyboard, announces expanded/collapsed.
.season-toggle {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 12px 0 12px 16px;
    border: 0;
    background: none;
    color: inherit;
    font: inherit;
    text-align: start;
    cursor: pointer;
    min-height: 44px;

    &:focus-visible {
        outline: 2px solid var(--color-main-text);
        outline-offset: -2px;
        border-radius: 8px;
    }

    .season-name {
        flex: 1;
        font-weight: bold;
    }

    .season-progress {
        font-size: 13px;
        font-weight: normal;
        color: var(--color-text-maxcontrast);
    }
}

.refreshed-note {
    margin: 24px 0 0;
    font-size: 13px;
    color: var(--color-text-maxcontrast);
}

.episode-list {
    list-style: none;
    margin: 0;
    padding: 0;
}

.episode-row {
    display: flex;
    align-items: center;
    flex-wrap: wrap; /* narrow screens: air date, watched date and edit button wrap instead of being clipped */
    gap: 4px 12px;
    padding: 8px 16px;
    border-top: 1px solid var(--color-border);
    font-size: 14px;

    &.watched {
        background: var(--color-success, rgba(70, 186, 97, 0.08));
    }

    &.unaired {
        opacity: 0.6;
    }

    .episode-check {
        flex-shrink: 0;
    }

    .episode-code {
        width: 24px;
        text-align: right;
        color: var(--color-text-maxcontrast);
        flex-shrink: 0;
    }

    .episode-name {
        flex: 1 1 120px;
        min-width: 0;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .episode-air,
    .episode-watched-at,
    .episode-runtime {
        font-size: 12px;
        color: var(--color-text-maxcontrast);
        flex-shrink: 0;
    }

    .episode-date-edit {
        flex-shrink: 0;
    }

    .episode-badge {
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 8px;
        flex-shrink: 0;
    }

    .unaired-badge {
        background: var(--color-background-darker);
        color: var(--color-text-lighter);
    }
}
.watched-date-form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-bottom: 8px;

    .watched-date-hint {
        margin: 4px 0 0;
        font-size: 13px;
        color: var(--color-text-maxcontrast);
    }
}
</style>
