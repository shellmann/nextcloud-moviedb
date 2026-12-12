<template>
	<div class="import-list">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Import a list of titles') }}</h2>
		</div>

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
					{{ t('moviedb', 'Open Settings') }}
				</NcButton>
			</NcNoteCard>
		</div>

		<template v-else>
			<p v-if="libraryName" class="library-line">
				{{ t('moviedb', 'The titles are added to the library “{name}”.', { name: libraryName }, undefined, { escape: false }) }}
			</p>
			<section class="import-section">
				<p class="section-description">
					{{ t('moviedb', 'Choose a CSV file with the columns title, year, type (movie or tv) and watched, or a text file with one title per line, such as “Matrix (1999)”. Every title is looked up on TMDB, then you choose which ones to add. The file is read in your browser; up to {max} titles.', { max: maxRows }) }}
				</p>
				<fieldset class="target">
					<legend>{{ t('moviedb', 'Add the titles to') }}</legend>
					<NcCheckboxRadioSwitch
						v-model="target"
						type="radio"
						value="watched"
						name="import-target"
						:disabled="busy">
						{{ t('moviedb', 'Watched') }}
					</NcCheckboxRadioSwitch>
					<NcCheckboxRadioSwitch
						v-model="target"
						type="radio"
						value="watchlist"
						name="import-target"
						:disabled="busy">
						{{ t('moviedb', 'Watchlist') }}
					</NcCheckboxRadioSwitch>
				</fieldset>
				<NcCheckboxRadioSwitch v-if="target === 'watched'" v-model="emptyDate" :disabled="busy">
					{{ t('moviedb', 'Leave the watch date empty') }}
				</NcCheckboxRadioSwitch>
				<div class="file-row">
					<NcButton :disabled="busy" @click="$refs.fileInput.click()">
						<template #icon>
							<Upload :size="20" />
						</template>
						{{ t('moviedb', 'Choose file') }}
					</NcButton>
					<NcButton variant="tertiary" :disabled="busy" @click="downloadExample">
						<template #icon>
							<Download :size="20" />
						</template>
						{{ t('moviedb', 'Download an example file') }}
					</NcButton>
					<input
						ref="fileInput"
						type="file"
						accept=".csv,.txt,text/csv,text/plain"
						class="file-input"
						tabindex="-1"
						:aria-label="t('moviedb', 'Choose file')"
						@change="onFileChosen">
				</div>
			</section>

			<div v-if="matching" class="progress" role="status">
				<NcLoadingIcon :size="24" />
				{{ t('moviedb', 'Looking up titles… {done} of {total}', { done: matchProgress.done, total: matchProgress.total }) }}
			</div>

			<NcNoteCard v-if="truncated" type="warning">
				<p>{{ t('moviedb', 'The file has {total} titles, only the first {max} are used.', { total: totalRows, max: maxRows }) }}</p>
			</NcNoteCard>

			<section v-if="rows.length && !matching" class="review">
				<h3>{{ t('moviedb', 'Check the matches') }}</h3>
				<p class="section-description" aria-live="polite">
					{{ t('moviedb', '{count} of {total} selected.', { count: checkedCount, total: foundCount }) }}
					<span v-if="missing.length">
						{{ t('moviedb', '{count} not found.', { count: missing.length }) }}
					</span>
				</p>
				<ul class="review-list">
					<li
						v-for="row in found"
						:key="row.id"
						class="review-row"
						:class="{ unsure: !row.confident }">
						<NcCheckboxRadioSwitch
							v-model="row.checked"
							:disabled="busy"
							class="review-check">
							<span class="visually-hidden">{{ t('moviedb', 'Add {title}', { title: titleOf(row.choice.item) }, undefined, { escape: false }) }}</span>
						</NcCheckboxRadioSwitch>
						<img
							v-if="row.choice.item.poster_path"
							class="review-poster"
							:src="posterUrl(row.choice.item.poster_path)"
							alt="">
						<div v-else class="review-poster review-poster--none" aria-hidden="true" />
						<div class="review-text">
							<strong>{{ titleOf(row.choice.item) }}</strong>
							<span class="review-meta">
								{{ yearOf(row.choice.item) }}
								· {{ row.choice.mediaType === 'series' ? t('moviedb', 'TV show') : t('moviedb', 'Movie') }}
								<template v-if="row.watched"> · {{ row.watched }}</template>
							</span>
							<span class="review-source">
								{{ t('moviedb', 'From your list: {text}', { text: sourceOf(row) }) }}
								<template v-if="!row.confident"> · {{ t('moviedb', 'Not sure, please check') }}</template>
							</span>
						</div>
						<select
							v-if="row.alternatives.length > 1"
							class="review-choice"
							:aria-label="t('moviedb', 'Match for {text}', { text: sourceOf(row) }, undefined, { escape: false })"
							:disabled="busy"
							:value="choiceKey(row.choice)"
							@change="choose(row, $event.target.value)">
							<option v-for="alt in row.alternatives" :key="choiceKey(alt)" :value="choiceKey(alt)">
								{{ titleOf(alt.item) }} ({{ yearOf(alt.item) || '?' }}, {{ alt.mediaType === 'series' ? t('moviedb', 'TV show') : t('moviedb', 'Movie') }})
							</option>
						</select>
					</li>
				</ul>

				<div v-if="missing.length" class="missing">
					<h4>{{ t('moviedb', 'Not found on TMDB') }}</h4>
					<ul>
						<li v-for="row in missing" :key="row.id">
							{{ sourceOf(row) }}
						</li>
					</ul>
					<NcButton variant="tertiary" @click="copyMissing">
						{{ t('moviedb', 'Copy the list') }}
					</NcButton>
				</div>

				<div class="actions">
					<NcButton
						variant="primary"
						:disabled="busy || !checkedCount"
						@click="addChecked">
						{{ batchProgress
							? t('moviedb', 'Adding… {done} of {total}', batchProgress)
							: t('moviedb', 'Add selected') }}
					</NcButton>
					<NcButton :disabled="busy" @click="reset">
						{{ t('moviedb', 'Start over') }}
					</NcButton>
				</div>
			</section>
		</template>
	</div>
</template>

<script>
import { showError, showSuccess } from '@nextcloud/dialogs'
import { NcButton, NcCheckboxRadioSwitch, NcLoadingIcon, NcNoteCard } from '@nextcloud/vue'
import Download from 'vue-material-design-icons/Download.vue'
import Upload from 'vue-material-design-icons/Upload.vue'
import ApiKeyAdminHint from '../components/ApiKeyAdminHint.vue'
import { addSelected, addSelectedToWatchlist, BATCH_CONCURRENCY, reportBatchResult } from '../composables/useBatchAdd.js'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import api from '../services/api.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { useSeriesStore } from '../stores/series.js'
import { useSettingsStore } from '../stores/settings.js'
import { useWatchlistStore } from '../stores/watchlist.js'
import { todayLocal } from '../utils/formatters.js'
import { MAX_IMPORT_ROWS, parseTitleList } from '../utils/titleListParser.js'
import { matchRow, resultYear } from '../utils/titleMatch.js'

const EXAMPLE_FILE = 'title,year,type,watched\nThe Matrix,1999,movie,2023-05-17\nChernobyl,2019,tv,\nInception,,,\n'

export default {
	name: 'ImportList',
	components: { NcButton, NcCheckboxRadioSwitch, NcLoadingIcon, NcNoteCard, ApiKeyAdminHint, Download, Upload },

	setup() {
		return {
			moviesStore: useMoviesStore(),
			seriesStore: useSeriesStore(),
			watchlistStore: useWatchlistStore(),
			settingsStore: useSettingsStore(),
			librariesStore: useLibrariesStore(),
		}
	},

	data() {
		return {
			maxRows: MAX_IMPORT_ROWS,
			target: 'watched',
			emptyDate: true,
			rows: [],
			totalRows: 0,
			truncated: false,
			matching: false,
			matchProgress: { done: 0, total: 0 },
			batchProgress: null,
			// The library of the running batch: it stays fixed even when the active one is switched
			batchLibraryName: '',
			leaving: false,
			run: 0,
		}
	},

	computed: {
		activeCanEdit() {
			return this.librariesStore.activeCanEdit
		},

		libraryName() {
			if (this.batchProgress) { return this.batchLibraryName }
			return this.librariesStore.activeLibrary?.name ?? ''
		},

		hasApiKey() {
			return this.settingsStore.hasApiKey
		},

		tmdbLanguage() {
			return this.settingsStore.defaultLanguage || 'en-US'
		},

		busy() {
			return this.matching || this.batchProgress !== null
		},

		found() {
			return this.rows.filter((r) => r.choice)
		},

		missing() {
			return this.rows.filter((r) => !r.choice)
		},

		foundCount() {
			return this.found.length
		},

		checkedCount() {
			return this.found.filter((r) => r.checked).length
		},
	},

	beforeUnmount() {
		// Stops the lookups and a running batch from starting new titles
		this.leaving = true
		this.run++
	},

	methods: {
		posterUrl: (path) => getPosterUrl(path, 'w92'),
		sourceOf: (row) => (row.year ? `${row.title} (${row.year})` : row.title),
		titleOf: (item) => item.title || item.name || '',
		yearOf: (item) => resultYear(item) || '',
		choiceKey: (choice) => `${choice.mediaType}:${choice.item.id}`,

		choose(row, key) {
			const next = row.alternatives.find((a) => this.choiceKey(a) === key)
			if (next) { row.choice = next }
		},

		reset() {
			this.run++
			this.rows = []
			this.totalRows = 0
			this.truncated = false
			if (this.$refs.fileInput) { this.$refs.fileInput.value = '' }
		},

		downloadExample() {
			const url = URL.createObjectURL(new Blob([EXAMPLE_FILE], { type: 'text/csv' }))
			const link = document.createElement('a')
			link.href = url
			link.download = 'moviedb-title-list.csv'
			link.click()
			URL.revokeObjectURL(url)
		},

		async onFileChosen(event) {
			const file = event.target.files?.[0]
			if (!file) { return }
			let text
			try {
				text = await file.text()
			} catch (error) {
				console.error('Could not read the file:', error)
				showError(t('moviedb', 'Could not read the file.'))
				return
			}
			const parsed = parseTitleList(text)
			if (!parsed.rows.length) {
				showError(t('moviedb', 'No titles found in the file.'))
				return
			}
			this.totalRows = parsed.total
			this.truncated = parsed.truncated
			await this.matchAll(parsed.rows)
		},

		/**
		 * Looks every row up on TMDB, a few at a time, and keeps the best match.
		 *
		 * @param {object[]} parsedRows rows from the parser
		 */
		async matchAll(parsedRows) {
			const run = ++this.run
			this.rows = parsedRows.map((row, i) => ({
				...row,
				id: i,
				choice: null,
				alternatives: [],
				confident: false,
				checked: false,
			}))
			this.matching = true
			this.matchProgress = { done: 0, total: this.rows.length }
			let next = 0
			const worker = async () => {
				while (next < this.rows.length && run === this.run) {
					const row = this.rows[next++]
					await this.matchOne(row)
					if (run === this.run) { this.matchProgress.done++ }
				}
			}
			await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, this.rows.length) }, worker))
			if (run === this.run) { this.matching = false }
		},

		async matchOne(row) {
			const candidates = []
			try {
				const wantMovie = row.type !== 'series'
				const wantSeries = row.type !== 'movie'
				const [movies, series] = await Promise.all([
					wantMovie ? api.searchTmdb(row.title, null, 1, this.tmdbLanguage) : null,
					wantSeries ? api.searchTmdbSeries(row.title, null, 1, this.tmdbLanguage) : null,
				])
				for (const item of movies?.data?.results || []) { candidates.push({ mediaType: 'movie', item }) }
				for (const item of series?.data?.results || []) { candidates.push({ mediaType: 'series', item }) }
			} catch (error) {
				console.error('Lookup failed:', row.title, error)
			}
			const { best, alternatives, confident } = matchRow(row, candidates)
			row.choice = best
			row.alternatives = alternatives
			row.confident = confident
			row.checked = confident
		},

		async copyMissing() {
			try {
				await navigator.clipboard.writeText(this.missing.map((r) => this.sourceOf(r)).join('\n'))
				showSuccess(t('moviedb', 'Copied.'))
			} catch (error) {
				console.error('Copy failed:', error)
				showError(t('moviedb', 'Could not copy the list.'))
			}
		},

		async addChecked() {
			const chosen = this.found.filter((r) => r.checked)
			if (this.busy || !chosen.length) { return }
			// The library is fixed now: switching it while the requests run must not split the batch
			const libraryId = this.librariesStore.activeLibraryId
			const watchlist = this.target === 'watchlist'
			const entries = chosen.map((r) => ({
				...r.choice,
				dateWatched: r.watched ?? (this.emptyDate ? '' : todayLocal()),
			}))
			this.batchLibraryName = this.librariesStore.activeLibrary?.name ?? ''
			this.batchProgress = { done: 0, total: entries.length }
			const common = {
				language: this.tmdbLanguage,
				shouldStop: () => this.leaving,
				onProgress: (done, total) => { this.batchProgress = { done, total } },
			}
			const result = watchlist
				? await addSelectedToWatchlist(entries, {
						...common,
						create: (data) => this.watchlistStore.create(data, { silent: true, libraryId }),
					})
				: await addSelected(entries, {
						...common,
						dateWatched: '',
						createMovie: (data) => this.moviesStore.create(data, { silent: true, libraryId }),
						createSeries: (data) => this.seriesStore.create(data, { silent: true, libraryId }),
					})
			this.batchProgress = null
			// The library was switched while the requests ran: the titles are in the old one
			const switched = libraryId !== this.librariesStore.activeLibraryId
			reportBatchResult(result, switched ? this.librariesStore.libraries.find((l) => l.id === libraryId)?.name ?? '' : null)
			if (this.leaving) { return }
			// What went in or was already there leaves the list; what failed stays to try again
			const keyOf = ({ mediaType, item }) => `${mediaType}:${item.id}`
			const failed = new Set(result.failedEntries.map(keyOf))
			this.rows = this.rows.filter((r) => !r.checked || !r.choice || failed.has(keyOf(r.choice)))
			if (!switched && !this.found.length && !this.missing.length) {
				this.$router.push({ name: watchlist ? 'watchlist' : 'movies' })
			}
		},
	},
}
</script>

<style lang="scss" scoped>
.import-list {
	padding: 20px;
	max-width: 900px;
	margin: 0 auto;
}

.page-header h2 {
	margin: 0 0 20px;
	font-size: 24px;
}

.import-section,
.review {
	background: var(--color-background-dark);
	border-radius: 8px;
	padding: 20px;
	margin-bottom: 24px;
}

.library-line {
	font-weight: bold;
	margin: 0 0 12px;
}

.section-description {
	color: var(--color-text-maxcontrast);
	margin: 0 0 12px;
}

.target {
	border: 0;
	margin: 0 0 8px;
	padding: 0;

	legend {
		font-weight: bold;
		margin-bottom: 4px;
	}
}

.file-row {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
	margin-top: 12px;
}

.file-input {
	display: none;
}

.progress {
	display: flex;
	align-items: center;
	gap: 8px;
	margin-bottom: 16px;
}

.review-list {
	list-style: none;
	margin: 0 0 16px;
	padding: 0;
}

.review-row {
	display: flex;
	align-items: center;
	gap: 12px;
	padding: 8px 0;
	border-bottom: 1px solid var(--color-border);

	&.unsure .review-source {
		color: var(--color-warning-text);
	}
}

.review-poster {
	width: 46px;
	height: 69px;
	object-fit: cover;
	border-radius: 4px;
	flex: none;
	background: var(--color-background-hover);
}

.review-text {
	display: flex;
	flex-direction: column;
	min-width: 0;
	flex: 1;

	.review-meta,
	.review-source {
		color: var(--color-text-maxcontrast);
		font-size: 13px;
	}
}

.review-choice {
	max-width: 240px;
	flex: none;
}

.missing {
	margin-bottom: 16px;

	ul {
		margin: 0 0 8px 20px;
		color: var(--color-text-maxcontrast);
	}
}

.actions {
	display: flex;
	flex-wrap: wrap;
	gap: 8px;
}

.visually-hidden {
	position: absolute;
	width: 1px;
	height: 1px;
	overflow: hidden;
	clip: rect(0 0 0 0);
	white-space: nowrap;
}
</style>
