/**
 * Maps a TMDB details response (the `movie` / `series` part of the backend answer)
 * to the payload the create endpoints expect, with empty user fields.
 * Used by the single add forms and by "Add selected" (#138).
 */

/**
 * @param {object} details TMDB movie details from the backend
 * @param {string} dateWatched watch date, '' for none
 * @return {object}
 */
export function moviePayloadFromDetails(details, dateWatched = '') {
	return {
		tmdbId: details.id,
		title: details.title,
		originalTitle: details.original_title,
		posterPath: details.poster_path,
		backdropPath: details.backdrop_path,
		overview: details.overview,
		genreIds: details.genres?.map((g) => g.id) || [],
		releaseDate: details.release_date,
		runtime: details.runtime,
		castData: details.cast,
		director: details.director,
		// User input fields
		platformId: null,
		languageWatched: '',
		dateWatched,
		rating: null,
		review: '',
	}
}

/**
 * @param {object} details TMDB series details from the backend
 * @return {object}
 */
export function seriesPayloadFromDetails(details) {
	return {
		tmdbId: details.id,
		title: details.name,
		originalTitle: details.original_name,
		posterPath: details.poster_path,
		backdropPath: details.backdrop_path,
		overview: details.overview,
		genreIds: details.genres?.map((g) => g.id) || [],
		firstAirDate: details.first_air_date,
		numberOfSeasons: details.number_of_seasons,
		numberOfEpisodes: details.number_of_episodes,
		status: details.status,
		castData: details.cast,
		director: details.director,
		// '' (not null) when TMDB has no type: null means "not fetched yet" and is re-fetched daily
		seriesType: details.type ?? '',
		networks: (details.networks || []).map((n) => ({ name: n.name, logoPath: n.logo_path })),
		tmdbRating: details.vote_count > 0 && Number.isFinite(details.vote_average) ? Math.round(details.vote_average * 10) : null,
		tmdbVoteCount: details.vote_count ?? null,
		// TMDB season list drives per-season episode fetch server-side.
		seasons: details.seasons || [],
	}
}
