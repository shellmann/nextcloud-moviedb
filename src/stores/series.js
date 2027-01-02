import { showError, showSuccess } from '@nextcloud/dialogs'
import { translate as t } from '@nextcloud/l10n'
import { defineStore } from 'pinia'
import api from '../services/api.js'
import { todayLocal } from '../utils/formatters.js'
import { createSerialFlagSaver } from '../utils/serialFlagSaver.js'
import { useLibrariesStore } from './libraries.js'

/** One favourite saver per store instance (tests create a fresh store each time). */
const favoriteSavers = new WeakMap()

/**
 * The serial favourite saver of a store (#136).
 *
 * @param {object} store - The series store
 * @return {ReturnType<typeof createSerialFlagSaver>} The saver
 */
function favoriteSaverFor(store) {
	if (!favoriteSavers.has(store)) {
		favoriteSavers.set(store, createSerialFlagSaver({
			// The library of the first click, not the one active when a queued save goes out.
			save: (id, value, libraryId) => {
				const payload = { isFavorite: value }
				return api.updateSeries(id, libraryId !== null ? { ...payload, libraryId } : payload)
			},
			apply: (id, value, libraryId) => {
				// After a switch the list shows another library: leave it alone.
				if (useLibrariesStore().activeLibraryId !== libraryId) { return }
				const i = store.series.findIndex((x) => x.id === id)
				if (i !== -1) {
					store.series.splice(i, 1, { ...store.series[i], isFavorite: value })
				}
				if (store.currentSeries?.id === id) {
					store.currentSeries = { ...store.currentSeries, isFavorite: value }
				}
			},
			onError: (error) => {
				console.error('Failed to change favorite:', error)
				showError(t('moviedb', 'Could not change the favorite. Please try again.'))
			},
		}))
	}
	return favoriteSavers.get(store)
}

/**
 * One movie or show from a server answer, with its favourite flag corrected if a heart
 * click was saved after the request started (#136): the answer may predate the save.
 *
 * @param {object} store - The series store
 * @param {object|null|undefined} item - Item from the server
 * @param {number} since - favoriteSaverFor(store).version() taken before the request
 * @param {number|null} libraryId - Library of the request
 * @return {object|null|undefined} The item, corrected where needed
 */
function withSavedFavorite(store, item, since, libraryId) {
	return item ? favoriteSaverFor(store).reconcile([item], since, libraryId, 'isFavorite')[0] : item
}

/**
 * The favourite state a title shows right now (list tile or open detail page).
 *
 * @param {object} store - The series store
 * @param {number} id - Item ID
 * @return {boolean}
 */
function shownFavorite(store, id) {
	// The open item first: the edit form was filled from it, a list entry may be older.
	const item = store.currentSeries?.id === id ? store.currentSeries : store.series.find((x) => x.id === id)
	return Boolean(item?.isFavorite)
}

/**
 * One sentence for the toast after "Update from TMDB". Whole texts instead of
 * plural forms, like the rest of the app.
 *
 * @param {{ newEpisodes: number, updatedEpisodes: number, newSeasons: number }} result - What the server changed
 * @return {string}
 */
export function refreshMessage(result) {
	const { newEpisodes = 0, updatedEpisodes = 0, newSeasons = 0 } = result || {}
	if (newSeasons === 1) {
		return t('moviedb', 'A new season was added.')
	}
	if (newSeasons > 1) {
		return t('moviedb', '{count} new seasons were added.', { count: newSeasons })
	}
	if (newEpisodes === 1) {
		return t('moviedb', '1 new episode was added.')
	}
	if (newEpisodes > 1) {
		return t('moviedb', '{count} new episodes were added.', { count: newEpisodes })
	}
	if (updatedEpisodes > 0) {
		return t('moviedb', 'Episode details were updated.')
	}
	return t('moviedb', 'Already up to date.')
}

const STATUS_STORAGE_KEY = 'moviedb_seriesStatusFilter'
const WATCH_STATUSES = ['in_progress', 'finished', 'stopped']

/**
 * The status filter the user picked last time, so the series list opens the
 * same way ("all" when nothing valid is stored).
 *
 * @return {string|null}
 */
function storedWatchStatus() {
	try {
		const value = localStorage.getItem(STATUS_STORAGE_KEY)
		return WATCH_STATUSES.includes(value) ? value : null
	} catch {
		return null
	}
}

/**
 * @param {string|null} value - Status filter to remember, null for all
 */
function storeWatchStatus(value) {
	try {
		if (value) {
			localStorage.setItem(STATUS_STORAGE_KEY, value)
		} else {
			localStorage.removeItem(STATUS_STORAGE_KEY)
		}
	} catch {
		// Storage unavailable (private mode): the filter just is not remembered.
	}
}

/**
 * Series store - Manages TV series collection state and CRUD operations.
 * Mirrors the movies store; mark-watched actions re-fetch the detail view so
 * derived progress (season/series aggregates) stays authoritative from the server.
 */
// Only the newest fetchOne() may write the current item: a slow answer for an earlier id
// (a quick 5 -> 6 -> 5 navigation) must not overwrite it.
let latestFetchOne = 0

export const useSeriesStore = defineStore('series', {
	state: () => ({
		/** @type {Array<object>} List of series for current page */
		series: [],
		/** @type {object | null} Currently selected series (with progress) */
		currentSeries: null,
		/** @type {number} Total number of series matching current filters */
		total: 0,
		/** @type {number} Current page number */
		page: 1,
		/** @type {number} Number of series per page */
		limit: 24,
		/** @type {number} Total number of pages */
		totalPages: 0,
		/** @type {boolean} Whether a fetch operation is in progress */
		loading: false,
		/** @type {object} Active filter criteria */
		filters: {
			genre: null,
			year: null,
			search: '',
			sort: 'date_watched',
			dir: 'DESC',
			favorite: false,
			watchStatus: storedWatchStatus(),
		},
	}),

	getters: {
		hasSeries: (state) => state.series.length > 0,
	},

	actions: {
		/**
		 * Fetches series from the API with current filters and pagination.
		 *
		 * @return {Promise<void>}
		 */
		async fetchAll() {
			this.loading = true
			try {
				const params = {
					page: this.page,
					limit: this.limit,
				}
				if (this.filters.genre) { params.genre = this.filters.genre }
				if (this.filters.year) { params.year = this.filters.year }
				if (this.filters.search) { params.search = this.filters.search }
				if (this.filters.sort) { params.sort = this.filters.sort }
				if (this.filters.dir) { params.dir = this.filters.dir }
				if (this.filters.favorite) { params.favorite = 1 }
				if (this.filters.watchStatus) { params.watchStatus = this.filters.watchStatus }
				const libraryId = useLibrariesStore().activeLibraryId
				if (libraryId !== null) { params.libraryId = libraryId }

				// Taken before the request: favourites saved meanwhile beat the older answer.
				const favoritesSince = favoriteSaverFor(this).version()
				const response = await api.getSeries(params)
				this.series = favoriteSaverFor(this).reconcile(response.data.series, favoritesSince, libraryId, 'isFavorite')
				this.total = response.data.total
				this.page = response.data.page
				this.totalPages = response.data.totalPages
			} catch (error) {
				console.error('Failed to fetch series:', error)
				showError(t('moviedb', 'Failed to load series. Please try again.'))
			} finally {
				this.loading = false
			}
		},

		/**
		 * Fetches a single series (with progress) by ID.
		 *
		 * @param {number} id - Series ID
		 * @return {Promise<object | null>} The series object or null on error
		 */
		async fetchOne(id) {
			const requestNo = ++latestFetchOne
			this.loading = true
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const response = await api.getSeriesItem(id, libraryId !== null ? libraryId : undefined)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				if (requestNo === latestFetchOne) {
					this.currentSeries = response.data.series
				}
				return response.data.series
			} catch (error) {
				console.error('Failed to fetch series:', error)
				showError(t('moviedb', 'Failed to load series details.'))
				return null
			} finally {
				if (requestNo === latestFetchOne) {
					this.loading = false
				}
			}
		},

		/**
		 * Creates a new series entry from TMDB data (fetches episodes server-side).
		 *
		 * @param {object} seriesData - Series data to create
		 * @param {{silent?: boolean, libraryId?: number | null}} [options] silent: no toasts (the caller reports a summary); libraryId: the library to add to (default: the active one, read when the call starts)
		 * @return {Promise<object | null>} The created series, a duplicate marker, or null
		 */
		async create(seriesData, { silent = false, libraryId = useLibrariesStore().activeLibraryId } = {}) {
			try {
				const payload = libraryId !== null ? { ...seriesData, libraryId } : seriesData
				const response = await api.createSeries(payload)
				if (libraryId === useLibrariesStore().activeLibraryId) {
					this.series.unshift(response.data.series)
					this.total++
				}
				if (!silent) { showSuccess(t('moviedb', 'Series added successfully.')) }
				return response.data.series
			} catch (error) {
				if (error.response?.status === 409 && error.response.data?.existingId) {
					return {
						duplicate: true,
						existingId: error.response.data.existingId,
					}
				}
				if (error.response?.status === 409) {
					// Another request (a second tab) is still importing this show (#147).
					if (!silent) { showError(t('moviedb', 'This show is still being added. Please try again in a moment.')) }
					return null
				}
				console.error('Failed to create series:', error)
				if (!silent) { showError(t('moviedb', 'Failed to add series. Please try again.')) }
				return null
			}
		},

		/**
		 * Flips the favourite flag of a show in the list (#136). The tile updates right
		 * away; saves run one at a time per show and end on the last click, and a failed
		 * save shows the last saved state again (serialFlagSaver). Only the flag is patched
		 * in place: the update response lacks the list fields (last watch, rating) the tile
		 * shows. With the favourites filter on, an unfavourited tile stays until the next
		 * load, so it doesn't vanish under the cursor.
		 *
		 * @param {number} id - Show ID
		 * @return {Promise<boolean>} Whether the show ended on the state clicked last
		 */
		toggleFavorite(id) {
			const item = this.series.find((x) => x.id === id)
			if (!item) { return Promise.resolve(false) }
			const current = Boolean(item.isFavorite)
			return this.setFavorite(id, !current, current)
		},

		/**
		 * Sets the favourite flag of a show in the active library, also one that isn't in
		 * the loaded list (a Dashboard tile). Same ordered saver as the list hearts.
		 *
		 * @param {number} id - Show ID
		 * @param {boolean} wanted - The value clicked
		 * @param {boolean} current - The value shown before the click
		 * @return {Promise<boolean>} Whether the show ended on the state clicked last
		 */
		setFavorite(id, wanted, current) {
			return favoriteSaverFor(this).set(id, Boolean(wanted), Boolean(current), useLibrariesStore().activeLibraryId)
		},

		/**
		 * Calls the listener with every favourite value shown (click, confirmation, rollback),
		 * for views that keep their own copies of the items (the Dashboard rows).
		 *
		 * @param {(id: number, value: boolean, libraryId: number|null) => void} listener - Gets each value
		 * @return {() => void} Stops the calls
		 */
		onFavoriteApplied(listener) {
			return favoriteSaverFor(this).subscribe(listener)
		},

		/**
		 * A marker to take before loading items elsewhere; pass it to reconcileFavorites().
		 *
		 * @return {number}
		 */
		favoriteVersion() {
			return favoriteSaverFor(this).version()
		},

		/**
		 * Puts favourites saved (or still saving) since `since` back on freshly loaded items.
		 *
		 * @param {Array<object>} items - Items from the server
		 * @param {number} since - favoriteVersion() taken before the request
		 * @param {number|null} libraryId - Library of the request
		 * @return {Array<object>} The items, corrected where needed
		 */
		reconcileFavorites(items, since, libraryId) {
			return favoriteSaverFor(this).reconcile(items, since, libraryId, 'isFavorite')
		},

		async update(id, data) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				// The favourite is only ever written by the favourite saver, in line with heart
				// clicks on the same title; the edit PUT never carries it (#136). The form always
				// sends it: only a value that differs from what the title shows is a change.
				const { isFavorite, ...fields } = data
				const itemId = Number(id) // the edit page passes the route's id, a string
				const shown = shownFavorite(this, itemId)
				const payload = libraryId !== null ? { ...fields, libraryId } : fields
				const response = await api.updateSeries(id, payload)
				// Only after the rest was accepted: a rejected edit must change nothing.
				// Heart clicks made meanwhile are newer and win.
				const wanted = Boolean(isFavorite)
				const favorites = favoriteSaverFor(this)
				if (isFavorite !== undefined && wanted !== shown && !favorites.setSince(itemId, favoritesSince, libraryId)) {
					await favorites.set(itemId, wanted, shownFavorite(this, itemId), libraryId) // shows its own error
				}
				const updated = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				const index = this.series.findIndex((s) => s.id === updated.id)
				if (index !== -1) {
					this.series.splice(index, 1, updated)
				}
				if (this.currentSeries?.id === updated.id) {
					this.currentSeries = { ...this.currentSeries, ...updated }
				}
				showSuccess(t('moviedb', 'Series updated successfully.'))
				return updated
			} catch (error) {
				console.error('Failed to update series:', error)
				showError(t('moviedb', 'Failed to update series. Please try again.'))
				return null
			}
		},

		/**
		 * Deletes a series by ID (cascades episodes + watch rows server-side).
		 *
		 * @param {number} id - Series ID
		 * @return {Promise<boolean>} True if deleted successfully
		 */
		async delete(id) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				await api.deleteSeries(id, libraryId !== null ? libraryId : undefined)
				this.series = this.series.filter((s) => s.id !== id)
				this.total--
				showSuccess(t('moviedb', 'Series deleted successfully.'))
				return true
			} catch (error) {
				console.error('Failed to delete series:', error)
				showError(t('moviedb', 'Failed to delete series. Please try again.'))
				return false
			}
		},

		/**
		 * Stores the answer of a mutation as the current series, unless the user has
		 * navigated to another show meanwhile: a late answer for show 5 must not
		 * replace the page of show 6.
		 *
		 * @param {object} series - Series returned by the API
		 */
		applyToCurrent(series) {
			if (!this.currentSeries || this.currentSeries.id === series.id) {
				this.currentSeries = series
			}
		},

		/**
		 * Toggles a single episode's watched flag; refreshes currentSeries with server progress.
		 *
		 * @param {number} id - Series ID
		 * @param {number} episodeId - Episode ID
		 * @param {boolean} watched - Watched state to set (default true)
		 * @param {string} [watchedAt] - Day watched (YYYY-MM-DD); today when marking and omitted
		 * @return {Promise<object | null>} The refreshed series or null on error
		 */
		async markEpisodeWatched(id, episodeId, watched = true, watchedAt = undefined) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const day = watched ? (watchedAt ?? todayLocal()) : undefined
				const response = await api.markEpisodeWatched(id, episodeId, watched, libraryId !== null ? libraryId : undefined, day)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				this.applyToCurrent(response.data.series)
				return response.data.series
			} catch (error) {
				console.error('Failed to mark episode watched:', error)
				showError(t('moviedb', 'Failed to mark episode watched. Please try again.'))
				return null
			}
		},

		/**
		 * Changes the day an already watched episode was watched.
		 *
		 * @param {number} id - Series ID
		 * @param {number} episodeId - Episode ID
		 * @param {string} watchedAt - Day watched (YYYY-MM-DD)
		 * @return {Promise<object | null>} The refreshed series or null on error
		 */
		async setEpisodeWatchedDate(id, episodeId, watchedAt) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const response = await api.setEpisodeWatchedDate(id, episodeId, watchedAt, libraryId !== null ? libraryId : undefined)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				this.applyToCurrent(response.data.series)
				return response.data.series
			} catch (error) {
				if (error?.response?.status === 409) {
					// Someone changed the day meanwhile: show their state, keep the user's input.
					if (error.response.data?.series) {
						this.applyToCurrent(error.response.data.series)
					}
					showError(t('moviedb', 'The watched date was changed by someone else. Please check it and save again.'))
					return null
				}
				console.error('Failed to change the watched date:', error)
				showError(t('moviedb', 'Failed to mark episode watched. Please try again.'))
				return null
			}
		},

		/**
		 * Marks all aired episodes of a season watched/unwatched.
		 *
		 * @param {number} id - Series ID
		 * @param {number} seasonNumber - Season number
		 * @param {boolean} watched - Watched state to set (default true)
		 * @param {string} [watchedAt] - Day watched (YYYY-MM-DD) for the episodes newly marked; today when omitted
		 * @return {Promise<object | null>} The refreshed series or null on error
		 */
		async markSeasonWatched(id, seasonNumber, watched = true, watchedAt = undefined) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const day = watched ? (watchedAt ?? todayLocal()) : undefined
				const response = await api.markSeasonWatched(id, seasonNumber, watched, libraryId !== null ? libraryId : undefined, day)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				this.applyToCurrent(response.data.series)
				showSuccess(watched
					? t('moviedb', 'Season marked as watched.')
					: t('moviedb', 'Season marked as unwatched.'))
				return response.data.series
			} catch (error) {
				console.error('Failed to mark season watched:', error)
				showError(t('moviedb', 'Failed to mark season watched. Please try again.'))
				return null
			}
		},

		/**
		 * Marks all aired episodes of the series watched/unwatched (excludes specials).
		 *
		 * @param {number} id - Series ID
		 * @param {boolean} watched - Watched state to set (default true)
		 * @param {string} [watchedAt] - Day watched (YYYY-MM-DD) for the episodes newly marked; today when omitted
		 * @return {Promise<object | null>} The refreshed series or null on error
		 */
		async markSeriesWatched(id, watched = true, watchedAt = undefined) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const day = watched ? (watchedAt ?? todayLocal()) : undefined
				const response = await api.markSeriesWatched(id, watched, libraryId !== null ? libraryId : undefined, day)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				this.applyToCurrent(response.data.series)
				showSuccess(watched
					? t('moviedb', 'Series marked as watched.')
					: t('moviedb', 'Series marked as unwatched.'))
				return response.data.series
			} catch (error) {
				console.error('Failed to mark series watched:', error)
				showError(t('moviedb', 'Failed to mark series watched. Please try again.'))
				return null
			}
		},

		/**
		 * Updates the series' seasons and episodes from TMDB and tells the user
		 * what changed. Watched flags are never changed by the server.
		 *
		 * @param {number} id - Series ID
		 * @param {string} language - TMDB language (e.g. "de-DE")
		 * @return {Promise<object | null>} { series, result } or null on error
		 */
		async refresh(id, language) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const response = await api.refreshSeries(id, language, libraryId !== null ? libraryId : undefined)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				if (this.currentSeries?.id === id) {
					this.currentSeries = response.data.series
				}
				showSuccess(refreshMessage(response.data.result))
				return response.data
			} catch (error) {
				console.error('Failed to refresh series from TMDB:', error)
				const code = error?.response?.data?.code
				const status = error?.response?.status
				if (code === 'no_api_key') {
					showError(t('moviedb', 'Add a TMDB API key in the settings to update this show.'))
				} else if (code === 'tmdb_busy' || status === 429) {
					showError(t('moviedb', 'TMDB or MovieDB is busy right now. Please try again in a minute.'))
				} else {
					showError(t('moviedb', 'Could not update the show from TMDB. Please try again later.'))
				}
				return null
			}
		},

		/**
		 * Sets or clears "stop watching" for a series. The show stays in the
		 * list but leaves "continue watching".
		 *
		 * @param {number} id - Series ID
		 * @param {boolean} stopped - true to stop watching, false to resume
		 * @param {object} options - Options
		 * @param {boolean} options.toast - Show a success toast (callers with their own undo toast pass false)
		 * @return {Promise<object | null>} The refreshed series or null on error
		 */
		async setStopped(id, stopped = true, { toast = true } = {}) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const favoritesSince = favoriteSaverFor(this).version()
				const response = await api.setSeriesStopped(id, stopped, libraryId !== null ? libraryId : undefined)
				response.data.series = withSavedFavorite(this, response.data.series, favoritesSince, libraryId)
				if (this.currentSeries?.id === id) {
					this.currentSeries = response.data.series
				}
				if (toast) {
					showSuccess(stopped
						? t('moviedb', 'You stopped watching this show.')
						: t('moviedb', 'The show is back in "Continue watching".'))
				}
				return response.data.series
			} catch (error) {
				console.error('Failed to update stop-watching status:', error)
				showError(t('moviedb', 'Failed to update the show. Please try again.'))
				return null
			}
		},

		/**
		 * Resets all filter criteria to their defaults. The status filter is
		 * remembered across visits, so it is kept.
		 */
		resetFilters() {
			this.filters = {
				genre: null,
				year: null,
				search: '',
				sort: 'date_watched',
				dir: 'DESC',
				favorite: false,
				watchStatus: storedWatchStatus(),
			}
			this.page = 1
		},

		/**
		 * Updates filter criteria and refreshes the series list.
		 *
		 * @param {object} filters - New filter values to merge
		 */
		setFilters(filters) {
			if ('watchStatus' in filters) {
				storeWatchStatus(filters.watchStatus)
			}
			this.filters = { ...this.filters, ...filters }
			this.page = 1
			this.fetchAll()
		},

		/**
		 * Changes the current page and refreshes the series list.
		 *
		 * @param {number} page - Page number to navigate to
		 */
		setPage(page) {
			this.page = page
			this.fetchAll()
		},
	},
})
