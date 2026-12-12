/**
 * Picks the TMDB result that belongs to a row of the imported list (#123).
 */

/**
 * @param {string} value a title
 * @return {string} lower case, without accents (Latin) and punctuation, single spaces
 */
export function normalizeTitle(value) {
	return (value || '')
		.normalize('NFD')
		// Accents go from Latin letters only: in other scripts a mark changes the letter
		.replace(/(\p{Script=Latin})\p{M}+/gu, '$1')
		.normalize('NFC')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim()
}

/**
 * @param {object} item a TMDB search result
 * @return {number|null}
 */
export function resultYear(item) {
	const date = item.release_date || item.first_air_date || ''
	const year = Number(date.substring(0, 4))
	return year || null
}

/**
 * @param {{title: string, year: number|null}} row row of the list
 * @param {{mediaType: string, item: object}} candidate a TMDB result with its type
 * @return {{exact: boolean, yearOk: boolean}}
 */
function compare(row, { item }) {
	const wanted = normalizeTitle(row.title)
	const exact = wanted !== '' && [item.title, item.name, item.original_title, item.original_name]
		.some((t) => normalizeTitle(t) === wanted)
	const year = resultYear(item)
	const yearOk = row.year === null || (year !== null && Math.abs(year - row.year) <= 1)
	return { exact, yearOk }
}

/**
 * Ranks the candidates of one row. A match is `confident` when the title is the same
 * and the year fits (or the row has none) and no other candidate of another type
 * qualifies as well (a movie and a show with the same name).
 *
 * @param {{title: string, year: number|null}} row row of the list
 * @param {Array<{mediaType: string, item: object}>} candidates results in TMDB order
 * @return {{best: object|null, alternatives: object[], confident: boolean}} at most 5 alternatives, best first
 */
export function matchRow(row, candidates) {
	const ranked = candidates
		.map((candidate, order) => ({ candidate, order, ...compare(row, candidate) }))
		.sort((a, b) => {
			const score = (r) => (r.exact && r.yearOk ? 3 : 0) + (r.exact ? 2 : 0) + (r.yearOk ? 1 : 0)
			return score(b) - score(a) || a.order - b.order
		})
	if (!ranked.length) {
		return { best: null, alternatives: [], confident: false }
	}
	const good = ranked.filter((r) => r.exact && r.yearOk)
	const ambiguous = new Set(good.map((r) => r.candidate.mediaType)).size > 1
	return {
		best: ranked[0].candidate,
		alternatives: ranked.slice(0, 5).map((r) => r.candidate),
		confident: good.length > 0 && ranked[0] === good[0] && !ambiguous,
	}
}
