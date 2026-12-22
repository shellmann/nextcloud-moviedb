<?php

declare(strict_types=1);

namespace OCA\MovieDB\Db;

use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<WatchlistItem>
 */
class WatchlistMapper extends QBMapper {

    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'moviedb_watchlist', WatchlistItem::class);
    }

    /**
     * @throws DoesNotExistException
     */
    public function find(int $id, ?int $libraryId = null): WatchlistItem {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));

        if ($libraryId !== null) {
            $qb->andWhere($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));
        }

        return $this->findEntity($qb);
    }

    /**
     * @return WatchlistItem[]
     */
    public function findAll(int $libraryId, array $filters = [], int $limit = 50, int $offset = 0): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));

        $this->applyFilters($qb, $filters);

        // Sorting
        $sortField = $filters['sort'] ?? 'priority';
        $sortDir = strtoupper($filters['dir'] ?? 'DESC') === 'ASC' ? 'ASC' : 'DESC';
        $allowedSortFields = ['priority', 'title', 'added_at', 'release_date'];
        if (in_array($sortField, $allowedSortFields)) {
            $qb->orderBy($sortField, $sortDir);
        } else {
            $qb->orderBy('priority', 'DESC');
        }

        $qb->setMaxResults($limit)
            ->setFirstResult($offset);

        return $this->findEntities($qb);
    }

    public function countAll(int $libraryId, array $filters = []): int {
        $qb = $this->db->getQueryBuilder();

        $qb->select($qb->func()->count('*', 'count'))
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));

        $this->applyFilters($qb, $filters);

        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();

        return (int)($row['count'] ?? 0);
    }

    /**
     * Apply shared filter logic to a query builder.
     *
     * Keys: search, mediaType, genre (TMDB genre id), minPriority (priority >= n),
     * excludeId (skip one item — used by "spin again" in the random picker).
     */
    private function applyFilters(IQueryBuilder $qb, array $filters): void {
        if (!empty($filters['search'])) {
            $qb->andWhere($qb->expr()->iLike('title',
                $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($filters['search']) . '%')));
        }

        if (!empty($filters['mediaType'])) {
            $qb->andWhere($qb->expr()->eq('media_type',
                $qb->createNamedParameter($filters['mediaType'])));
        }

        if (!empty($filters['genre'])) {
            // genre_ids is a JSON array of ints, e.g. [28,12]. Match the id as a
            // whole element (first, middle, last or only), same idiom as MovieMapper.
            $genreId = (int)$filters['genre'];
            $genreCol = $qb->expr()->castColumn('genre_ids', IQueryBuilder::PARAM_STR);
            $qb->andWhere($qb->expr()->orX(
                $qb->expr()->like($genreCol, $qb->createNamedParameter('[' . $genreId . ']')),
                $qb->expr()->like($genreCol, $qb->createNamedParameter('[' . $genreId . ',%')),
                $qb->expr()->like($genreCol, $qb->createNamedParameter('%,' . $genreId . ',%')),
                $qb->expr()->like($genreCol, $qb->createNamedParameter('%,' . $genreId . ']'))
            ));
        }

        if (!empty($filters['minPriority'])) {
            $qb->andWhere($qb->expr()->gte('priority',
                $qb->createNamedParameter((int)$filters['minPriority'], IQueryBuilder::PARAM_INT)));
        }

        if (!empty($filters['excludeId'])) {
            $qb->andWhere($qb->expr()->neq('id',
                $qb->createNamedParameter((int)$filters['excludeId'], IQueryBuilder::PARAM_INT)));
        }
    }

    public function findByTmdbId(int $libraryId, int $tmdbId, ?string $mediaType = null): ?WatchlistItem {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('tmdb_id', $qb->createNamedParameter($tmdbId, IQueryBuilder::PARAM_INT)));

        // A movie and a TV show can share a TMDB id; disambiguate when a type is given.
        if ($mediaType !== null) {
            $qb->andWhere($qb->expr()->eq('media_type', $qb->createNamedParameter($mediaType)));
        }

        try {
            return $this->findEntity($qb);
        } catch (DoesNotExistException $e) {
            return null;
        }
    }

    /**
     * All watchlist items of a library, unpaginated (used by export and import dedup).
     *
     * @return WatchlistItem[]
     */
    public function findAllByLibrary(int $libraryId): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->orderBy('id', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Delete all watchlist rows belonging to a library (used on library cascade delete).
     */
    public function deleteByLibrary(int $libraryId): void {
        $qb = $this->db->getQueryBuilder();

        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));

        $qb->executeStatement();
    }

    /**
     * Items of a library releasing in [$from, $until] (both inclusive, "Y-m-d"), at most
     * EpisodeMapper::CALENDAR_MAX_ROWS (the nearest dates win).
     *
     * @return WatchlistItem[]
     */
    public function releasingBetween(int $libraryId, string $from, string $until): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->isNotNull('release_date'))
            ->andWhere($qb->expr()->gte('release_date', $qb->createNamedParameter($from)))
            ->andWhere($qb->expr()->lte('release_date', $qb->createNamedParameter($until)))
            ->orderBy('release_date', 'ASC')
            ->addOrderBy('id', 'ASC')
            ->setMaxResults(EpisodeMapper::CALENDAR_MAX_ROWS);

        return $this->findEntities($qb);
    }

    /**
     * Items released in [$from, $today] that were not notified about yet. Only
     * items added before their release date count, so adding an already
     * released title does not notify.
     *
     * @return WatchlistItem[]
     */
    public function findToNotify(string $from, string $today): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->isNull('release_notified_at'))
            ->andWhere($qb->expr()->isNotNull('release_date'))
            ->andWhere($qb->expr()->gte('release_date', $qb->createNamedParameter($from)))
            ->andWhere($qb->expr()->lte('release_date', $qb->createNamedParameter($today)))
            ->orderBy('id', 'ASC')
            ->setMaxResults(EpisodeMapper::NOTIFY_BATCH);

        // "Added before its release date" is checked here: added_at is a timestamp and
        // release_date a string, and PostgreSQL refuses to compare the two.
        $eligible = [];
        $skipped = [];
        foreach ($this->findEntities($qb) as $item) {
            if (substr((string)$item->getAddedAt(), 0, 10) < (string)$item->getReleaseDate()) {
                $eligible[] = $item;
            } else {
                $skipped[(int)$item->getId()] = (string)$item->getReleaseDate();
            }
        }
        // Added after the release: never announced. Mark as handled so these rows do not fill the
        // batch every hour; a moved release date clears the stamp again (WatchlistReleaseService).
        $this->markReleaseNotified($skipped, (new \DateTime())->format('Y-m-d H:i:s'));

        return $eligible;
    }

    /**
     * Stamps items as announced while they still have the release date they were selected with
     * (see EpisodeMapper::markNotified).
     *
     * @param array<int, string> $releaseDates item id => release date at selection time
     */
    public function markReleaseNotified(array $releaseDates, string $now): void {
        $byDate = [];
        foreach ($releaseDates as $id => $date) {
            $byDate[(string)$date][] = (int)$id;
        }
        foreach ($byDate as $date => $ids) {
            foreach (array_chunk($ids, 500) as $chunk) {
                $qb = $this->db->getQueryBuilder();
                $qb->update($this->getTableName())
                    ->set('release_notified_at', $qb->createNamedParameter($now))
                    ->where($qb->expr()->in('id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)))
                    ->andWhere($qb->expr()->eq('release_date', $qb->createNamedParameter((string)$date)))
                    ->andWhere($qb->expr()->isNull('release_notified_at'));
                $qb->executeStatement();
            }
        }
    }

    /** Days after the release date during which a title is still asked about a postponement. */
    public const RELEASE_CORRECTION_DAYS = 7;

    /**
     * Items whose release date can still change at TMDB: no date yet, one that is today or
     * later, or one that passed within the last RELEASE_CORRECTION_DAYS days (a release that
     * was announced and then postponed is noticed and announced again). Titles that have been
     * out for longer are not asked again, except films not yet looked up for the current country
     * generation of the member who added them (their date there may differ): once, and again
     * after the member changes the country.
     *
     * @return WatchlistItem[]
     */
    public function findDueForReleaseCheck(int $limit, string $today): array {
        $qb = $this->db->getQueryBuilder();
        $since = (new \DateTime($today))->modify('-' . self::RELEASE_CORRECTION_DAYS . ' days')->format('Y-m-d');

        $qb->select('*')
            ->from($this->getTableName())
            ->where($qb->expr()->isNotNull('tmdb_id'))
            ->andWhere($qb->expr()->orX(
                $qb->expr()->isNull('release_date'),
                $qb->expr()->gte('release_date', $qb->createNamedParameter($since)),
                $qb->expr()->andX(
                    $qb->expr()->eq('media_type', $qb->createNamedParameter('movie')),
                    $qb->expr()->orX(
                        $qb->expr()->isNull('release_region_checked_gen'),
                        $qb->expr()->neq('release_region_checked_gen', 'release_region_gen')
                    )
                )
            ))
            // Not looked at today yet: every entry gets its turn, however many there are.
            ->andWhere($qb->expr()->orX(
                $qb->expr()->isNull('release_checked_at'),
                $qb->expr()->lt('release_checked_at', $qb->createNamedParameter($today . ' 00:00:00'))
            ))
            // Never checked first, then the longest waiting (NULL first on every database).
            ->orderBy($qb->createFunction('CASE WHEN release_checked_at IS NULL THEN 0 ELSE 1 END'), 'ASC')
            ->addOrderBy('release_checked_at', 'ASC')
            ->addOrderBy('id', 'ASC')
            ->setMaxResults($limit);

        return $this->findEntities($qb);
    }

    /**
     * The film was looked up for country generation $gen. Only counts while that generation is
     * still current: a country change that came in during the lookup bumped it, and the film
     * stays due for the new country.
     */
    public function markRegionChecked(int $id, int $gen): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('release_region_checked_gen', $qb->createNamedParameter($gen, IQueryBuilder::PARAM_INT))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('release_region_gen', $qb->createNamedParameter($gen, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    /**
     * The member changed the country: their films in these libraries (the ones they are still a
     * member of) are looked up once more. One statement, so a lookup in progress cannot overwrite it.
     *
     * @param int[] $libraryIds
     */
    public function bumpRegionGeneration(string $userId, array $libraryIds): void {
        if ($libraryIds === []) {
            return;
        }
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('release_region_gen', $qb->createFunction('release_region_gen + 1'))
            // Due again at the next run, even if the daily check already looked at the entry today.
            ->set('release_checked_at', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->where($qb->expr()->eq('user_id', $qb->createNamedParameter($userId)))
            ->andWhere($qb->expr()->eq('media_type', $qb->createNamedParameter('movie')))
            ->andWhere($qb->expr()->in('library_id', $qb->createNamedParameter($libraryIds, IQueryBuilder::PARAM_INT_ARRAY)));
        $qb->executeStatement();
    }

    /**
     * Every film of these libraries is looked up once more: the country that counts for entries
     * whose creator is no longer an editor (the owner's) changed.
     *
     * @param int[] $libraryIds
     */
    public function bumpLibraryRegionGeneration(array $libraryIds): void {
        if ($libraryIds === []) {
            return;
        }
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('release_region_gen', $qb->createFunction('release_region_gen + 1'))
            ->set('release_checked_at', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->where($qb->expr()->eq('media_type', $qb->createNamedParameter('movie')))
            ->andWhere($qb->expr()->in('library_id', $qb->createNamedParameter($libraryIds, IQueryBuilder::PARAM_INT_ARRAY)));
        $qb->executeStatement();
    }

    /**
     * Records that the release date check looked at an entry (changed or not, key or not).
     * With $gen only while that country generation is still current: a country change that came
     * in during the lookup cleared the mark and must not be overwritten.
     */
    public function markReleaseChecked(int $id, string $now, ?int $gen = null): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('release_checked_at', $qb->createNamedParameter($now))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        if ($gen !== null) {
            $qb->andWhere($qb->expr()->eq('release_region_gen', $qb->createNamedParameter($gen, IQueryBuilder::PARAM_INT)));
        }
        $qb->executeStatement();
    }

    /**
     * Moves a release date in ONE statement together with the "new date" marker and the
     * forgotten "announced" stamp: nothing can slip in between (a notification run stamping the
     * entry, a failure after the date was saved but before the stamp was cleared).
     *
     * With $gen only while that country generation is still current: a lookup that started for
     * the old country must not write its date after the country changed.
     *
     * @return bool whether the date was written
     */
    public function updateReleaseDate(int $id, string $date, string $now, ?int $gen = null): bool {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('release_date', $qb->createNamedParameter($date))
            ->set('release_date_changed_at', $qb->createNamedParameter($now))
            ->set('release_notified_at', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        if ($gen !== null) {
            $qb->andWhere($qb->expr()->eq('release_region_gen', $qb->createNamedParameter($gen, IQueryBuilder::PARAM_INT)));
        }
        return $qb->executeStatement() > 0;
    }

    /**
     * Forgets that a release was announced (its date moved): own statement, so it does not
     * depend on what an in-memory entity happened to hold when a notification run stamped it.
     */
    public function clearReleaseNotified(int $id): void {
        $qb = $this->db->getQueryBuilder();
        $qb->update($this->getTableName())
            ->set('release_notified_at', $qb->createNamedParameter(null, IQueryBuilder::PARAM_NULL))
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));
        $qb->executeStatement();
    }

    /**
     * Title search across libraries, for Nextcloud's search.
     *
     * @param int[] $libraryIds libraries the user can access
     * @return list<array<string, mixed>> id, library_id, title, media_type, release_date
     */
    public function searchByTitle(array $libraryIds, string $term, int $limit): array {
        if ($libraryIds === []) {
            return [];
        }
        $qb = $this->db->getQueryBuilder();
        $like = $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($term) . '%');

        $qb->select('id', 'library_id', 'title', 'media_type', 'release_date', 'poster_path')
            ->from($this->getTableName())
            ->where($qb->expr()->in('library_id', $qb->createNamedParameter($libraryIds, IQueryBuilder::PARAM_INT_ARRAY)))
            ->andWhere($qb->expr()->iLike('title', $like))
            ->orderBy('title')
            ->addOrderBy('id')
            ->setMaxResults($limit);

        $result = $qb->executeQuery();
        $rows = [];
        while ($row = $result->fetch()) {
            $rows[] = $row;
        }
        $result->closeCursor();

        return $rows;
    }
}
