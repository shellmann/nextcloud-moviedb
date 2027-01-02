<template>
	<div class="tmdb-search-section">
		<h3>{{ t('moviedb', 'Search TMDB') }}</h3>

		<div v-if="allowTypeToggle" class="media-type-toggle">
			<NcRadioGroup
				:modelValue="mediaType"
				:label="t('moviedb', 'Type')"
				hideLabel
				@update:modelValue="switchMediaType">
				<NcRadioGroupButton value="movie" :label="t('moviedb', 'Movies')" />
				<NcRadioGroupButton value="series" :label="t('moviedb', 'TV Shows')" />
			</NcRadioGroup>
		</div>

		<div class="search-form">
			<NcTextField
				v-model="searchQuery"
				:label="searchLabel"
				:placeholder="searchPlaceholder"
				@keyup.enter="search" />
			<NcTextField
				v-model="searchYear"
				:label="t('moviedb', 'Year (optional)')"
				type="number"
				:placeholder="t('moviedb', 'Year')" />
			<NcButton
				variant="primary"
				:disabled="!searchQuery || searching"
				@click="search">
				<template #icon>
					<Magnify :size="20" />
				</template>
				{{ t('moviedb', 'Search') }}
			</NcButton>
		</div>

		<div v-if="searching" class="loading">
			<NcLoadingIcon :size="32" />
		</div>

		<div v-else-if="searchResults.length" class="search-results">
			<h4 v-if="multiSelect">
				{{ t('moviedb', 'Click a cover to select several titles, or a title to add it on its own') }}
			</h4>
			<h4 v-else>
				{{ t('moviedb', 'Search Results - Click to select') }}
			</h4>
			<div class="results-grid">
				<div
					v-for="item in searchResults"
					:key="item.id"
					class="result-cell"
					:class="{ selected: multiSelect && selection.has(mediaType, item.id) }">
					<div
						class="result-item"
						:role="multiSelect ? null : 'button'"
						:tabindex="multiSelect ? null : 0"
						:aria-disabled="!multiSelect && batchBusy ? 'true' : null"
						@click="!multiSelect && selectResult(item)"
						@keydown.enter="!multiSelect && selectResult(item)"
						@keydown.space.prevent="!multiSelect && selectResult(item)">
						<div class="result-poster">
							<img
								v-if="item.poster_path"
								:src="getImageUrl(item.poster_path)"
								alt="">
							<div v-else class="no-poster">
								{{ t('moviedb', 'No poster') }}
							</div>
							<label v-if="multiSelect" class="result-select">
								<input
									type="checkbox"
									:checked="selection.has(mediaType, item.id)"
									:disabled="batchBusy"
									:aria-label="t('moviedb', 'Select {title}', { title: getResultTitle(item) }, { escape: false })"
									@change="selection.toggle(mediaType, item)">
								<span class="result-tick" aria-hidden="true" />
							</label>
						</div>
						<div
							class="result-info"
							:role="multiSelect ? 'button' : null"
							:tabindex="multiSelect ? 0 : null"
							:aria-disabled="multiSelect && batchBusy ? 'true' : null"
							@click="multiSelect && selectResult(item)"
							@keydown.enter="multiSelect && selectResult(item)"
							@keydown.space.prevent="multiSelect && selectResult(item)">
							<strong>{{ getResultTitle(item) }}</strong>
							<span v-if="getResultYear(item)">{{ getResultYear(item) }}</span>
						</div>
					</div>
				</div>
			</div>
		</div>

		<div v-else-if="searched && !searchResults.length" class="no-results">
			<p v-if="mediaType === 'series'">
				{{ t('moviedb', 'No TV shows found. Try a different search term.') }}
			</p>
			<p v-else>
				{{ t('moviedb', 'No movies found. Try a different search term.') }}
			</p>
		</div>

		<div v-if="multiSelect && selection.count.value" class="selection-bar">
			<strong aria-live="polite">
				{{ t('moviedb', '{count} selected', { count: selection.count.value }) }}
			</strong>
			<NcCheckboxRadioSwitch v-if="showDateOption" v-model="emptyDate" :disabled="batchBusy">
				{{ t('moviedb', 'Leave the watch date empty') }}
			</NcCheckboxRadioSwitch>
			<NcButton
				variant="primary"
				:disabled="batchBusy"
				@click="$emit('addSelected', { entries: selection.items.value, emptyDate })">
				{{ t('moviedb', 'Add selected') }}
			</NcButton>
			<NcButton :disabled="batchBusy" @click="selection.clear()">
				{{ t('moviedb', 'Clear selection') }}
			</NcButton>
			<span v-if="batchProgress" role="status">
				{{ t('moviedb', 'Adding {done} of {total}…', batchProgress) }}
			</span>
		</div>
	</div>
</template>

<script>
import { showError } from '@nextcloud/dialogs'
import { NcButton, NcCheckboxRadioSwitch, NcLoadingIcon, NcRadioGroup, NcRadioGroupButton, NcTextField } from '@nextcloud/vue'
import Magnify from 'vue-material-design-icons/Magnify.vue'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { useSearchSelection } from '../composables/useSearchSelection.js'
import { MEDIA_TYPE } from '../constants.js'
import api from '../services/api.js'
import { useSettingsStore } from '../stores/settings.js'

/**
 * TmdbSearchSection component - Search interface for finding movies or TV shows on TMDB.
 * Emits `select(item, mediaType)`; defaults to movie so existing movie flows are unchanged.
 */
export default {
	name: 'TmdbSearchSection',
	components: {
		NcTextField,
		NcButton,
		NcLoadingIcon,
		NcCheckboxRadioSwitch,
		NcRadioGroup,
		NcRadioGroupButton,
		Magnify,
	},

	props: {
		/**
		 * Whether to show the Movies/TV toggle. Off by default so AddMovie /
		 * AddToWatchlist keep a movie-only search.
		 */
		allowTypeToggle: {
			type: Boolean,
			default: false,
		},

		/**
		 * Initial media type, one of MEDIA_TYPE values.
		 */
		initialMediaType: {
			type: String,
			default: MEDIA_TYPE.MOVIE,
		},

		/**
		 * Lets the user tick several results and add them together (#138).
		 */
		multiSelect: {
			type: Boolean,
			default: false,
		},

		/** Show "Leave the watch date empty" (not for the watchlist, which has no watch date). */
		showDateOption: {
			type: Boolean,
			default: true,
		},

		/** A batch add is running: the selection bar is locked. */
		batchBusy: {
			type: Boolean,
			default: false,
		},

		/** {done, total} while a batch add is running, else null. */
		batchProgress: {
			type: Object,
			default: null,
		},
	},

	emits: [
		/**
		 * Emitted when a search result is selected
		 *
		 * @param {object} item - The selected TMDB movie or series object
		 * @param {string} mediaType - 'movie' or 'series'
		 */
		'select',

		/**
		 * Emitted by "Add selected"
		 *
		 * @param {{entries: Array<{mediaType: string, item: object}>, emptyDate: boolean}} payload the ticked results
		 */
		'addSelected',
	],

	setup() {
		const settingsStore = useSettingsStore()
		const selection = useSearchSelection()
		return { settingsStore, selection }
	},

	data() {
		return {
			mediaType: this.initialMediaType,
			searchQuery: '',
			searchYear: '',
			searchResults: [],
			searching: false,
			searched: false,
			emptyDate: true,
		}
	},

	computed: {
		tmdbLanguage() {
			return this.settingsStore.defaultLanguage || 'en-US'
		},

		searchLabel() {
			return this.mediaType === MEDIA_TYPE.SERIES
				? t('moviedb', 'TV show title')
				: t('moviedb', 'Movie title')
		},

		searchPlaceholder() {
			return this.mediaType === MEDIA_TYPE.SERIES
				? t('moviedb', 'Enter TV show title…')
				: t('moviedb', 'Enter movie title…')
		},
	},

	mounted() {
		// Auto-focus the search field
		this.$nextTick(() => {
			const input = this.$el?.querySelector('input[type="text"]')
			if (input) { input.focus() }
		})
	},

	methods: {
		getImageUrl(path) {
			return getPosterUrl(path, 'w200')
		},

		getResultTitle(item) {
			// Movies use `title`, TV shows use `name`.
			return item.title || item.name || ''
		},

		/**
		 * Opens a result in the single form, unless a batch is running (the selection is locked then).
		 *
		 * @param {object} item the search result
		 */
		selectResult(item) {
			if (this.batchBusy) { return }
			this.$emit('select', item, this.mediaType)
		},

		getResultYear(item) {
			const date = item.release_date || item.first_air_date
			return date ? date.substring(0, 4) : ''
		},

		switchMediaType(value) {
			if (value === this.mediaType) { return }
			this.mediaType = value
			this.searchResults = []
			this.searched = false
		},

		async search() {
			if (!this.searchQuery) { return }

			this.searching = true
			this.searched = false
			this.searchResults = []

			try {
				const response = this.mediaType === MEDIA_TYPE.SERIES
					? await api.searchTmdbSeries(this.searchQuery, this.searchYear || null, 1, this.tmdbLanguage)
					: await api.searchTmdb(this.searchQuery, this.searchYear || null, 1, this.tmdbLanguage)
				this.searchResults = response.data.results || []
				this.searched = true
			} catch (error) {
				console.error('Search failed:', error)
				showError(t('moviedb', 'Search failed. Please try again.'))
			} finally {
				this.searching = false
			}
		},
	},
}
</script>

<style lang="scss" scoped>
.tmdb-search-section {
	background: var(--color-background-dark);
	border-radius: 8px;
	padding: 20px;
	margin-bottom: 24px;

	h3 {
		margin: 0 0 16px;
	}
}

.media-type-toggle {
	display: flex;
	gap: 0;
	margin-bottom: 16px;
}

.search-form {
	display: flex;
	gap: 12px;
	align-items: flex-end;
	flex-wrap: wrap;
}

.loading {
	display: flex;
	justify-content: center;
	padding: 20px;
}

.search-results {
	margin-top: 20px;

	h4 {
		margin: 0 0 12px;
	}
}

.results-grid {
	display: grid;
	grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
	gap: 16px;
}

/* Two covers side by side on phones, as in the lists: the nested paddings leave less than 2 × 140px */
@media (max-width: 600px) {
	.results-grid {
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 12px;
	}
}

.result-cell {
	position: relative;
}

.result-cell.selected {
	border-radius: 8px;
	outline: 3px solid var(--color-primary-element);
	outline-offset: 2px;
}

.result-poster {
	position: relative;
	overflow: hidden;

	img,
	.no-poster {
		transition: filter 0.15s;
	}
}

// A selected cover is greyed and blurred a little, with a big tick on it.
.result-cell.selected .result-poster {
	img,
	.no-poster {
		filter: grayscale(0.8) blur(2px) brightness(0.7);
	}
}

// The whole cover is the checkbox (a real one, for keyboard and screen readers), the disc and tick are drawn beside it.
.result-select {
	position: absolute;
	inset: 0;
	display: block;
	cursor: pointer;

	input {
		position: absolute;
		inset: 0;
		box-sizing: border-box;
		width: 100%;
		height: 100%;
		// Nextcloud's global input rules (min-height, padding) must not shrink or shift it
		min-width: 0;
		min-height: 0;
		padding: 0;
		margin: 0;
		opacity: 0;
		cursor: pointer;

		&:disabled {
			cursor: default;
		}
	}
}

.result-tick {
	position: absolute;
	top: 8px;
	inset-inline-start: 8px;
	box-sizing: border-box;
	width: 28px;
	height: 28px;
	border: 2px solid #fff;
	border-radius: 50%;
	background: rgba(0, 0, 0, 0.45);
	pointer-events: none;
	transition: all 0.15s;
}

.result-select input:checked + .result-tick {
	top: 50%;
	inset-inline-start: 50%;
	width: 56px;
	height: 56px;
	transform: translate(-50%, -50%);
	background: var(--color-primary-element) url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'%3E%3Cpath fill='none' stroke='white' stroke-width='3' stroke-linecap='round' stroke-linejoin='round' d='M5 12.5l4.5 4.5L19 7.5'/%3E%3C/svg%3E") center / 32px no-repeat;
}

.result-select input:focus-visible + .result-tick {
	outline: 2px solid #fff;
	box-shadow: 0 0 0 4px #000;
}

.result-select input:disabled + .result-tick {
	opacity: 0.5;
}

.selection-bar {
	position: sticky;
	bottom: 0;
	display: flex;
	flex-wrap: wrap;
	align-items: center;
	gap: 12px;
	margin-top: 16px;
	padding: 12px;
	border-radius: 8px;
	background: var(--color-main-background);
	border: 1px solid var(--color-border);
}

.result-item {
	cursor: pointer;
	border-radius: 8px;
	overflow: hidden;
	background: var(--color-background-darker);
	transition: transform 0.2s;

	&:hover {
		transform: scale(1.03);
	}

	img {
		width: 100%;
		aspect-ratio: 2/3;
		object-fit: cover;
	}

	.no-poster {
		width: 100%;
		aspect-ratio: 2/3;
		display: flex;
		align-items: center;
		justify-content: center;
		background: var(--color-background-darker);
		color: var(--color-main-text);
		font-size: 12px;
	}

	.result-info {
		padding: 8px;

		strong {
			display: block;
			font-size: 13px;
			white-space: nowrap;
			overflow: hidden;
			text-overflow: ellipsis;
		}

		span {
			font-size: 12px;
			color: var(--color-main-text); // lighter text is below 4.5:1 on the card's background
		}
	}
}

.no-results {
	text-align: center;
	padding: 20px;
	color: var(--color-text-lighter);
}
</style>
