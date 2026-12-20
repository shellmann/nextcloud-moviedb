<template>
	<div class="settings">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Settings') }}</h2>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'TMDB API Configuration') }}</h3>
			<p class="section-description">
				{{ apiKeyDescription }}
				<a href="https://www.themoviedb.org/settings/api" target="_blank">{{ t('moviedb', 'Get your API key here') }}</a>.
			</p>
			<ApiKeyAdminHint />

			<div class="form-group api-key-group">
				<div class="api-key-field">
					<label>{{ t('moviedb', 'TMDB API Key (Read Access Token)') }}</label>
					<div class="api-key-status">
						<span v-if="hasUserApiKey" class="status-indicator status-saved">{{ t('moviedb', 'API key configured') }}</span>
						<span v-else-if="hasInstanceApiKey" class="status-indicator status-saved">{{ t('moviedb', 'Using the instance-wide API key') }}</span>
						<span v-else class="status-indicator status-missing">{{ t('moviedb', 'No API key') }}</span>
					</div>
					<NcTextField
						v-model="tmdbApiKey"
						:type="showApiKey ? 'text' : 'password'"
						:placeholder="hasUserApiKey ? t('moviedb', 'Enter new key to update') : t('moviedb', 'Enter your TMDB API key')" />
				</div>
				<NcButton
					:aria-label="showApiKey ? t('moviedb', 'Hide API key') : t('moviedb', 'Show API key')"
					@click="showApiKey = !showApiKey">
					<template #icon>
						<Eye v-if="!showApiKey" :size="20" />
						<EyeOff v-else :size="20" />
					</template>
				</NcButton>
				<NcButton
					v-if="hasUserApiKey"
					variant="error"
					@click="removeApiKey">
					<template #icon>
						<Delete :size="20" />
					</template>
					{{ t('moviedb', 'Remove API Key') }}
				</NcButton>
			</div>

			<div class="form-group">
				<label>{{ t('moviedb', 'Default TMDB Language') }}</label>
				<NcSelect
					v-model="selectedLanguage"
					:options="languageOptions"
					:aria-label-combobox="t('moviedb', 'Default TMDB Language')"
					:placeholder="t('moviedb', 'Select language')" />
				<p class="hint">
					{{ t('moviedb', 'Language used for fetching movie metadata from TMDB (title, description, genres).') }}
				</p>
				<p class="hint hint-note">
					{{ t('moviedb', 'Note: Movie metadata is stored when you add a movie. Changing this setting only affects newly added movies - existing movies will keep their original language.') }}
				</p>
			</div>

			<div class="form-group">
				<label>{{ t('moviedb', 'Country') }}</label>
				<NcSelect
					v-model="selectedRegion"
					:options="regionOptions"
					:clearable="false"
					:aria-label-combobox="t('moviedb', 'Country')"
					:placeholder="t('moviedb', 'Select country')" />
				<p class="hint">
					{{ t('moviedb', 'Used for streaming offers (Where to watch) and for the release date of films you add to the watchlist. Automatic follows the TMDB language for streaming offers and uses the worldwide release date for films.') }}
				</p>
			</div>

			<NcButton variant="primary" :disabled="saving" @click="saveSettings">
				<template #icon>
					<ContentSave :size="20" />
				</template>
				{{ t('moviedb', 'Save Settings') }}
			</NcButton>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'Dashboard') }}</h3>
			<NcCheckboxRadioSwitch
				:modelValue="showContinueWatching"
				type="switch"
				@update:modelValue="saveDashboardSwitch('showContinueWatching', $event)">
				{{ t('moviedb', 'Show "Continue watching" on the dashboard') }}
			</NcCheckboxRadioSwitch>
			<p class="hint">
				{{ t('moviedb', 'Lists the TV shows you are in the middle of, with the next episode.') }}
			</p>
			<NcCheckboxRadioSwitch
				:modelValue="showComingUp"
				type="switch"
				@update:modelValue="saveDashboardSwitch('showComingUp', $event)">
				{{ t('moviedb', 'Show "Coming up" on the dashboard') }}
			</NcCheckboxRadioSwitch>
			<p class="hint">
				{{ t('moviedb', 'Lists the TV shows you are up to date on whose next episode airs in the next 30 days.') }}
			</p>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'Notifications and calendar') }}</h3>
			<NcCheckboxRadioSwitch
				:modelValue="notifyReleases"
				type="switch"
				@update:modelValue="saveDashboardSwitch('notifyReleases', $event)">
				{{ t('moviedb', 'Notify me when a new episode or a watchlist title is released') }}
			</NcCheckboxRadioSwitch>
			<p class="hint">
				{{ t('moviedb', 'You get a Nextcloud notification for shows you follow and for watchlist titles, in every library you belong to.') }}
			</p>
			<NcCheckboxRadioSwitch
				:modelValue="showCalendar"
				type="switch"
				@update:modelValue="saveDashboardSwitch('showCalendar', $event)">
				{{ t('moviedb', 'Show the "MovieDB – Upcoming" calendar') }}
			</NcCheckboxRadioSwitch>
			<p class="hint">
				{{ t('moviedb', 'A read-only calendar with upcoming episodes and releases, in the Calendar app and on devices that sync your calendars.') }}
			</p>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'Adding titles') }}</h3>
			<NcCheckboxRadioSwitch
				:modelValue="prefillWatchDate"
				type="switch"
				@update:modelValue="saveDashboardSwitch('prefillWatchDate', $event)">
				{{ t('moviedb', 'Fill in today\'s date as the watch date') }}
			</NcCheckboxRadioSwitch>
			<p class="hint">
				{{ t('moviedb', 'When this is off, the date field starts empty when you add a movie or TV show or log a viewing. Useful if you add titles you watched a while ago.') }}
			</p>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'Custom Platforms') }}</h3>
			<p class="section-description">
				{{ t('moviedb', 'Add your own streaming platforms or sources.') }}
			</p>

			<div class="platform-list">
				<div
					v-for="platform in customPlatforms"
					:key="platform.id"
					class="platform-item">
					<span>{{ platform.name }}</span>
					<NcButton
						variant="error"
						:aria-label="t('moviedb', 'Delete platform {name}', { name: platform.name })"
						@click="deletePlatform(platform.id)">
						<template #icon>
							<Delete :size="20" />
						</template>
					</NcButton>
				</div>
			</div>

			<div class="add-platform">
				<NcTextField
					v-model="newPlatformName"
					:placeholder="t('moviedb', 'Platform name')" />
				<NcButton :disabled="!newPlatformName" @click="addPlatform">
					<template #icon>
						<Plus :size="20" />
					</template>
					{{ t('moviedb', 'Add Platform') }}
				</NcButton>
			</div>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'Import / Export') }}</h3>
			<p class="section-description">
				{{ t('moviedb', 'Export the active library as a JSON file to back it up or move it to another Nextcloud instance. The file contains your ratings and reviews, but not your TMDB API key.') }}
			</p>
			<NcButton :disabled="exporting" @click="exportLibrary">
				<template #icon>
					<Download :size="20" />
				</template>
				{{ t('moviedb', 'Export library') }}
			</NcButton>

			<p class="section-description import-description">
				{{ t('moviedb', 'Import a file that was exported from MovieDB into the active library. Titles that are already in the library are skipped.') }}
			</p>
			<NcButton :disabled="importing || !canEdit" @click="chooseImportFile">
				<template #icon>
					<Upload :size="20" />
				</template>
				{{ importing ? t('moviedb', 'Importing…') : t('moviedb', 'Import library') }}
			</NcButton>
			<p v-if="!canEdit" class="section-description">
				{{ t('moviedb', 'You need edit permission for this library to import.') }}
			</p>
			<input
				ref="importInput"
				type="file"
				accept=".json,application/json"
				class="import-input"
				@change="onImportFileChosen">

			<p class="section-description import-description">
				{{ t('moviedb', 'Have a list of movies and TV shows from somewhere else? Import it as a CSV or text file, check the matches and add them in one go.') }}
			</p>
			<NcButton :disabled="!canEdit" @click="$router.push({ name: 'import-list' })">
				<template #icon>
					<Upload :size="20" />
				</template>
				{{ t('moviedb', 'Import a list of titles') }}
			</NcButton>
		</div>

		<div class="settings-section">
			<h3>{{ t('moviedb', 'About') }}</h3>
			<p class="app-version">
				MovieDB v{{ appVersion }}
			</p>
			<p class="about-links">
				<a :href="repoUrl" target="_blank" rel="noopener noreferrer">{{ t('moviedb', 'Source code') }}</a>
				<a :href="repoUrl + '/issues'" target="_blank" rel="noopener noreferrer">{{ t('moviedb', 'Report an issue') }}</a>
				<a href="https://apps.nextcloud.com/apps/moviedb" target="_blank" rel="noopener noreferrer">{{ t('moviedb', 'App Store') }}</a>
				<a :href="repoUrl + '/blob/main/LICENSE'" target="_blank" rel="noopener noreferrer">{{ t('moviedb', 'License') }} (AGPL-3.0-or-later)</a>
			</p>
			<p class="section-description rate-app">
				{{ t('moviedb', 'Enjoying MovieDB?') }}
				<a href="https://apps.nextcloud.com/apps/moviedb" target="_blank" rel="noopener noreferrer">{{ t('moviedb', 'Rate it in the Nextcloud App Store') }}</a>
			</p>
			<a
				href="https://www.themoviedb.org/"
				target="_blank"
				rel="noopener noreferrer"
				class="tmdb-logo-link">
				<img :src="tmdbLogoUrl" alt="The Movie Database (TMDB)" class="tmdb-logo">
			</a>
			<p class="section-description tmdb-notice">
				{{ t('moviedb', 'This application uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.') }}
			</p>
		</div>

		<!-- Delete Platform Confirmation Dialog -->
		<NcDialog
			:open="showDeletePlatformDialog"
			:name="t('moviedb', 'Delete Platform')"
			@update:open="showDeletePlatformDialog = $event">
			<p>{{ t('moviedb', 'Delete this platform?') }}</p>
			<template #actions>
				<NcButton @click="showDeletePlatformDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="error" @click="confirmDeletePlatform">
					{{ t('moviedb', 'Delete') }}
				</NcButton>
			</template>
		</NcDialog>

		<!-- Remove API Key Confirmation Dialog -->
		<NcDialog
			:open="showRemoveApiKeyDialog"
			:name="t('moviedb', 'Remove API Key')"
			@update:open="showRemoveApiKeyDialog = $event">
			<p>{{ t('moviedb', 'Remove API key?') }}</p>
			<template #actions>
				<NcButton @click="showRemoveApiKeyDialog = false">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="error" @click="confirmRemoveApiKey">
					{{ t('moviedb', 'Remove') }}
				</NcButton>
			</template>
		</NcDialog>

		<!-- Import Confirmation Dialog -->
		<NcDialog
			:open="showImportDialog"
			:name="t('moviedb', 'Import into {library}?', { library: activeLibraryName })"
			@update:open="onImportDialogToggle">
			<div v-if="importSummary" class="import-dialog">
				<p v-if="importSource" class="import-source">
					{{ importSource }}
				</p>
				<p>{{ t('moviedb', 'This file contains:') }}</p>
				<ul class="import-counts">
					<li>{{ t('moviedb', 'Movies: {count}', { count: importSummary.movies }) }}</li>
					<li>{{ t('moviedb', 'TV shows: {count}, episodes: {episodes}', { count: importSummary.series, episodes: importSummary.episodes }) }}</li>
					<li>{{ t('moviedb', 'Watchlist items: {count}', { count: importSummary.watchlist }) }}</li>
				</ul>
				<p>{{ t('moviedb', 'Titles that already exist in this library are skipped. The import cannot be undone automatically.') }}</p>
				<p v-if="isSharedLibrary" class="import-warning">
					{{ t('moviedb', 'This library may be shared: other members will see the imported items.') }}
				</p>
				<p class="hint">
					{{ t('moviedb', 'Only import files that you exported from MovieDB yourself.') }}
				</p>
			</div>
			<template #actions>
				<NcButton @click="cancelImport">
					{{ t('moviedb', 'Cancel') }}
				</NcButton>
				<NcButton variant="primary" :disabled="importing" @click="confirmImport">
					{{ t('moviedb', 'Import') }}
				</NcButton>
			</template>
		</NcDialog>

		<!-- Import Result Dialog -->
		<NcDialog
			:open="importResult !== null"
			:name="t('moviedb', 'Import finished')"
			@update:open="importResult = null">
			<div v-if="importResult" class="import-dialog">
				<p>{{ t('moviedb', 'Imported:') }}</p>
				<ul class="import-counts">
					<li>{{ t('moviedb', 'Movies: {count}', { count: importResult.imported.movies }) }}</li>
					<li>{{ t('moviedb', 'TV shows: {count}, episodes: {episodes}', { count: importResult.imported.series, episodes: importResult.imported.episodes }) }}</li>
					<li>{{ t('moviedb', 'Watchlist items: {count}', { count: importResult.imported.watchlist }) }}</li>
					<li>{{ t('moviedb', 'Watches: {count}', { count: importResult.imported.watches }) }}</li>
				</ul>
				<p v-if="skippedCount > 0">
					{{ t('moviedb', 'Skipped (already in the library): {count}', { count: skippedCount }) }}
				</p>
				<p v-if="invalidCount > 0">
					{{ t('moviedb', 'Ignored invalid entries: {count}', { count: invalidCount }) }}
				</p>
			</div>
			<template #actions>
				<NcButton variant="primary" @click="importResult = null">
					{{ t('moviedb', 'Close') }}
				</NcButton>
			</template>
		</NcDialog>
	</div>
</template>

<script>
import { showError, showSuccess } from '@nextcloud/dialogs'
import { translate as t } from '@nextcloud/l10n'
import { imagePath } from '@nextcloud/router'
import { NcButton, NcCheckboxRadioSwitch, NcDialog, NcSelect, NcTextField } from '@nextcloud/vue'
import ContentSave from 'vue-material-design-icons/ContentSave.vue'
import Delete from 'vue-material-design-icons/Delete.vue'
import Download from 'vue-material-design-icons/Download.vue'
import Eye from 'vue-material-design-icons/Eye.vue'
import EyeOff from 'vue-material-design-icons/EyeOff.vue'
import Plus from 'vue-material-design-icons/Plus.vue'
import Upload from 'vue-material-design-icons/Upload.vue'
import ApiKeyAdminHint from '../components/ApiKeyAdminHint.vue'
import { getRegionOptions, getTmdbLanguageOptions } from '../constants.js'
import api from '../services/api.js'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { usePlatformsStore } from '../stores/platforms.js'
import { useSeriesStore } from '../stores/series.js'
import { useSettingsStore } from '../stores/settings.js'
import { useWatchlistStore } from '../stores/watchlist.js'
import { downloadBlob, filenameFromDisposition, LibraryFileError, MAX_FILE_SIZE, summarizeExport } from '../utils/libraryFile.js'
import { tmdbApiKeyErrorMessage } from '../utils/tmdbApiKey.js'

export default {
	name: 'Settings',
	components: {
		NcCheckboxRadioSwitch,
		ApiKeyAdminHint,
		NcTextField,
		NcSelect,
		NcButton,
		NcDialog,
		Eye,
		EyeOff,
		ContentSave,
		Delete,
		Download,
		Plus,
		Upload,
	},

	setup() {
		const settingsStore = useSettingsStore()
		const platformsStore = usePlatformsStore()
		const librariesStore = useLibrariesStore()
		const moviesStore = useMoviesStore()
		const seriesStore = useSeriesStore()
		const watchlistStore = useWatchlistStore()
		return { settingsStore, platformsStore, librariesStore, moviesStore, seriesStore, watchlistStore }
	},

	data() {
		return {
			switchRequests: {},
			tmdbApiKey: '',
			showApiKey: false,
			repoUrl: 'https://github.com/shellmann/nextcloud-moviedb',
			selectedLanguage: null,
			languageOptions: getTmdbLanguageOptions(),
			selectedRegion: null,
			regionOptions: getRegionOptions(),
			newPlatformName: '',
			saving: false,
			showContinueWatching: this.settingsStore.showContinueWatching,
			showComingUp: this.settingsStore.showComingUp,
			notifyReleases: this.settingsStore.notifyReleases,
			showCalendar: this.settingsStore.showCalendar,
			prefillWatchDate: this.settingsStore.prefillWatchDate,
			showDeletePlatformDialog: false,
			showRemoveApiKeyDialog: false,
			pendingDeletePlatformId: null,
			exporting: false,
			importing: false,
			importFile: null,
			importSummary: null,
			showImportDialog: false,
			importResult: null,
		}
	},

	computed: {
		appVersion() {
			// eslint-disable-next-line no-undef
			return typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown'
		},

		customPlatforms() {
			return this.platformsStore.customPlatforms
		},

		tmdbLogoUrl() {
			return imagePath('moviedb', 'tmdb-logo.svg')
		},

		hasUserApiKey() {
			return this.settingsStore.hasUserApiKey
		},

		hasInstanceApiKey() {
			return this.settingsStore.hasInstanceApiKey
		},

		apiKeyDescription() {
			if (!this.hasInstanceApiKey) {
				return t('moviedb', 'To search for movies and fetch metadata, you need a free TMDB API key.')
			}
			// Admins set up the instance-wide key themselves, so don't refer to "your administrator"
			return this.settingsStore.isAdmin
				? t('moviedb', 'A TMDB API key for all users is set up on this instance. You only need your own key if you want to use a different one.')
				: t('moviedb', 'Your administrator has set up a TMDB API key for everyone. You only need your own key if you want to use a different one.')
		},

		importSource() {
			const summary = this.importSummary
			if (!summary?.libraryName) { return '' }
			if (!summary.exportedAt) {
				return t('moviedb', 'Exported from {library}', { library: summary.libraryName })
			}
			const date = summary.exportedAt.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })
			return t('moviedb', 'Exported from {library} on {date}', { library: summary.libraryName, date })
		},

		canEdit() {
			return this.librariesStore.activeCanEdit
		},

		activeLibraryName() {
			return this.librariesStore.activeLibrary?.name ?? ''
		},

		isSharedLibrary() {
			const lib = this.librariesStore.activeLibrary
			return lib !== null && !lib.isPersonal
		},

		skippedCount() {
			const skipped = this.importResult?.skippedDuplicates ?? {}
			return Object.values(skipped).reduce((sum, n) => sum + n, 0)
		},

		invalidCount() {
			const invalid = this.importResult?.invalid ?? {}
			return Object.values(invalid).reduce((sum, n) => sum + n, 0)
		},
	},

	mounted() {
		// Set initial language from store
		const defaultLang = this.settingsStore.defaultLanguage
		this.selectedLanguage = this.languageOptions.find((l) => l.id === defaultLang) || this.languageOptions[0]
		this.selectedRegion = this.regionOptions.find((r) => r.id === this.settingsStore.defaultRegion) || this.regionOptions[0]
	},

	methods: {
		async saveSettings() {
			this.saving = true
			try {
				await this.settingsStore.update({
					tmdbApiKey: this.tmdbApiKey || undefined,
					defaultLanguage: this.selectedLanguage?.id,
					defaultRegion: this.selectedRegion?.id ?? '',
				})
				showSuccess(t('moviedb', 'Settings saved successfully.'))
				this.tmdbApiKey = '' // Clear the field after save
			} catch (error) {
				showError(tmdbApiKeyErrorMessage(error) ?? t('moviedb', 'Failed to save settings. Please try again.'))
			} finally {
				this.saving = false
			}
		},

		/**
		 * Saves a switch right away; on failure it flips back. The switch is not disabled while
		 * saving: a disabled input drops keyboard focus.
		 *
		 * @param {'showContinueWatching'|'showComingUp'|'notifyReleases'|'showCalendar'|'prefillWatchDate'} field - Setting to change
		 * @param {boolean} value - New switch state
		 */
		async saveDashboardSwitch(field, value) {
			const previous = this[field]
			this[field] = value
			// Rapid toggling sends overlapping requests: only the newest one may flip the
			// switch back, an older failure must not undo a later toggle.
			const requestNo = (this.switchRequests[field] = (this.switchRequests[field] ?? 0) + 1)
			try {
				await this.settingsStore.update({ [field]: value })
				showSuccess(t('moviedb', 'Settings saved successfully.'))
			} catch (error) {
				console.error('Failed to save dashboard setting:', error)
				if (requestNo === this.switchRequests[field]) {
					this[field] = previous
				}
				showError(t('moviedb', 'Failed to save settings. Please try again.'))
			}
		},

		async addPlatform() {
			if (!this.newPlatformName) { return }

			try {
				await this.platformsStore.create({
					name: this.newPlatformName,
				})
				showSuccess(t('moviedb', 'Platform created successfully.'))
				this.newPlatformName = ''
			} catch {
				showError(t('moviedb', 'Failed to create platform. Please try again.'))
			}
		},

		async deletePlatform(id) {
			this.pendingDeletePlatformId = id
			this.showDeletePlatformDialog = true
		},

		async confirmDeletePlatform() {
			try {
				await this.platformsStore.delete(this.pendingDeletePlatformId)
				showSuccess(t('moviedb', 'Platform deleted successfully.'))
			} catch {
				showError(t('moviedb', 'Failed to delete platform. Please try again.'))
			} finally {
				this.showDeletePlatformDialog = false
				this.pendingDeletePlatformId = null
			}
		},

		async exportLibrary() {
			this.exporting = true
			try {
				const libraryId = this.librariesStore.activeLibraryId
				const response = await api.exportLibrary(libraryId !== null ? libraryId : undefined)
				downloadBlob(response.data, filenameFromDisposition(response.headers?.['content-disposition']))
				showSuccess(t('moviedb', 'Library exported.'))
			} catch {
				showError(t('moviedb', 'Failed to export the library. Please try again.'))
			} finally {
				this.exporting = false
			}
		},

		chooseImportFile() {
			this.$refs.importInput.click()
		},

		async onImportFileChosen(event) {
			const input = event.target
			const file = input.files?.[0]
			// Reset so choosing the same file again still fires change.
			input.value = ''
			if (!file) { return }

			// Check the size first: reading a huge file into memory could freeze
			// the tab before the server gets a chance to refuse it.
			if (file.size > MAX_FILE_SIZE) {
				showError(t('moviedb', 'The file is too large.'))
				return
			}

			try {
				this.importSummary = summarizeExport(JSON.parse(await file.text()))
				this.importFile = file
				this.showImportDialog = true
			} catch (error) {
				if (error instanceof LibraryFileError && error.code === 'newerVersion') {
					showError(t('moviedb', 'This file was created by a newer version of MovieDB. Please update the app first.'))
				} else {
					showError(t('moviedb', 'This is not a MovieDB export file.'))
				}
			}
		},

		onImportDialogToggle(open) {
			if (!open) { this.cancelImport() }
		},

		cancelImport() {
			this.showImportDialog = false
			this.importFile = null
			this.importSummary = null
		},

		async confirmImport() {
			if (!this.importFile) { return }
			this.importing = true
			try {
				const libraryId = this.librariesStore.activeLibraryId
				const response = await api.importLibrary(this.importFile, libraryId !== null ? libraryId : undefined)
				this.importResult = response.data
				await this.refreshAfterImport()
			} catch (error) {
				const status = error.response?.status
				if (status === 413) {
					showError(t('moviedb', 'The file is too large.'))
				} else if (status === 429) {
					showError(t('moviedb', 'Too many imports. Please try again later.'))
				} else if (status === 400) {
					showError(t('moviedb', 'The file is not a valid MovieDB export.'))
				} else {
					showError(t('moviedb', 'The import failed. Nothing was changed.'))
				}
			} finally {
				this.importing = false
				this.cancelImport()
			}
		},

		async refreshAfterImport() {
			this.moviesStore.resetFilters()
			this.seriesStore.resetFilters()
			this.watchlistStore.resetFilters()
			await Promise.all([
				this.moviesStore.fetchAll(),
				this.seriesStore.fetchAll(),
				this.watchlistStore.fetchAll(),
				this.platformsStore.fetchAll(),
			])
		},

		async removeApiKey() {
			this.showRemoveApiKeyDialog = true
		},

		async confirmRemoveApiKey() {
			try {
				await this.settingsStore.update({ tmdbApiKey: '' })
				showSuccess(t('moviedb', 'API key removed successfully.'))
			} catch {
				showError(t('moviedb', 'Failed to remove API key. Please try again.'))
			} finally {
				this.showRemoveApiKeyDialog = false
			}
		},
	},
}
</script>

<style lang="scss" scoped>
.settings {
    padding: 20px;
    max-width: 700px;
    margin: 0 auto;
}

.page-header {
    margin-bottom: 20px;

    h2 {
        margin: 0;
        font-size: 24px;
    }
}

.settings-section {
    background: var(--color-background-dark);
    border-radius: 8px;
    padding: 20px;
    margin-bottom: 20px;

    h3 {
        margin: 0 0 8px;
    }

    .section-description {
        color: var(--color-text-maxcontrast);
        margin-bottom: 16px;

        // The primary link colour is 4.4:1 on the dark section background (needs 4.5:1),
        // so these in-text links use the main text colour and are told apart by the underline.
        a {
            color: var(--color-main-text);
            text-decoration: underline;
        }
    }

    // Hint about the key for all users, between the description and the key field
    .api-key-admin-hint {
        margin: -8px 0 16px;
    }
}

.form-group {
    margin-bottom: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;

    &.api-key-group {
        flex-direction: row;
        align-items: flex-end;
        flex-wrap: wrap;
    }

    label {
        display: block;
        font-weight: bold;
    }

    // NcSelect has a 260px minimum width, which overflows a 320px screen (WCAG reflow)
    :deep(.v-select.select) {
        min-width: 0;
        max-width: 100%;
    }

    .hint {
        font-size: 12px;
        color: var(--color-text-maxcontrast);
        margin: 4px 0 0;

        &.hint-note {
            color: var(--color-main-text);
            font-style: italic;
            padding: 8px;
            background: var(--color-background-darker);
            border-radius: 4px;
            margin-top: 8px;
        }
    }
}

.platform-list {
    margin-bottom: 16px;
}

.platform-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background: var(--color-background-darker);
    border-radius: 4px;
    margin-bottom: 8px;
}

.add-platform {
    display: flex;
    gap: 8px;

    .button-vue {
        flex-shrink: 0;
    }
}

.api-key-field {
    flex: 1;
    min-width: 200px;
}

.api-key-status {
    margin-bottom: 8px;
}

.status-indicator {
    display: inline-block;
    padding: 4px 8px;
    border-radius: 4px;
    font-size: 12px;
    font-weight: bold;
}

// Each *-text color is the readable text color for its background, in
// light and dark theme alike
.status-saved {
    background: var(--color-success);
    color: var(--color-success-text);
    font-weight: bold;
}

.status-missing {
    background: var(--color-warning);
    color: var(--color-warning-text);
    font-weight: bold;
}

.tmdb-logo-link {
    display: inline-block;
    margin: 8px 0 12px;
}

.tmdb-logo {
    display: block;
    height: 14px;
    width: auto;
}

.settings-section .section-description.tmdb-notice {
    margin-bottom: 0;
}

.app-version {
    color: var(--color-text-maxcontrast);
    font-size: 13px;
    margin-bottom: 8px;
}

.about-links {
    display: flex;
    flex-wrap: wrap;
    gap: 4px 16px;
    margin-bottom: 16px;
}
.import-description {
    margin-top: 20px;
}

.import-input {
    display: none;
}

.import-dialog {
    padding: 0 8px 8px;

    .import-source {
        color: var(--color-text-maxcontrast);
    }

    .import-counts {
        margin: 4px 0 12px 20px;
        list-style: disc;
    }

    .import-warning {
        font-weight: bold;
    }

    .hint {
        font-size: 12px;
        color: var(--color-text-maxcontrast);
    }
}
</style>
