<?php

declare(strict_types=1);

namespace OCA\MovieDB\Db;

use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<Episode>
 */
class EpisodeMapper extends QBMapper {
    /** Hard cap for the calendar query: the nearest dates win (ordered by air date). */
    public const CALENDAR_MAX_ROWS = 2000;

    /** Rows one hourly notification run looks at; the rest follows in the next run. */
    public const NOTIFY_BATCH = 5000;

    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'moviedb_episodes', Episode::class);
    }

    /**
     * @throws DoesNotExistException
     */
    public function find(int $id): Episode {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));

        return $this->findEntity($qb);
    }

    /**
     * @return Episode[]
     */
    public function findBySeries(int $seriesId): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('series_id', $qb->createNamedParameter($seriesId, IQueryBuilder::PARAM_INT)))
            ->orderBy('season_number', 'ASC')
            ->addOrderBy('episode_number', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * @return Episode[]
     */
    public function findBySeriesAndSeason(int $seriesId, int $seasonNumber): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('series_id', $qb->createNamedParameter($seriesId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('season_number', $qb->createNamedParameter($seasonNumber, IQueryBuilder::PARAM_INT)))
            ->orderBy('episode_number', 'ASC');

        return $this->findEntities($qb);
    }

    public function findByTmdbIdAndSeries(int $tmdbId, int $seriesId): ?Episode {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('tmdb_id', $qb->createNamedParameter($tmdbId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('series_id', $qb->createNamedParameter($seriesId, IQueryBuilder::PARAM_INT)))
            ->setMaxResults(1);

        try {
            return $this->findEntity($qb);
        } catch (DoesNotExistException $e) {
            return null;
        }
    }

    /**
     * Episodes marked as watched on a day, of the shows the user added. A shared
     * library does not record who ticked an episode off.
     *
     * @param int[] $libraryIds libraries the user can access
     * @return list<array<string, mixed>> series_id, library_id, title, season_number, episode_number
     */
    public function findWatchedOn(string $userId, string $date, array $libraryIds): array {
        if ($libraryIds === []) {
            return [];
        }
        $qb = $this->db->getQueryBuilder();

        $qb->select('e.series_id', 's.library_id', 's.title', 'e.season_number', 'e.episode_number')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.user_id', $qb->createNamedParameter($userId)))
            ->andWhere($qb->expr()->eq('e.watched', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
            ->andWhere($qb->expr()->eq('e.watched_at', $qb->createNamedParameter($date)))
            ->andWhere($qb->expr()->in('s.library_id', $qb->createNamedParameter($libraryIds, IQueryBuilder::PARAM_INT_ARRAY)))
            ->orderBy('s.title')
            ->addOrderBy('e.series_id')
            ->addOrderBy('e.season_number')
            ->addOrderBy('e.episode_number');
        // No row limit: marking a long show as watched dates hundreds of episodes
        // at once, and a cut-off would silently drop the shows sorted after it.

        $result = $qb->executeQuery();
        $rows = [];
        while ($row = $result->fetch()) {
            $rows[] = $row;
        }
        $result->closeCursor();

        return $rows;
    }

    /**
     * Bulk-delete all episodes of a series. Ownership is verified by the caller
     * (SeriesService) before invoking this.
     */
    public function deleteBySeries(int $seriesId): void {
        $qb = $this->db->getQueryBuilder();

        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('series_id', $qb->createNamedParameter($seriesId, IQueryBuilder::PARAM_INT)));

        $qb->executeStatement();
    }

    /**
     * Flip the watched flag on a set of episodes in one statement. Ownership is
     * verified by the caller before invoking this. Returns the number of rows
     * changed. A no-op (empty id list) returns 0 without touching the DB.
     *
     * $watchedAt (Y-m-d) is the day they were watched; it is stored for watched
     * episodes and cleared when they are unmarked. Only rows whose flag differs are
     * touched, so an episode another request flipped in the meantime keeps its day.
     *
     * @param int[] $episodeIds
     */
    public function setWatchedForEpisodes(array $episodeIds, bool $watched, ?string $watchedAt = null): int {
        if (empty($episodeIds)) {
            return 0;
        }
        $qb = $this->db->getQueryBuilder();

        $qb->update($this->getTableName())
            ->set('watched', $qb->createNamedParameter($watched, IQueryBuilder::PARAM_BOOL))
            ->set('watched_at', $watched && $watchedAt !== null
                ? $qb->createNamedParameter($watchedAt)
                : $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            // Bulk marks count as activity for "continue watching", like single toggles.
            ->set('updated_at', $qb->createNamedParameter((new \DateTime())->format('Y-m-d H:i:s')))
            ->where($qb->expr()->in('id', $qb->createNamedParameter($episodeIds, IQueryBuilder::PARAM_INT_ARRAY)))
            ->andWhere($qb->expr()->eq('watched', $qb->createNamedParameter(!$watched, IQueryBuilder::PARAM_BOOL)));

        return $qb->executeStatement();
    }

    /**
     * Flip the watched flag of ONE episode, but only while it still has the state the
     * caller read ($expectedWatched). Another request that changed it in the meantime
     * wins and keeps its day. Returns the rows changed (0 = lost the race).
     */
    public function changeWatched(int $episodeId, bool $expectedWatched, bool $watched, ?string $watchedAt): int {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('watched', $qb->createNamedParameter($watched, IQueryBuilder::PARAM_BOOL))
            ->set('watched_at', $watched && $watchedAt !== null
                ? $qb->createNamedParameter($watchedAt)
                : $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->set('updated_at', $qb->createNamedParameter((new \DateTime())->format('Y-m-d H:i:s')))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($episodeId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('watched', $qb->createNamedParameter($expectedWatched, IQueryBuilder::PARAM_BOOL)));

        return $qb->executeStatement();
    }

    /**
     * Replace the day of ONE watched episode, but only while it still has the day the
     * caller read ($expectedWatchedAt, null = none). Returns the rows changed.
     */
    public function replaceWatchedAt(int $episodeId, ?string $expectedWatchedAt, string $watchedAt): int {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('watched_at', $qb->createNamedParameter($watchedAt))
            ->set('updated_at', $qb->createNamedParameter((new \DateTime())->format('Y-m-d H:i:s')))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($episodeId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('watched', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
            ->andWhere($expectedWatchedAt === null
                ? $qb->expr()->isNull('watched_at')
                : $qb->expr()->eq('watched_at', $qb->createNamedParameter($expectedWatchedAt)));

        return $qb->executeStatement();
    }

    /**
     * Per-series episode counts for a whole library, in two grouped queries:
     * aired regular episodes, and how many of those are watched (plus the latest
     * change to a watched one, as "last activity"). Same rule as
     * SeriesService::findWithProgress: aired = air_date <= $today, season 0
     * (specials) excluded. Series without aired episodes are absent.
     *
     * Pass $seriesIds to count only those series (one page of a list); without
     * it the whole library is counted (the dashboard row ranks all shows).
     *
     * @param int[]|null $seriesIds
     * @return array<int, array{watched: int, aired: int, lastWatchedAt: ?string}>
     */
    public function progressByLibrary(int $libraryId, string $today, ?array $seriesIds = null): array {
        if ($seriesIds === []) {
            return [];
        }
        $progress = [];

        $aired = $this->progressQuery($libraryId, $today, false, $seriesIds);
        $result = $aired->executeQuery();
        while ($row = $result->fetch()) {
            $progress[(int)$row['series_id']] = ['watched' => 0, 'aired' => (int)$row['count'], 'lastWatchedAt' => null];
        }
        $result->closeCursor();

        $watched = $this->progressQuery($libraryId, $today, true, $seriesIds);
        $result = $watched->executeQuery();
        while ($row = $result->fetch()) {
            $id = (int)$row['series_id'];
            if (isset($progress[$id])) {
                $progress[$id]['watched'] = (int)$row['count'];
                $progress[$id]['lastWatchedAt'] = $row['last_watched_at'] ?? null;
            }
        }
        $result->closeCursor();

        return $progress;
    }

    /**
     * Shows of a library with at least one watched episode, and the latest
     * activity on one of them: its watched day, or for an episode without one the
     * time it was ticked off (null when neither exists, as after an old import). Unlike progressByLibrary this counts every watched episode,
     * specials and not yet aired ones included: it is about activity, not progress.
     *
     * @return array<int, ?string> series id => 'Y-m-d H:i:s' or null
     */
    public function lastWatchActivityByLibrary(int $libraryId): array {
        $qb = $this->db->getQueryBuilder();

        // An episode with a watched day counts from that day; only one without
        // (watched before #194, or imported) falls back to when it was ticked off.
        // CASE keeps the two date types apart: they are compared in PHP, never in SQL.
        $qb->select('e.series_id')
            ->selectAlias($qb->createFunction('MAX(CASE WHEN e.watched_at IS NULL THEN e.updated_at END)'), 'last_ticked_at')
            ->selectAlias($qb->func()->max('e.watched_at'), 'last_watched_on')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('e.watched', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
            ->groupBy('e.series_id');

        $activity = [];
        $result = $qb->executeQuery();
        while ($row = $result->fetch()) {
            $dates = array_filter([$row['last_ticked_at'], $row['last_watched_on']], static fn ($d) => $d !== null);
            // Y-m-d and Y-m-d H:i:s compare correctly as strings.
            $activity[(int)$row['series_id']] = $dates === [] ? null : max(array_map('strval', $dates));
        }
        $result->closeCursor();

        return $activity;
    }

    /**
     * @param int[]|null $seriesIds
     */
    private function progressQuery(int $libraryId, string $today, bool $watchedOnly, ?array $seriesIds): IQueryBuilder {
        $qb = $this->db->getQueryBuilder();

        $qb->select('e.series_id')
            ->selectAlias($qb->func()->count('*'), 'count')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->isNotNull('e.air_date'))
            ->andWhere($qb->expr()->lte('e.air_date', $qb->createNamedParameter($today)))
            ->andWhere($qb->expr()->gt('e.season_number', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)))
            ->groupBy('e.series_id');

        if ($seriesIds !== null) {
            $qb->andWhere($qb->expr()->in('e.series_id', $qb->createNamedParameter(array_values(array_map('intval', $seriesIds)), IQueryBuilder::PARAM_INT_ARRAY)));
        }
        if ($watchedOnly) {
            $qb->selectAlias($qb->func()->max('e.updated_at'), 'last_watched_at')
                ->andWhere($qb->expr()->eq('e.watched', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)));
        }

        return $qb;
    }

    /**
     * The episode to watch next: the first aired, unwatched, regular episode in
     * season/episode order (same rule as SeriesService::findWithProgress).
     */
    public function findNextUnwatched(int $seriesId, string $today): ?Episode {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('series_id', $qb->createNamedParameter($seriesId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('watched', $qb->createNamedParameter(false, IQueryBuilder::PARAM_BOOL)))
            ->andWhere($qb->expr()->isNotNull('air_date'))
            ->andWhere($qb->expr()->lte('air_date', $qb->createNamedParameter($today)))
            ->andWhere($qb->expr()->gt('season_number', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)))
            ->orderBy('season_number', 'ASC')
            ->addOrderBy('episode_number', 'ASC')
            ->setMaxResults(1);

        try {
            return $this->findEntity($qb);
        } catch (DoesNotExistException $e) {
            return null;
        }
    }

    /**
     * Regular episodes (season 0 excluded) airing after $today up to and
     * including $until, for all shows of a library, soonest first. The
     * dashboard "Coming up" row keeps the first one per show.
     *
     * @return Episode[]
     */
    public function upcomingByLibrary(int $libraryId, string $today, string $until): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('e.*')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->isNotNull('e.air_date'))
            ->andWhere($qb->expr()->gt('e.air_date', $qb->createNamedParameter($today)))
            ->andWhere($qb->expr()->lte('e.air_date', $qb->createNamedParameter($until)))
            ->andWhere($qb->expr()->gt('e.season_number', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)))
            ->orderBy('e.air_date', 'ASC')
            ->addOrderBy('e.series_id', 'ASC')
            ->addOrderBy('e.season_number', 'ASC')
            ->addOrderBy('e.episode_number', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Episodes airing in [$from, $until] (both inclusive, "Y-m-d") of a library's
     * shows, season 0 excluded, with the show's data the calendar needs. Plain
     * rows, not entities: they join two tables.
     *
     * @return array<int, array<string, mixed>>
     */
    public function airingBetween(int $libraryId, string $from, string $until): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('e.id', 'e.series_id', 'e.season_number', 'e.episode_number', 'e.name', 'e.air_date', 'e.created_at')
            ->selectAlias('s.title', 'series_title')
            ->selectAlias('s.tmdb_id', 'series_tmdb_id')
            ->selectAlias('s.tmdb_refreshed_at', 'series_refreshed_at')
            ->selectAlias('s.created_at', 'series_created_at')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->orX(
                $qb->expr()->isNull('s.stopped_watching'),
                $qb->expr()->eq('s.stopped_watching', $qb->createNamedParameter(false, IQueryBuilder::PARAM_BOOL))
            ))
            ->andWhere($qb->expr()->isNotNull('e.air_date'))
            ->andWhere($qb->expr()->gte('e.air_date', $qb->createNamedParameter($from)))
            ->andWhere($qb->expr()->lte('e.air_date', $qb->createNamedParameter($until)))
            ->andWhere($qb->expr()->gt('e.season_number', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)))
            ->orderBy('e.air_date', 'ASC')
            ->addOrderBy('e.series_id', 'ASC')
            ->addOrderBy('e.season_number', 'ASC')
            ->addOrderBy('e.episode_number', 'ASC')
            ->setMaxResults(self::CALENDAR_MAX_ROWS);

        $result = $qb->executeQuery();
        $rows = [];
        while ($row = $result->fetch()) {
            $rows[] = $row;
        }
        $result->closeCursor();

        return $rows;
    }

    /**
     * Episodes that aired in [$from, $today] and were not notified about yet,
     * across all libraries. Only shows that were added before the episode
     * aired count (no backlog for a show added late) and stopped shows are left
     * out. Plain rows with the show's title and library.
     *
     * @return array<int, array<string, mixed>>
     */
    public function findToNotify(string $from, string $today): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('e.id', 'e.series_id', 'e.season_number', 'e.episode_number', 'e.air_date')
            ->selectAlias('s.title', 'series_title')
            ->selectAlias('s.library_id', 'library_id')
            ->selectAlias('s.created_at', 'series_created_at')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->isNull('e.notified_at'))
            ->andWhere($qb->expr()->isNotNull('s.library_id'))
            ->andWhere($qb->expr()->orX(
                $qb->expr()->isNull('s.stopped_watching'),
                $qb->expr()->eq('s.stopped_watching', $qb->createNamedParameter(false, IQueryBuilder::PARAM_BOOL))
            ))
            ->andWhere($qb->expr()->gte('e.air_date', $qb->createNamedParameter($from)))
            ->andWhere($qb->expr()->lte('e.air_date', $qb->createNamedParameter($today)))
            ->andWhere($qb->expr()->gt('e.season_number', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)))
            ->orderBy('e.series_id', 'ASC')
            ->addOrderBy('e.air_date', 'ASC')
            ->addOrderBy('e.season_number', 'ASC')
            ->addOrderBy('e.episode_number', 'ASC')
            ->setMaxResults(self::NOTIFY_BATCH);

        $result = $qb->executeQuery();
        $rows = [];
        $skipped = [];
        while ($row = $result->fetch()) {
            // "Added before it aired" is checked here: created_at is a timestamp and
            // air_date a string, and PostgreSQL refuses to compare the two.
            if (substr((string)$row['series_created_at'], 0, 10) < (string)$row['air_date']) {
                $rows[] = $row;
            } else {
                $skipped[(int)$row['id']] = (string)$row['air_date'];
            }
        }
        $result->closeCursor();

        // A show added after the episode aired never gets a notification for it. Mark those rows
        // as handled, so they neither fill the batch every hour nor hide eligible rows behind
        // them. A moved air date clears the stamp again (SeriesRefreshService).
        $this->markNotified($skipped, (new \DateTime())->format('Y-m-d H:i:s'));

        return $rows;
    }

    /** Forgets that an episode was announced (its air date moved); a statement of its own, see WatchlistMapper::clearReleaseNotified(). */
    public function clearNotified(int $id): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('notified_at', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    /**
     * Stamps episodes as announced, but only while they still have the air date they were
     * selected with: a refresh that moved the date in the meantime must keep its new
     * (cleared) stamp, so the new date is announced.
     *
     * @param array<int, string> $airDates episode id => air date at selection time
     */
    public function markNotified(array $airDates, string $now): void {
        $byDate = [];
        foreach ($airDates as $id => $date) {
            $byDate[(string)$date][] = (int)$id;
        }
        foreach ($byDate as $date => $ids) {
            foreach (array_chunk($ids, 500) as $chunk) {
                $qb = $this->db->getQueryBuilder();
                $qb->update($this->getTableName())
                    ->set('notified_at', $qb->createNamedParameter($now))
                    ->where($qb->expr()->in('id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
                    ->andWhere($qb->expr()->eq('air_date', $qb->createNamedParameter((string)$date)))
                    ->andWhere($qb->expr()->isNull('notified_at'));
                $qb->executeStatement();
            }
        }
    }

    /**
     * Total watched episodes across all of a library's series. Episodes have no
     * library_id, so join through moviedb_series.
     */
    public function countWatchedForUser(int $libraryId): int {
        $qb = $this->db->getQueryBuilder();

        $qb->selectAlias($qb->func()->count('*'), 'count')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('e.watched', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)));

        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();

        return (int)($row['count'] ?? 0);
    }

    /**
     * Total runtime of all watched episodes across a library's series.
     */
    public function getWatchedRuntimeForUser(int $libraryId): int {
        $qb = $this->db->getQueryBuilder();

        $qb->selectAlias($qb->func()->sum('e.runtime'), 'total')
            ->from($this->getTableName(), 'e')
            ->innerJoin('e', 'moviedb_series', 's', $qb->expr()->eq('e.series_id', 's.id'))
            ->where($qb->expr()->eq('s.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('e.watched', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)))
            ->andWhere($qb->expr()->isNotNull('e.runtime'));

        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();

        return (int)($row['total'] ?? 0);
    }

    /**
     * All episodes of a library's series, unpaginated (used by export).
     *
     * @return Episode[]
     */
    public function findAllByLibrary(int $libraryId): array {
        $qb = $this->db->getQueryBuilder();

        $sub = $this->db->getQueryBuilder();
        $sub->select('id')
            ->from('moviedb_series')
            ->where('library_id = :ep_lib_id');

        $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT, ':ep_lib_id');

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->in('series_id', $qb->createFunction('(' . $sub->getSQL() . ')')))
            ->orderBy('series_id', 'ASC')
            ->addOrderBy('season_number', 'ASC')
            ->addOrderBy('episode_number', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Delete all episodes belonging to a library (via their parent series).
     * Used on library cascade delete — deletes episodes whose series_id is in
     * the set of series owned by that library.
     */
    public function deleteByLibrary(int $libraryId): void {
        $qb = $this->db->getQueryBuilder();

        // Subquery: SELECT id FROM moviedb_series WHERE library_id = :lib_id
        $sub = $this->db->getQueryBuilder();
        $sub->select('id')
            ->from('moviedb_series')
            ->where('library_id = :ep_lib_id');

        $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT, ':ep_lib_id');

        $qb->delete($this->getTableName())
            ->where(
                $qb->expr()->in('series_id', $qb->createFunction('(' . $sub->getSQL() . ')'))
            );

        $qb->executeStatement();
    }
}
