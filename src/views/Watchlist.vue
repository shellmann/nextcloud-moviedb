<template>
	<div class="watchlist">
		<div class="list-header">
			<h2>{{ t('moviedb', 'Watchlist') }}</h2>
			<div class="header-actions">
				<NcButton
					v-if="activeCanEdit"
					variant="primary"
					@click="$router.push({ name: 'add-to-watchlist' })">
					<template #icon>
						<Plus :size="20" />
					</template>
					{{ t('moviedb', 'Add') }}
				</NcButton>
				<NcButton
					:aria-label="t('moviedb', 'Pick Random')"
					:title="t('moviedb', 'Pick Random')"
					@click="showPicker = true">
					<template #icon>
						<FerrisWheel :size="20" />
					</template>
				</NcButton>
			</div>
		</div>

		<div class="filters">
			<NcSelect
				v-model="selectedType"
				:options="typeOptions"
				:placeholder="t('moviedb', 'Type')"
				:aria-label-combobox="t('moviedb', 'Filter by type')"
				:clearable="false"
				@update:modelValue="onTypeChange" />
			<NcSelect
				v-model="selectedSort"
				:options="sortOptions"
				:placeholder="t('moviedb', 'Sort by')"
				:aria-label-combobox="t('moviedb', 'Sort by')"
				@update:modelValue="onSortChange" />
		</div>

		<div v-if="loading" class="loading">
			<NcLoadingIcon :size="44" />
		</div>

		<div v-else-if="items.length" class="watchlist-grid">
			<div
				v-for="item in items"
				:id="'watchlist-item-' + item.id"
				:key="item.id"
				tabindex="-1"
				class="watchlist-item"
				:class="{ 'watchlist-item--highlight': highlightedId === item.id }">
				<div class="item-poster">
					<img
						v-if="item.posterPath"
						:src="getPosterUrl(item.posterPath)"
						:alt="item.title">
					<div v-else class="no-poster">
						{{ t('moviedb', 'No poster') }}
					</div>
					<div v-if="item.releaseDateNews" class="date-news-badge">
						<span>{{ t('moviedb', 'New date') }}</span>
						<button
							v-if="activeCanEdit"
							type="button"
							class="date-news-dismiss"
							:aria-label="t('moviedb', 'Dismiss')"
							@click="watchlistStore.acknowledgeReleaseDate(item.id)">
							<Close :size="14" />
						</button>
					</div>
				</div>
				<div class="item-info">
					<div class="item-header">
						<h3>{{ item.title }}</h3>
						<span class="type-badge" :class="isSeries(item) ? 'type-tv' : 'type-movie'">
							{{ isSeries(item) ? t('moviedb', 'TV') : t('moviedb', 'Movie') }}
						</span>
						<span v-if="item.priority > 0" class="priority-badge" :class="getPriorityColor(item.priority)">
							{{ getPriorityLabel(item.priority) }}
						</span>
					</div>
					<p v-if="item.releaseDate" class="release-date">
						{{ item.releaseDateNews ? formatDate(item.releaseDate) : item.releaseDate.substring(0, 4) }}
						<span v-if="getGenreNames(item).length" class="genre-tags">
							<span v-for="genre in getGenreNames(item)" :key="genre" class="genre-tag">{{ genre }}</span>
						</span>
					</p>
					<p v-if="item.notes" class="notes">
						{{ item.notes }}
					</p>
					<div class="item-actions">
						<NcButton
							v-if="activeCanEdit"
							variant="primary"
							@click="openWatchedModal(item)">
							<template #icon>
								<Check :size="20" />
							</template>
							{{ isSeries(item) ? t('moviedb', 'Add to TV Shows') : t('moviedb', 'Mark as Watched') }}
						</NcButton>
						<NcButton
							v-if="item.tmdbId"
							:aria-label="t('moviedb', 'Where to watch: {title}', { title: item.title })"
							:title="t('moviedb', 'Where to watch')"
							@click="openWhereToWatch(item, $event)">
							<template #icon>
								<TelevisionPlay :size="20" />
							</template>
						</NcButton>
						<NcButton
							v-if="activeCanEdit"
							:aria-label="t('moviedb', 'Edit')"
							@click="openEditModal(item)">
							<template #icon>
								<Pencil :size="20" />
							</template>
						</NcButton>
						<NcButton
							v-if="activeCanEdit"
							:aria-label="t('moviedb', 'Delete')"
							variant="error"
							@click="removeFromWatchlist(item.id)">
							<template #icon>
								<Delete :size="20" />
							</template>
						</NcButton>
					</div>
				</div>
			</div>
		</div>

		<NcEmptyContent v-else :name="t('moviedb', 'Your watchlist is empty')">
			<template #icon>
				<PlaylistPlay :size="64" />
			</template>
			<template #action>
				<NcButton v-if="activeCanEdit" @click="$router.push({ name: 'add-to-watchlist' })">
					{{ t('moviedb', 'Search for something to add') }}
				</NcButton>
			</template>
		</NcEmptyContent>

		<div v-if="totalPages > 1" class="pagination">
			<NcButton
				:disabled="page <= 1"
				@click="goToPage(page - 1)">
				{{ t('moviedb', 'Previous') }}
			</NcButton>
			<span class="page-info">{{ t('moviedb', 'Page {page} of {total}', { page: page, total: totalPages }) }}</span>
			<NcButton
				:disabled="page >= totalPages"
				@click="goToPage(page + 1)">
				{{ t('moviedb', 'Next') }}
			</NcButton>
		</div>

		<WatchlistPicker
			v-model:open="showPicker"
			:canEdit="activeCanEdit"
			@markWatched="openWatchedModal"
			@showEntry="showEntry" />

		<!-- Mark as Watched Modal -->
		<NcModal v-if="showWatchedModal" @close="showWatchedModal = false">
			<div class="watched-modal">
				<h3>{{ t('moviedb', 'Mark as Watched') }}: "{{ selectedItem?.title }}"</h3>
				<div class="form-group">
					<label>{{ t('moviedb', 'Platform') }}</label>
					<NcSelect
						v-model="watchedData.platform"
						:options="platformOptions"
						:placeholder="t('moviedb', 'Select platform')"
						:aria-label-combobox="t('moviedb', 'Select platform')" />
				</div>
				<div class="form-group">
					<label>{{ t('moviedb', 'Language Watched') }}</label>
					<NcSelect
						v-model="watchedData.language"
						:options="languageOptions"
						:placeholder="t('moviedb', 'Select language')"
						:aria-label-combobox="t('moviedb', 'Select language')" />
				</div>
				<div class="form-group">
					<label for="moviedb-mark-watched-date">{{ t('moviedb', 'Date Watched') }}</label>
					<DateField
						id="moviedb-mark-watched-date"
						v-model="watchedData.dateWatched" />
				</div>
				<div class="form-group">
					<label>{{ t('moviedb', 'Rating') }}</label>
					<NcSelect
						v-model="watchedData.rating"
						:options="ratingOptions"
						:placeholder="t('moviedb', 'Select rating')"
						:aria-label-combobox="t('moviedb', 'Select rating')" />
				</div>
				<div class="modal-actions">
					<NcButton @click="showWatchedModal = false">
						{{ t('moviedb', 'Cancel') }}
					</NcButton>
					<NcButton variant="primary" :disabled="saving" @click="confirmWatched">
						{{ t('moviedb', 'Save') }}
					</NcButton>
				</div>
			</div>
		</NcModal>

		<!-- Edit Watchlist Item Modal -->
		<NcModal v-if="showEditModal" @close="showEditModal = false">
			<div class="edit-modal">
				<h3>{{ t('moviedb', 'Edit') }}: "{{ selectedItem?.title }}"</h3>
				<div class="form-group">
					<label>{{ t('moviedb', 'Priority') }}</label>
					<NcSelect
						v-model="editData.priority"
						:options="priorityOptions"
						:placeholder="t('moviedb', 'Select priority')"
						:aria-label-combobox="t('moviedb', 'Select priority')" />
				</div>
				<div class="form-group">
					<label>{{ t('moviedb', 'Notes') }}</label>
					<textarea
						v-model="editData.notes"
						rows="3"
						:placeholder="t('moviedb', 'Why do you want to watch this?')" />
				</div>
				<div class="modal-actions">
					<NcButton @click="showEditModal = false">
						{{ t('moviedb', 'Cancel') }}
					</NcButton>
					<NcButton variant="primary" :disabled="saving" @click="saveEdit">
						{{ t('moviedb', 'Save') }}
					</NcButton>
				</div>
			</div>
		</NcModal>

		<!-- Streaming offers of one entry, loaded only when opened (TMDB rate limit). -->
		<NcDialog
			:open="watchItem !== null"
			size="normal"
			:name="watchItem ? t('moviedb', 'Where to watch: {title}', { title: watchItem.title }) : ''"
			@update:open="!$event && closeWhereToWatch()">
			<div class="where-to-watch-dialog" :aria-busy="watchLoading ? 'true' : 'false'">
				<p v-if="watchLoading" class="watch-loading">
					<NcLoadingIcon :size="20" />
					{{ t('moviedb', 'Loading streaming offers…') }}
				</p>
				<p v-else-if="watchFailed" class="watch-error">
					{{ t('moviedb', 'The streaming offers could not be loaded. Please try again later.') }}
				</p>
				<p v-else-if="watchExtras?.reason === 'no_api_key'" class="watch-error">
					{{ t('moviedb', 'Add a TMDB API key in the settings to see where to watch.') }}
				</p>
				<WhereToWatch v-else-if="watchExtras?.watch" :watch="watchExtras.watch" noHeading />
				<p v-else>
					{{ t('moviedb', 'No streaming offers known.') }}
				</p>
			</div>
		</NcDialog>

		<!-- Remove from Watchlist Confirmation Dialog -->
		<NcDialog
			:open="showRemoveDialog"
			:name="t('moviedb', 'Remove from Watchlist')"
			@update:open="showRemoveDialog = $event">
			<p>{{ t('moviedb', 'Remove from watchlist?') }}</p>
			<template #actions>
				<NcButton @click="showRemoveDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="error" @click="confirmRemove">
					{{ t('moviedb', 'Remove') }}
				</NcButton>
			</template>
		</NcDialog>
	</div>
</template>

<script>
import { NcButton, NcDialog, NcEmptyContent, NcLoadingIcon, NcModal, NcSelect } from '@nextcloud/vue'
import { ref } from 'vue'
import Check from 'vue-material-design-icons/Check.vue'
import Close from 'vue-material-design-icons/Close.vue'
import Delete from 'vue-material-design-icons/Delete.vue'
import FerrisWheel from 'vue-material-design-icons/FerrisWheel.vue'
import Pencil from 'vue-material-design-icons/Pencil.vue'
import PlaylistPlay from 'vue-material-design-icons/PlaylistPlay.vue'
import Plus from 'vue-material-design-icons/Plus.vue'
import TelevisionPlay from 'vue-material-design-icons/TelevisionPlay.vue'
import DateField from '../components/DateField.vue'
import WatchlistPicker from '../components/WatchlistPicker.vue'
import WhereToWatch from '../components/WhereToWatch.vue'
import { getPosterUrl } from '../composables/usePosterUrl.js'
import { useTmdbExtras } from '../composables/useTmdbExtras.js'
import { getGenreOptions, getPriorityColor, getPriorityLabel, getPriorityOptions, getRatingOptions, LANGUAGE_OPTIONS, MEDIA_TYPE } from '../constants.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { usePlatformsStore } from '../stores/platforms.js'
import { useSettingsStore } from '../stores/settings.js'
import { useWatchlistStore } from '../stores/watchlist.js'
import { formatDate } from '../utils/formatters.js'

export default {
	name: 'Watchlist',
	components: {
		DateField,
		NcButton,
		NcLoadingIcon,
		NcEmptyContent,
		NcModal,
		NcSelect,
		NcDialog,
		WatchlistPicker,
		WhereToWatch,
		TelevisionPlay,
		Check,
		Close,
		Delete,
		FerrisWheel,
		Pencil,
		PlaylistPlay,
		Plus,
	},

	setup() {
		const watchlistStore = useWatchlistStore()
		const platformsStore = usePlatformsStore()
		const settingsStore = useSettingsStore()
		const librariesStore = useLibrariesStore()
		// The entry whose streaming offers are open; null loads nothing.
		const watchItem = ref(null)
		const { extras: watchExtras, loading: watchLoading, failed: watchFailed } = useTmdbExtras(
			() => watchItem.value?.tmdbId
				? { type: (watchItem.value.mediaType || 'movie') === MEDIA_TYPE.SERIES ? 'tv' : 'movie', tmdbId: watchItem.value.tmdbId }
				: null,
			() => settingsStore.defaultLanguage || 'en-US',
		)
		return { watchlistStore, platformsStore, settingsStore, librariesStore, watchItem, watchExtras, watchLoading, watchFailed }
	},

	data() {
		return {
			highlightedId: null,
			highlightTimer: null,
			revealToken: 0,
			scanToken: 0,
			scanStartPage: 1,
			showWatchedModal: false,
			showEditModal: false,
			showRemoveDialog: false,
			selectedItem: null,
			pendingRemoveId: null,
			showPicker: false,
			selectedSort: null,
			selectedType: null,
			watchedData: {
				platform: null,
				language: null,
				dateWatched: this.settingsStore.defaultWatchDate(),
				rating: null,
			},

			editData: {
				priority: null,
				notes: '',
			},

			languageOptions: LANGUAGE_OPTIONS,
			ratingOptions: getRatingOptions(),
			priorityOptions: getPriorityOptions(),
			sortOptions: [
				{ id: 'priority', label: t('moviedb', 'Priority') },
				{ id: 'added_at', label: t('moviedb', 'Date Added') },
				{ id: 'title', label: t('moviedb', 'Title') },
			],

			typeOptions: [
				{ id: 'all', label: t('moviedb', 'All') },
				{ id: 'movie', label: t('moviedb', 'Movies') },
				{ id: 'series', label: t('moviedb', 'TV Shows') },
			],

			saving: false,
			// Watchlist ids of shows whose import is running; repeat clicks are ignored (#147).
			movingSeriesIds: [],
		}
	},

	computed: {
		items() {
			return this.watchlistStore.items
		},

		loading() {
			return this.watchlistStore.loading
		},

		page() {
			return this.watchlistStore.page
		},

		totalPages() {
			return this.watchlistStore.totalPages
		},

		platforms() {
			return this.platformsStore.platforms
		},

		platformOptions() {
			return this.platforms.map((p) => ({ id: p.id, label: p.name }))
		},

		activeCanEdit() {
			return this.librariesStore.activeCanEdit
		},
	},

	watch: {
		// A link to an entry while the watchlist is already open (the router reuses this component,
		// and a link into another library has switched the library underneath): reload, then reveal.
		'$route.query.item': function(item) {
			if (item) {
				this.loadAndReveal()
			} else {
				// The link is gone (back to the plain watchlist): a running search ends. Its page
				// request may still be the newest one and would show the scanned page, so the normal
				// list is requested again (newest request wins in the store).
				// Only a scan that is still the newest action owns the page it moved to. Any user action
				// (filter, page, library) bumped the token and took over, so nothing is restored then.
				const ownsPage = this.scanToken !== 0 && this.scanToken === this.revealToken
				this.revealToken++
				if (ownsPage) {
					this.scanToken = 0
					// Back to the page the user was on, not the one the scan had moved to.
					this.watchlistStore.page = this.scanStartPage
					this.watchlistStore.fetchAll()
				}
			}
		},

		// A library switch ends a running search for a linked entry. With a link still in the URL
		// (a cold link: the libraries are still loading when the page opens) the search starts over
		// in the library that is active now.
		'librariesStore.activeLibraryId': function() {
			this.revealToken++
			if (this.$route.query.item) {
				this.loadAndReveal()
			}
		},
	},

	created() {
		this.loadAndReveal()
	},

	beforeUnmount() {
		this.revealToken++
		clearTimeout(this.highlightTimer)
	},

	methods: {
		/**
		 * Opens the streaming offers of an entry; they are loaded now, not with the list.
		 *
		 * @param {object} item - Watchlist entry with a TMDB id
		 * @param {Event} event - The click, whose button gets the focus back on close
		 */
		openWhereToWatch(item, event) {
			this.watchOpener = event?.currentTarget ?? null
			this.watchItem = item
		},

		closeWhereToWatch() {
			this.watchItem = null
			const opener = this.watchOpener
			this.watchOpener = null
			this.$nextTick(() => opener?.isConnected && opener.focus())
		},

		/**
		 * The wheel's winner, shown in the list: the same path as a `?item=` link. It replaces the
		 * history entry, so Back still leaves the watchlist.
		 *
		 * @param {object} item - Watchlist entry
		 */
		showEntry(item) {
			this.$router.replace({ name: 'watchlist', query: { item: item.id } })
		},

		async loadAndReveal() {
			const token = ++this.revealToken
			this.selectedSort = this.sortOptions[0]
			this.selectedType = this.typeOptions[0]
			this.watchlistStore.resetFilters()
			// Wait for libraries so the active library id is known before fetching.
			await this.librariesStore.whenReady()
			if (token !== this.revealToken) { return }
			await this.watchlistStore.fetchAll()
			if (token !== this.revealToken) { return }
			this.revealLinkedItem()
		},

		/**
		 * Opened from a notification or calendar event (`?item=<id>`): scrolls to the entry,
		 * moves keyboard focus to it (so screen readers read it) and highlights it for a moment.
		 */
		async revealLinkedItem() {
			const id = Number.parseInt(String(this.$route.query.item ?? ''), 10)
			if (!Number.isInteger(id)) {
				return
			}
			// Any newer action (another filter, page, library, link, leaving the page) cancels this
			// search; it then neither changes pages any more nor restores an old one.
			const token = ++this.revealToken
			const stale = () => token !== this.revealToken
			// The list is paged: look through the pages until the entry shows up. An entry that
			// does not exist any more is skipped silently and the first page comes back.
			const startPage = this.watchlistStore.page
			this.scanStartPage = startPage
			let found = this.items.some((i) => i.id === id)
			this.scanToken = found ? 0 : token
			for (let page = 1; !found && page <= this.watchlistStore.totalPages; page++) {
				if (page === startPage) { continue }
				this.watchlistStore.page = page
				await this.watchlistStore.fetchAll()
				if (stale()) { return }
				found = this.items.some((i) => i.id === id)
			}
			this.scanToken = 0
			if (!found) {
				if (this.watchlistStore.page !== startPage) {
					this.watchlistStore.page = startPage
					await this.watchlistStore.fetchAll()
				}
				return
			}
			if (stale()) { return }
			this.highlightedId = id
			// Drop ?item= so a reload or a shared URL does not highlight the entry again.
			const query = { ...this.$route.query }
			delete query.item
			this.$router.replace({ path: this.$route.path, query })
			await this.$nextTick()
			const el = this.$el.querySelector('#watchlist-item-' + id)
			el?.scrollIntoView({ block: 'center' })
			el?.focus({ preventScroll: true })
			clearTimeout(this.highlightTimer)
			this.highlightTimer = setTimeout(() => { this.highlightedId = null }, 4000)
		},

		formatDate,
		getPosterUrl,
		getPriorityLabel,
		getPriorityColor,
		isSeries(item) {
			return (item.mediaType || 'movie') === MEDIA_TYPE.SERIES
		},

		onSortChange(selected) {
			this.revealToken++
			if (selected) {
				this.watchlistStore.setSort(selected.id, 'DESC')
			}
		},

		onTypeChange(selected) {
			this.revealToken++
			this.watchlistStore.setTypeFilter(selected ? selected.id : 'all')
		},

		goToPage(page) {
			this.revealToken++
			this.watchlistStore.setPage(page)
		},

		getGenreNames(item) {
			const genreIds = item.genreIds
			if (!genreIds) { return [] }
			const ids = Array.isArray(genreIds) ? genreIds : JSON.parse(genreIds || '[]')
			const options = getGenreOptions(this.isSeries(item) ? MEDIA_TYPE.SERIES : MEDIA_TYPE.MOVIE)
			return ids
				.map((id) => options.find((g) => g.id === id)?.label)
				.filter(Boolean)
				.slice(0, 2)
		},

		async openWatchedModal(item) {
			// Series don't have a single watch event — importing the show tracks it
			// at 0% and the user marks episodes/seasons afterward. Skip the modal.
			if (this.isSeries(item)) {
				// The import takes a few seconds; a double-click must not start it twice.
				// The button stays enabled (a disabled button drops keyboard focus).
				if (this.movingSeriesIds.includes(item.id)) {
					return
				}
				this.movingSeriesIds.push(item.id)
				let result
				try {
					result = await this.watchlistStore.moveToWatched(item.id, {
						language: this.settingsStore.defaultLanguage || 'en-US',
					})
				} finally {
					this.movingSeriesIds = this.movingSeriesIds.filter((id) => id !== item.id)
				}
				if (result?.series) {
					this.$router.push({ name: 'series-detail', params: { id: String(result.series.id) } })
				}
				return
			}
			this.selectedItem = item
			this.watchedData = {
				platform: null,
				language: this.languageOptions[0], // Default to English (first in list)
				dateWatched: this.settingsStore.defaultWatchDate(),
				rating: null,
			}
			this.showWatchedModal = true
		},

		async confirmWatched() {
			this.saving = true
			const result = await this.watchlistStore.moveToWatched(this.selectedItem.id, {
				platformId: this.watchedData.platform?.id,
				languageWatched: this.watchedData.language?.id,
				dateWatched: this.watchedData.dateWatched,
				rating: this.watchedData.rating?.id,
			})
			if (result) {
				this.showWatchedModal = false
			}
			this.saving = false
		},

		async removeFromWatchlist(id) {
			this.pendingRemoveId = id
			this.showRemoveDialog = true
		},

		async confirmRemove() {
			await this.watchlistStore.delete(this.pendingRemoveId)
			this.showRemoveDialog = false
			this.pendingRemoveId = null
		},

		openEditModal(item) {
			this.selectedItem = item
			this.editData = {
				priority: this.priorityOptions.find((p) => p.id === item.priority) || this.priorityOptions[0],
				notes: item.notes || '',
			}
			this.showEditModal = true
		},

		async saveEdit() {
			if (this.saving) { return }

			this.saving = true
			const item = await this.watchlistStore.update(this.selectedItem.id, {
				priority: this.editData.priority?.id ?? 0,
				notes: this.editData.notes,
			})
			if (item) {
				this.showEditModal = false
			}
			this.saving = false
		},
	},
}
</script>

<style lang="scss" scoped>
.watchlist {
    padding: 20px;
    max-width: 1200px;
    margin: 0 auto;
}

.list-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 20px;

    h2 {
        margin: 0;
        font-size: 24px;
    }

    .header-actions {
        display: flex;
        gap: 8px;
        align-items: center;
    }
}

.filters {
    display: flex;
    gap: 12px;
    margin-bottom: 20px;
    flex-wrap: wrap;
}

.loading {
    display: flex;
    justify-content: center;
    padding: 40px;
}

.watchlist-grid {
    display: flex;
    flex-direction: column;
    gap: 16px;
}

.watchlist-item {
    display: flex;
    gap: 16px;
    background: var(--color-background-dark);
    border-radius: 8px;
    padding: 16px;
    transition: box-shadow 0.3s, background-color 0.3s;

    &.watchlist-item--highlight {
        box-shadow: 0 0 0 3px var(--color-primary-element);
    }

    @media (max-width: 600px) {
        flex-direction: column;
    }
}

.item-poster {
    position: relative;
    flex-shrink: 0;
    width: 100px;

    .date-news-badge {
        position: absolute;
        left: 0;
        right: 0;
        bottom: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 2px;
        padding: 2px 4px 2px 6px;
        border-radius: 0 0 4px 4px;
        font-size: 10px;
        font-weight: bold;
        text-transform: uppercase;
        background: var(--color-primary-element);
        color: var(--color-primary-element-text);
    }

    .date-news-dismiss {
        display: flex;
        align-items: center;
        justify-content: center;
        min-height: 0;
        padding: 0;
        border: none;
        border-radius: 50%;
        background: transparent;
        color: inherit;
        cursor: pointer;

        &:hover,
        &:focus-visible {
            background: rgba(255, 255, 255, 0.25);
        }
    }

    img {
        width: 100%;
        border-radius: 4px;
    }

    .no-poster {
        width: 100%;
        aspect-ratio: 2/3;
        background: var(--color-background-darker);
        border-radius: 4px;
        display: flex;
        align-items: center;
        justify-content: center;
        font-size: 12px;
        color: var(--color-main-text);
    }
}

.item-info {
    flex: 1;

    .item-header {
        display: flex;
        align-items: center;
        gap: 8px;
        margin-bottom: 4px;
    }

    h3 {
        margin: 0;
        font-size: 1.1em;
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

    .priority-badge {
        font-size: 11px;
        padding: 2px 8px;
        border-radius: 10px;
        font-weight: bold;
        text-transform: uppercase;
        background: var(--color-background-darker);
        color: var(--color-text-lighter);
        &.warning {
            background: var(--color-warning);
            color: var(--color-warning-text);
        }

        &.error {
            background: var(--color-error);
            color: var(--color-error-text);
        }
    }

    .release-date {
        color: var(--color-text-lighter);
        margin: 0 0 8px;
    }

    .genre-tags {
        margin-left: 8px;
    }

    .genre-tag {
        display: inline-block;
        font-size: 10px;
        padding: 1px 6px;
        border-radius: 8px;
        background: var(--color-primary-element-light);
        color: var(--color-primary-element-light-text);
        margin-left: 4px;
    }

    .notes {
        font-style: italic;
        margin: 0 0 12px;
    }
}

.where-to-watch-dialog {
	min-height: 80px;
	padding-bottom: 16px;

	.watch-loading {
		display: flex;
		align-items: center;
		gap: 8px;
	}

	:deep(.where-to-watch) {
		margin: 0;
	}
}

.item-actions {
    display: flex;
    gap: 8px;
}

.watched-modal {
    padding: 20px;
    min-width: 350px;

    h3 {
        margin: 0 0 20px;
    }
}

.edit-modal {
    padding: 20px;
    min-width: 350px;

    h3 {
        margin: 0 0 20px;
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

.form-group {
    margin-bottom: 16px;

    label {
        display: block;
        margin-bottom: 4px;
        font-weight: bold;
    }
}

.modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
    margin-top: 20px;
}

.pagination {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 16px;
    margin-top: 32px;

    .page-info {
        color: var(--color-text-lighter);
    }
}
</style>
