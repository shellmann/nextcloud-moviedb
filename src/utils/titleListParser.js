/**
 * Reads a list of titles for the list import (#123): a CSV with a header row
 * (columns title, year, type, watched) or plain text with one title per line.
 * Runs in the browser; nothing of the file goes to the server.
 */

/** More rows than this are ignored: every row is a TMDB search. */
export const MAX_IMPORT_ROWS = 500

const TITLE_HEADERS = ['title', 'name', 'titel']
const YEAR_HEADERS = ['year', 'jahr', 'release_year']
const TYPE_HEADERS = ['type', 'media_type', 'typ', 'kind']
const WATCHED_HEADERS = ['watched', 'watched_at', 'date_watched', 'date', 'gesehen', 'datum']

/**
 * @param {string} value cell from a "type" column
 * @return {'movie'|'series'|null}
 */
function normalizeType(value) {
	const v = value.trim().toLowerCase()
	if (['movie', 'movies', 'film', 'films', 'm'].includes(v)) { return 'movie' }
	if (['tv', 'show', 'shows', 'series', 'serie', 'serien', 'tv show', 'tv series', 'tvshow', 's'].includes(v)) { return 'series' }
	return null
}

/**
 * @param {string} value a date cell: 2024-05-17 (also with a time) or 17.05.2024
 * @return {string|null} YYYY-MM-DD or null
 */
function normalizeDate(value) {
	const v = value.trim()
	let y
	let m
	let d
	let match = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T\s].*)?$/.exec(v)
	if (match) {
		[, y, m, d] = match
	} else if ((match = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(v))) {
		[, d, m, y] = match
	} else {
		return null
	}
	const date = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d)))
	if (date.getUTCFullYear() !== Number(y) || date.getUTCMonth() !== Number(m) - 1 || date.getUTCDate() !== Number(d)) {
		return null
	}
	return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}

/**
 * @param {string} value a year cell
 * @return {number|null}
 */
function normalizeYear(value) {
	const match = /^\s*(\d{4})\s*$/.exec(value)
	if (!match) { return null }
	const year = Number(match[1])
	return year >= 1870 && year <= 2200 ? year : null
}

/**
 * Splits one line into cells; a quoted cell may hold the delimiter and "" for a quote.
 *
 * @param {string} line the line
 * @param {string} delimiter one character
 * @return {string[]}
 */
function splitLine(line, delimiter) {
	const cells = []
	let cell = ''
	let quoted = false
	for (let i = 0; i < line.length; i++) {
		const c = line[i]
		if (quoted) {
			if (c === '"' && line[i + 1] === '"') {
				cell += '"'
				i++
			} else if (c === '"') {
				quoted = false
			} else {
				cell += c
			}
		} else if (c === '"') {
			quoted = true
		} else if (c === delimiter) {
			cells.push(cell)
			cell = ''
		} else {
			cell += c
		}
	}
	cells.push(cell)
	return cells.map((c) => c.trim())
}

/**
 * The delimiter of a header row: the one that yields the most known column names.
 *
 * @param {string} line the first line
 * @return {{delimiter: string, cells: string[]}|null} null when the line is no header
 */
function detectHeader(line) {
	const known = [...TITLE_HEADERS, ...YEAR_HEADERS, ...TYPE_HEADERS, ...WATCHED_HEADERS]
	let best = null
	for (const delimiter of [',', ';', '\t']) {
		const cells = splitLine(line, delimiter).map((c) => c.toLowerCase())
		const hits = cells.filter((c) => known.includes(c)).length
		const hasTitle = cells.some((c) => TITLE_HEADERS.includes(c))
		if (hasTitle && hits > 0 && (!best || hits > best.hits)) {
			best = { delimiter, cells, hits }
		}
	}
	return best
}

/**
 * @param {string} text the file content
 * @return {{rows: Array<{line: number, raw: string, title: string, year: number|null, type: 'movie'|'series'|null, watched: string|null}>, total: number, truncated: boolean}}
 *   rows without duplicates, at most MAX_IMPORT_ROWS; total counts the usable rows before the limit
 */
export function parseTitleList(text) {
	const lines = text.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)
	const entries = []
	const start = lines.findIndex((l) => l.trim() && !l.trim().startsWith('#'))
	const header = start >= 0 ? detectHeader(lines[start].trim()) : null

	/**
	 * In a CSV a quoted cell may span lines: join lines until the quotes balance.
	 *
	 * @param {number} from index of the first line of the record
	 * @return {{raw: string, next: number}}
	 */
	const readRecord = (from) => {
		let raw = lines[from]
		let next = from + 1
		while (header && (raw.match(/"/g) || []).length % 2 === 1 && next < lines.length) {
			raw += '\n' + lines[next++]
		}
		return { raw, next }
	}

	for (let index = start < 0 ? lines.length : start + (header ? 1 : 0); index < lines.length;) {
		const { raw, next } = readRecord(index)
		const line = raw.trim()
		const lineNumber = index + 1
		index = next
		if (!line || line.startsWith('#')) { continue }

		if (header) {
			const cells = splitLine(raw, header.delimiter)
			const at = (names) => {
				const i = header.cells.findIndex((c) => names.includes(c))
				return i >= 0 ? cells[i] ?? '' : ''
			}
			entries.push({
				line: lineNumber,
				raw,
				title: at(TITLE_HEADERS).trim(),
				year: normalizeYear(at(YEAR_HEADERS)),
				type: normalizeType(at(TYPE_HEADERS)),
				watched: normalizeDate(at(WATCHED_HEADERS)),
			})
			continue
		}

		// Plain text: "Title" or "Title (1999)"
		const match = /^(.*?)\s*\((\d{4})\)\s*$/.exec(line)
		entries.push({
			line: lineNumber,
			raw,
			title: (match ? match[1] : line).trim(),
			year: match ? normalizeYear(match[2]) : null,
			type: null,
			watched: null,
		})
	}

	const seen = new Set()
	const rows = []
	for (const entry of entries) {
		if (!entry.title) { continue }
		const key = `${entry.title.toLowerCase()}|${entry.year ?? ''}|${entry.type ?? ''}`
		if (seen.has(key)) { continue }
		seen.add(key)
		rows.push(entry)
	}
	return { rows: rows.slice(0, MAX_IMPORT_ROWS), total: rows.length, truncated: rows.length > MAX_IMPORT_ROWS }
}
