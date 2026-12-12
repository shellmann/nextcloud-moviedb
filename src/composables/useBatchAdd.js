import { showError, showSuccess, showWarning } from '@nextcloud/dialogs'
import { translate as t } from '@nextcloud/l10n'
import { LANGUAGE_OPTIONS, MEDIA_TYPE } from '../constants.js'
import api from '../services/api.js'
import { moviePayloadFromDetails, seriesPayloadFromDetails } from '../utils/tmdbPayload.js'

/** At most this many titles are added at the same time: each one is several TMDB calls on the server. */
export const BATCH_CONCURRENCY = 3

/**
 * Adds the given search results one after the other, a few at a time.
 *
 * @param {Array<{mediaType: string, item: object, dateWatched?: string}>} entries ticked search results; an own `dateWatched` ('' for none) wins over the option
 * @param {object} options
 * @param {string} options.language TMDB language for the details
 * @param {string} options.dateWatched watch date, '' for none
 * @param {(data: object) => Promise<object|null>} options.createMovie store action (add to the library snapshotted at the start)
 * @param {(data: object) => Promise<object|null>} options.createSeries store action
 * @param {(done: number, total: number) => void} [options.onProgress] called after each title
 * @param {() => boolean} [options.shouldStop] true stops starting new titles (the page was left)
 * @return {Promise<{added: string[], duplicates: string[], failed: string[], failedEntries: object[]}>} titles by outcome
 */
export async function addSelected(entries, options) {
	return runBatch(entries, options, async (entry) => {
		if (entry.mediaType === MEDIA_TYPE.SERIES) {
			const { data } = await api.getTmdbSeriesDetails(entry.item.id, options.language)
			return options.createSeries({
				...seriesPayloadFromDetails(data.series),
				isFavorite: false,
				language: options.language,
				platformId: null,
				// Like the single form: the TMDB language, when it is one of the known languages
				languageWatched: LANGUAGE_OPTIONS.some((l) => l.id === options.language) ? options.language : null,
				rating: null,
				watchedAt: (entry.dateWatched ?? options.dateWatched) || null,
			})
		}
		const { data } = await api.getTmdbMovieDetails(entry.item.id, options.language)
		return options.createMovie(moviePayloadFromDetails(data.movie, entry.dateWatched ?? options.dateWatched))
	})
}

/**
 * Puts the given search results on the watchlist. Movies come straight from the
 * search result; shows get their details first (a usable first-air year), like
 * the single form.
 *
 * @param {Array<{mediaType: string, item: object}>} entries ticked search results
 * @param {object} options
 * @param {string} options.language TMDB language for the show details
 * @param {(data: object) => Promise<object|null>} options.create watchlist store action
 * @param {(done: number, total: number) => void} [options.onProgress] called after each title
 * @param {() => boolean} [options.shouldStop] true stops starting new titles (the page was left)
 * @return {Promise<{added: string[], duplicates: string[], failed: string[], failedEntries: object[]}>} titles by outcome
 */
export async function addSelectedToWatchlist(entries, options) {
	return runBatch(entries, options, async (entry) => {
		const base = { notes: '', priority: 0, mediaType: entry.mediaType }
		if (entry.mediaType === MEDIA_TYPE.SERIES) {
			const { data } = await api.getTmdbSeriesDetails(entry.item.id, options.language)
			const d = data.series
			return options.create({
				...base,
				tmdbId: d.id,
				title: d.name,
				posterPath: d.poster_path,
				overview: d.overview,
				releaseDate: d.first_air_date,
				genreIds: d.genres?.map((g) => g.id) || [],
			})
		}
		const m = entry.item
		return options.create({
			...base,
			tmdbId: m.id,
			title: m.title,
			posterPath: m.poster_path,
			overview: m.overview,
			releaseDate: m.release_date,
			genreIds: m.genre_ids || [],
		})
	})
}

/**
 * Runs `handler` for every entry, at most BATCH_CONCURRENCY at a time, and sorts
 * the outcomes: a falsy result or an exception is a failure, `{duplicate: true}` a duplicate.
 *
 * @param {Array<{mediaType: string, item: object}>} entries ticked search results
 * @param {object} options
 * @param {(done: number, total: number) => void} [options.onProgress] called after each title
 * @param {() => boolean} [options.shouldStop] checked before each title: true stops starting new ones (the page was left)
 * @param {(entry: object) => Promise<object|null>} handler adds one title
 * @return {Promise<{added: string[], duplicates: string[], failed: string[], failedEntries: object[]}>} titles by outcome; failedEntries are the entries that failed
 */
async function runBatch(entries, { onProgress, shouldStop }, handler) {
	const result = { added: [], duplicates: [], failed: [], failedEntries: [] }
	let next = 0
	let done = 0

	const titleOf = ({ item }) => item.title || item.name || ''

	const addOne = async (entry) => {
		try {
			const outcome = await handler(entry)
			if (outcome?.duplicate) {
				result.duplicates.push(titleOf(entry))
			} else if (outcome) {
				result.added.push(titleOf(entry))
			} else {
				result.failed.push(titleOf(entry))
				result.failedEntries.push(entry)
			}
		} catch (error) {
			console.error('Failed to add title:', error)
			result.failed.push(titleOf(entry))
			result.failedEntries.push(entry)
		}
		done++
		onProgress?.(done, entries.length)
	}

	const worker = async () => {
		while (next < entries.length && !shouldStop?.()) {
			await addOne(entries[next++])
		}
	}
	await Promise.all(Array.from({ length: Math.min(BATCH_CONCURRENCY, entries.length) }, worker))
	return result
}

/**
 * One toast per outcome instead of one per title.
 *
 * @param {{added: string[], duplicates: string[], failed: string[]}} result from addSelected
 * @param {string | null} [otherLibraryName] set when the active library was switched while the batch ran: the name of the library the titles went to
 */
export function reportBatchResult(result, otherLibraryName = null) {
	if (result.added.length) {
		showSuccess(t('moviedb', '{count} added.', { count: result.added.length }))
	}
	if (result.added.length && otherLibraryName !== null) {
		showWarning(t('moviedb', 'The titles were added to the library "{name}", not to the one you switched to.', { name: otherLibraryName }))
	}
	if (result.duplicates.length) {
		showWarning(t('moviedb', 'Already there: {titles}', { titles: result.duplicates.join(', ') }))
	}
	if (result.failed.length) {
		showError(t('moviedb', 'Could not add: {titles}', { titles: result.failed.join(', ') }))
	}
}
