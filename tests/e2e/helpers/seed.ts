// Seed data from the wiki's flow setup (nextcloud-moviedb-test-flows.md), written through the API.
import type { Api } from './fixtures'

export const INCEPTION = {
	title: 'Inception', tmdbId: 27205, releaseYear: 2010, genreIds: [28, 878], runtime: 148,
	director: 'Christopher Nolan', dateWatched: '2024-06-15', rating: 9, review: 'Mind-blowing',
	languageWatched: 'en', isFavorite: true,
}
export const DARK_KNIGHT = {
	title: 'The Dark Knight', tmdbId: 155, releaseYear: 2008, genreIds: [28, 80], runtime: 152,
	director: 'Christopher Nolan', dateWatched: '2023-11-10', rating: 10, review: 'Best Batman',
	languageWatched: 'en', isFavorite: false,
}
export const DUNE_TWO = { title: 'Dune: Part Two', tmdbId: 693134, releaseYear: 2024, genreIds: [878, 12] }

/** Two watched movies and one watchlist entry; returns their ids. */
export async function seedBasics(api: Api, libraryId: number) {
	const inception = await api.addMovie(libraryId, INCEPTION)
	const darkKnight = await api.addMovie(libraryId, DARK_KNIGHT)
	const dune = await api.addWatchlist(libraryId, DUNE_TWO)
	return { inception, darkKnight, dune }
}

/** TMDB ids of shows the series flows use (stable, finished or long-running). */
export const SHOWS = {
	dark: 70523, // 3 seasons, 26 episodes, ended
	chernobyl: 87108, // 1 season, 5 episodes, ended
	severance: 95396,
	silo: 125988,
}

/**
 * Imports a show from TMDB like the Add TV Show page does (AddSeries.vue → selectSeries),
 * including all seasons and episodes. Needs the TMDB key of the stack.
 */
export async function importSeries(api: Api, libraryId: number, tmdbId: number, extra: Record<string, unknown> = {}) {
	const d = (await api.get(`/tmdb/series/${tmdbId}?language=en-US`)).series
	return api.addSeries(libraryId, {
		tmdbId: d.id,
		title: d.name,
		originalTitle: d.original_name,
		posterPath: d.poster_path,
		backdropPath: d.backdrop_path,
		overview: d.overview,
		genreIds: d.genres?.map((g: { id: number }) => g.id) ?? [],
		firstAirDate: d.first_air_date,
		numberOfSeasons: d.number_of_seasons,
		numberOfEpisodes: d.number_of_episodes,
		status: d.status,
		castData: d.cast,
		director: d.director,
		seriesType: d.type ?? '',
		networks: (d.networks ?? []).map((n: { name: string; logo_path: string }) => ({ name: n.name, logoPath: n.logo_path })),
		tmdbRating: d.vote_count > 0 ? Math.round(d.vote_average * 10) : null,
		tmdbVoteCount: d.vote_count ?? null,
		seasons: d.seasons ?? [],
		language: 'en-US',
		...extra,
	})
}
