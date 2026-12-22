<?php

declare(strict_types=1);

namespace OCA\MovieDB\Service;

use OCA\MovieDB\Db\EpisodeMapper;
use OCA\MovieDB\Db\MovieWatchMapper;

/**
 * What a user watched on one day, across all libraries they can access.
 *
 * This is the stable answer other apps may rely on (GET /api/watched/{date}):
 * add fields, but don't rename or remove any.
 */
class WatchedDayService {
    public function __construct(
        private MovieWatchMapper $watchMapper,
        private EpisodeMapper $episodeMapper,
        private LibraryService $libraryService,
    ) {
    }

    /**
     * @param string $date Y-m-d
     * @return list<array{type: 'movie'|'series', id: int, libraryId: int, title: string, rating: int|null, episodes: list<array{season: int, episode: int}>}>
     */
    public function watchedOn(string $userId, string $date): array {
        $libraryIds = $this->libraryService->getAccessibleLibraryIds($userId);

        $movies = array_map(static fn (array $row): array => [
            'type' => 'movie',
            'id' => (int)$row['movie_id'],
            'libraryId' => (int)$row['library_id'],
            'title' => (string)$row['title'],
            'rating' => $row['rating'] === null ? null : (int)$row['rating'],
            'episodes' => [],
        ], $this->watchMapper->findMoviesWatchedOn($userId, $date, $libraryIds));

        $series = [];
        foreach ($this->episodeMapper->findWatchedOn($userId, $date, $libraryIds) as $row) {
            $id = (int)$row['series_id'];
            $series[$id] ??= [
                'type' => 'series',
                'id' => $id,
                'libraryId' => (int)$row['library_id'],
                'title' => (string)$row['title'],
                'rating' => null,
                'episodes' => [],
            ];
            $series[$id]['episodes'][] = [
                'season' => (int)$row['season_number'],
                'episode' => (int)$row['episode_number'],
            ];
        }

        return [...$movies, ...array_values($series)];
    }
}
