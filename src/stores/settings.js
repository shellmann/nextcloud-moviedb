import { showError } from '@nextcloud/dialogs'
import { loadState } from '@nextcloud/initial-state'
import { translate as t } from '@nextcloud/l10n'
import { defineStore } from 'pinia'
import api from '../services/api.js'
import { todayLocal } from '../utils/formatters.js'

/**
 * Picks the store fields from a settings payload (GET /api/settings or the
 * initial state sent with the page), with defaults for missing fields.
 *
 * @param {object} data - Settings payload from the server
 * @return {object} Store state fields
 */
function fromServer(data) {
	return {
		/** @type {boolean} Whether any TMDB key is usable (personal or instance-wide) */
		hasApiKey: Boolean(data.hasApiKey),
		/** @type {boolean} Whether the user has set a personal key */
		hasUserApiKey: Boolean(data.hasUserApiKey),
		/** @type {boolean} Whether an admin has set an instance-wide key */
		hasInstanceApiKey: Boolean(data.hasInstanceApiKey),
		/** @type {boolean} Whether the user is a Nextcloud admin */
		isAdmin: Boolean(data.isAdmin),
		/** @type {string} Default language for TMDB metadata (BCP 47 format) */
		defaultLanguage: data.defaultLanguage || 'de-DE',
		/** @type {string} Country (ISO 3166-1) for streaming offers and film release dates; '' = follows the language */
		defaultRegion: data.defaultRegion || '',
		/** @type {string} Application UI language preference ('auto' or locale code) */
		appLanguage: data.appLanguage || 'auto',
		/** @type {boolean} Whether the dashboard shows the "continue watching" row (on unless switched off) */
		showContinueWatching: data.showContinueWatching !== false,
		/** @type {boolean} Whether the dashboard shows the "coming up" row (on unless switched off) */
		showComingUp: data.showComingUp !== false,
		/** @type {boolean} Whether new episodes and releases are announced as Nextcloud notifications (on unless switched off) */
		notifyReleases: data.notifyReleases !== false,
		/** @type {boolean} Whether the "MovieDB – Upcoming" calendar is shown in the Calendar app (on unless switched off) */
		showCalendar: data.showCalendar !== false,
		/** @type {boolean} Whether new viewings start with today's date (on unless switched off) */
		prefillWatchDate: data.prefillWatchDate !== false,
	}
}

/**
 * Settings store - Manages user application settings.
 * Handles TMDB API key configuration and language preferences.
 */
let writeQueue = Promise.resolve()

export const useSettingsStore = defineStore('settings', {
	// Starts from the settings sent with the page, so views know right away
	// whether a TMDB key is set (no "key required" flash while loading).
	state: () => ({
		...fromServer(loadState('moviedb', 'settings', {})),
		/** @type {boolean} Whether a fetch operation is in progress */
		loading: false,
	}),

	actions: {
		/**
		 * The date a new viewing starts with: today, or empty when the user
		 * switched prefilling off (#137). An action, not a getter, so it is
		 * never cached across midnight.
		 *
		 * @return {string} Y-m-d date or ''
		 */
		defaultWatchDate() {
			return this.prefillWatchDate ? todayLocal() : ''
		},

		/**
		 * Fetches current settings from the API.
		 *
		 * @return {Promise<void>}
		 */
		async fetch() {
			this.loading = true
			try {
				const response = await api.getSettings()
				this.$patch(fromServer(response.data))
			} catch (error) {
				console.error('Failed to fetch settings:', error)
				showError(t('moviedb', 'Failed to load settings.'))
			} finally {
				this.loading = false
			}
		},

		/**
		 * Updates user settings. Callers show the success/error message,
		 * so they can word it for the action (save vs. remove key).
		 *
		 * @param {object} data - Settings to update
		 * @param {string} [data.tmdbApiKey] - TMDB API key
		 * @param {string} [data.defaultLanguage] - Default TMDB language
		 * @param {string} [data.defaultRegion] - Country code, or '' for automatic
		 * @param {string} [data.appLanguage] - App UI language
		 * @return {Promise<void>}
		 * @throws {Error} When the API request fails
		 */
		async update(data) {
			// One write at a time, in the order the user made them: overlapping requests could
			// finish out of order on the server and leave an old value behind.
			const run = writeQueue.catch(() => {}).then(async () => {
				await api.updateSettings(data)
				await this.fetch()
			})
			writeQueue = run
			return run
		},
	},
})
