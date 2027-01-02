import { showError, showSuccess } from '@nextcloud/dialogs'
import { translate as t } from '@nextcloud/l10n'
import { defineStore } from 'pinia'
import api from '../services/api.js'
import { useLibrariesStore } from './libraries.js'

let latestFetch = 0

/**
 * The order the server uses: latest first, viewings without a date last.
 *
 * @param {Array<object>} watches - Viewings of one movie
 * @return {Array<object>} Sorted copy
 */
function latestFirst(watches) {
	return [...watches].sort((a, b) => (b.watchedAt ?? '').localeCompare(a.watchedAt ?? '') || b.id - a.id)
}

export const useWatchesStore = defineStore('watches', {
	state: () => ({
		/** @type {Array<object>} Watch history for the current movie */
		watches: [],
		/** @type {number|null} Movie ID the watches belong to */
		movieId: null,
		/** @type {boolean} */
		loading: false,
	}),

	actions: {
		async fetchForMovie(movieId) {
			const requestNo = ++latestFetch
			this.loading = true
			if (this.movieId !== movieId) {
				// Never show the history of the previous movie while the next one loads.
				this.watches = []
			}
			this.movieId = movieId
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const response = await api.getWatches(movieId, libraryId !== null ? libraryId : undefined)
				// A slow answer for an earlier movie must not overwrite the newest request.
				if (requestNo === latestFetch) {
					this.watches = response.data.watches
				}
			} catch (error) {
				console.error('Failed to fetch watch history:', error)
				showError(t('moviedb', 'Failed to load watch history.'))
			} finally {
				if (requestNo === latestFetch) {
					this.loading = false
				}
			}
		},

		async create(movieId, data) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const payload = libraryId !== null ? { ...data, libraryId } : data
				const response = await api.createWatch(movieId, payload)
				// Another movie may be open by now: its history must not get this viewing.
				if (String(this.movieId) === String(movieId)) {
					this.watches = latestFirst([response.data.watch, ...this.watches])
				}
				showSuccess(t('moviedb', 'Watch logged successfully.'))
				return response.data.watch
			} catch (error) {
				console.error('Failed to log watch:', error)
				showError(t('moviedb', 'Failed to log watch. Please try again.'))
				return null
			}
		},

		async update(movieId, watchId, data) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				const payload = libraryId !== null ? { ...data, libraryId } : data
				const response = await api.updateWatch(movieId, watchId, payload)
				const updated = response.data.watch
				const index = this.watches.findIndex((w) => w.id === watchId)
				if (index !== -1) {
					this.watches = latestFirst(this.watches.map((w) => w.id === watchId ? updated : w))
				}
				showSuccess(t('moviedb', 'Watch updated successfully.'))
				return updated
			} catch (error) {
				console.error('Failed to update watch:', error)
				showError(t('moviedb', 'Failed to update watch. Please try again.'))
				return null
			}
		},

		async delete(movieId, watchId) {
			try {
				const libraryId = useLibrariesStore().activeLibraryId
				await api.deleteWatch(movieId, watchId, libraryId !== null ? libraryId : undefined)
				this.watches = this.watches.filter((w) => w.id !== watchId)
				showSuccess(t('moviedb', 'Watch entry deleted.'))
				return true
			} catch (error) {
				console.error('Failed to delete watch:', error)
				showError(t('moviedb', 'Failed to delete watch entry. Please try again.'))
				return false
			}
		},
	},
})
