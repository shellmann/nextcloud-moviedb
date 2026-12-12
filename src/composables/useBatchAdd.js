import { showError, showSuccess, showWarning } from '@nextcloud/dialogs'
import { LANGUAGE_OPTIONS, MEDIA_TYPE } from '../constants.js'
import api from '../services/api.js'
import { moviePayloadFromDetails, seriesPayloadFromDetails } from '../utils/tmdbPayload.js'

/** At most this many titles are added at the same time: each one is several TMDB calls on the server. */
export const BATCH_CONCURRENCY = 3

/**
 * Adds the given search results one after the other, a few at a time.
 *
 * @param {Array<{mediaType: string, item: object}>} entries ticked search results
 * @param {object} options
 * @param {string} options.language TMDB language for the details
 * @param {string} options.dateWatched watch date, '' for none
 * @param {(data: object) => Promise<object|null>} options.createMovie store action
 * @param {(data: object) => Promise<object|null>} options.createSeries store action
 * @param {(done: number, total: number) => void} [options.onProgress] called after each title
 * @return {Promise<{added: string[], duplicates: string[], failed: string[]}>} titles by outcome
 */
export async function addSelected(entries, options) {
	const result = { added: [], duplicates: [], failed: [] }
	let next = 0
	let done = 0

	const titleOf = ({ item }) => item.title || item.name || ''

	const addOne = async (entry) => {
		try {
			let outcome
			if (entry.mediaType === MEDIA_TYPE.SERIES) {
				const { data } = await api.getTmdbSeriesDetails(entry.item.id, options.language)
				outcome = await options.createSeries({
					...seriesPayloadFromDetails(data.series),
					isFavorite: false,
					language: options.language,
					platformId: null,
					// Like the single form: the TMDB language, when it is one of the known languages
					languageWatched: LANGUAGE_OPTIONS.some((l) => l.id === options.language) ? options.language : null,
					rating: null,
					watchedAt: options.dateWatched || null,
				})
			} else {
				const { data } = await api.getTmdbMovieDetails(entry.item.id, options.language)
				outcome = await options.createMovie(moviePayloadFromDetails(data.movie, options.dateWatched))
			}
			if (outcome?.duplicate) {
				result.duplicates.push(titleOf(entry))
			} else if (outcome) {
				result.added.push(titleOf(entry))
			} else {
				result.failed.push(titleOf(entry))
			}
		} catch (error) {
			console.error('Failed to add title:', error)
			result.failed.push(titleOf(entry))
		}
		done++
		options.onProgress?.(done, entries.length)
	}

	const worker = async () => {
		while (next < entries.length) {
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
 */
export function reportBatchResult(result) {
	if (result.added.length) {
		showSuccess(t('moviedb', '{count} added to your library.', { count: result.added.length }))
	}
	if (result.duplicates.length) {
		showWarning(t('moviedb', 'Already in your library: {titles}', { titles: result.duplicates.join(', ') }))
	}
	if (result.failed.length) {
		showError(t('moviedb', 'Could not add: {titles}', { titles: result.failed.join(', ') }))
	}
}
