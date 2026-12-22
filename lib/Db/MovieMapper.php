<?php

declare(strict_types=1);

namespace OCA\MovieDB\Db;

use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Db\QBMapper;
use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * @extends QBMapper<Movie>
 */
class MovieMapper extends QBMapper {

    /**
     * Explicit list of columns that back a Movie entity property.
     *
     * We deliberately do NOT `SELECT *` here: v1.2.0 retains the legacy watch
     * columns (date_watched/rating/review/platform_id/language_watched) in the
     * table — they could not be dropped without breaking SQLite fresh installs
     * (see Version000002 comment). QBMapper hydration (Entity::fromRow) calls a
     * setter for every selected column and throws BadFunctionCallException on
     * any column lacking a property, so we select only the entity-backed
     * columns. `media_type` is included here (wired to Movie::$mediaType in
     * v1.3.0); the legacy watch columns remain excluded.
     */
    private const COLUMNS = [
        'id', 'user_id', 'library_id', 'tmdb_id', 'title', 'original_title', 'poster_path',
        'backdrop_path', 'overview', 'genre_ids', 'release_date', 'release_year',
        'runtime', 'cast_data', 'director', 'media_type', 'is_favorite', 'created_at', 'updated_at',
    ];

    public function __construct(IDBConnection $db) {
        parent::__construct($db, 'moviedb_movies', Movie::class);
    }

    /**
     * @throws DoesNotExistException
     */
    public function find(int $id, ?int $libraryId = null): Movie {
        $qb = $this->db->getQueryBuilder();

        $qb->select(...self::COLUMNS)
            ->from($this->getTableName())
            ->where($qb->expr()->eq('id', $qb->createNamedParameter($id, IQueryBuilder::PARAM_INT)));

        if ($libraryId !== null) {
            $qb->andWhere($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));
        }

        return $this->findEntity($qb);
    }

    /**
     * @return Movie[]
     */
    public function findAll(int $libraryId, array $filters = [], int $limit = 50, int $offset = 0): array {
        $qb = $this->db->getQueryBuilder();

        // Bind library_id once on the OUTER builder; the placeholder is reused both
        // in the aggregate subquery text and in the outer WHERE. Parameters live
        // on the executing builder, and createFunction() carries none of its own,
        // so a subquery built on a throwaway builder must reference an outer param.
        $libraryParam = $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT, ':lw_library_id');

        // Latest-watch-per-movie aggregate. Built on a nested builder only to emit
        // correctly *PREFIX*-ed, per-platform-quoted SQL (no getTablePrefix(), no
        // hand-written backticks — both break on non-MySQL). It references the
        // outer :lw_library_id placeholder literally.
        $sub = $this->db->getQueryBuilder();
        $sub->select('w.movie_id')
            ->selectAlias($sub->func()->max('w.watched_at'), 'watched_at')
            ->from('moviedb_movie_watches', 'w')
            ->where('w.library_id = :lw_library_id')
            ->groupBy('w.movie_id');

        // Rating of the latest watch (same order as MovieWatchMapper::findByMovie,
        // which the detail page uses), not the best rating across all watches.
        // Built on a nested builder like $sub; correlated on the outer m.id.
        $ratingSub = $this->db->getQueryBuilder();
        $ratingSub->select('wr.rating')
            ->from('moviedb_movie_watches', 'wr')
            ->where('wr.movie_id = m.id')
            ->andWhere('wr.library_id = :lw_library_id')
            ->orderBy('wr.watched_at', 'DESC')
            ->addOrderBy('wr.id', 'DESC')
            ->setMaxResults(1);

        // Language of the same latest watch, for the flag on the movie card.
        $languageSub = $this->db->getQueryBuilder();
        $languageSub->select('wl.language_watched')
            ->from('moviedb_movie_watches', 'wl')
            ->where('wl.movie_id = m.id')
            ->andWhere('wl.library_id = :lw_library_id')
            ->orderBy('wl.watched_at', 'DESC')
            ->addOrderBy('wl.id', 'DESC')
            ->setMaxResults(1);

        $qb->select(array_map(static fn (string $c): string => 'm.' . $c, self::COLUMNS))
            ->addSelect('lw.watched_at AS last_watched_at')
            ->selectAlias($qb->createFunction('(' . $ratingSub->getSQL() . ')'), 'last_rating')
            ->selectAlias($qb->createFunction('(' . $languageSub->getSQL() . ')'), 'last_language')
            ->from($this->getTableName(), 'm')
            ->leftJoin(
                'm',
                $qb->createFunction('(' . $sub->getSQL() . ')'),
                'lw',
                $qb->expr()->eq('m.id', 'lw.movie_id')
            )
            ->where($qb->expr()->eq('m.library_id', $libraryParam));

        $this->applyFilters($qb, $filters);

        $sortField = $filters['sort'] ?? 'date_watched';
        $sortDir = strtoupper($filters['dir'] ?? 'DESC') === 'ASC' ? 'ASC' : 'DESC';
        $allowedSortFields = ['date_watched', 'title', 'rating', 'release_year', 'created_at'];

        if ($sortField === 'date_watched') {
            $qb->orderBy('lw.watched_at', $sortDir);
        } elseif ($sortField === 'rating') {
            $qb->orderBy('last_rating', $sortDir);
        } elseif (in_array($sortField, $allowedSortFields)) {
            $qb->orderBy('m.' . $sortField, $sortDir);
        } else {
            $qb->orderBy('lw.watched_at', 'DESC');
        }

        $qb->setMaxResults($limit)
            ->setFirstResult($offset);

        return $this->findEntities($qb);
    }

    public function countAll(int $libraryId, array $filters = []): int {
        $qb = $this->db->getQueryBuilder();

        $qb->select($qb->func()->count('*', 'count'))
            ->from($this->getTableName(), 'm')
            ->where($qb->expr()->eq('m.library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));

        $this->applyFilters($qb, $filters);

        $result = $qb->executeQuery();
        $row = $result->fetch();
        $result->closeCursor();

        return (int)($row['count'] ?? 0);
    }

    /**
     * Apply shared filter logic to a query builder.
     */
    private function applyFilters(IQueryBuilder $qb, array $filters): void {
        if (!empty($filters['genre'])) {
            $genreId = (int)$filters['genre'];
            // genre_ids is a JSON column; Postgres' json type has no LIKE operator,
            // so cast to text before matching. (SQLite/MySQL store JSON as text and
            // would tolerate a bare LIKE, but the cast is portable across all three.)
            $genreCol = $qb->expr()->castColumn('m.genre_ids', IQueryBuilder::PARAM_STR);
            $qb->andWhere(
                $qb->expr()->orX(
                    $qb->expr()->like($genreCol, $qb->createNamedParameter('[' . $genreId . ']')),
                    $qb->expr()->like($genreCol, $qb->createNamedParameter('[' . $genreId . ',%')),
                    $qb->expr()->like($genreCol, $qb->createNamedParameter('%,' . $genreId . ',%')),
                    $qb->expr()->like($genreCol, $qb->createNamedParameter('%,' . $genreId . ']'))
                )
            );
        }
        if (!empty($filters['year'])) {
            $qb->andWhere($qb->expr()->eq('m.release_year',
                $qb->createNamedParameter((int)$filters['year'], IQueryBuilder::PARAM_INT)));
        }
        if (!empty($filters['platform'])) {
            // Filter to movies that have at least one watch on this platform.
            // Nested builder emits *PREFIX*-ed, correctly-quoted SQL; the platform
            // id is bound on the outer builder and referenced by placeholder name.
            // (createNamedParameter is called for its binding side effect — the
            // returned ':flt_platform' placeholder is what the subquery text uses.)
            $qb->createNamedParameter((int)$filters['platform'], IQueryBuilder::PARAM_INT, ':flt_platform');
            $sub = $this->db->getQueryBuilder();
            $sub->selectDistinct('pw.movie_id')
                ->from('moviedb_movie_watches', 'pw')
                ->where('pw.platform_id = :flt_platform');
            $qb->andWhere(
                $qb->expr()->in('m.id', $qb->createFunction('(' . $sub->getSQL() . ')'))
            );
        }
        if (!empty($filters['search'])) {
            $qb->andWhere($qb->expr()->iLike('m.title',
                $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($filters['search']) . '%')));
        }
        if (isset($filters['favorite']) && $filters['favorite']) {
            $qb->andWhere($qb->expr()->eq('m.is_favorite', $qb->createNamedParameter(true, IQueryBuilder::PARAM_BOOL)));
        }
    }

    public function findByTmdbId(int $libraryId, int $tmdbId): ?Movie {
        $qb = $this->db->getQueryBuilder();

        $qb->select(...self::COLUMNS)
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->andWhere($qb->expr()->eq('tmdb_id', $qb->createNamedParameter($tmdbId, IQueryBuilder::PARAM_INT)))
            ->setMaxResults(1);

        try {
            return $this->findEntity($qb);
        } catch (DoesNotExistException $e) {
            return null;
        }
    }

    /**
     * All movies of a library, unpaginated (used by export and import dedup).
     *
     * @return Movie[]
     */
    public function findAllByLibrary(int $libraryId): array {
        $qb = $this->db->getQueryBuilder();

        $qb->select(...self::COLUMNS)
            ->from($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)))
            ->orderBy('id', 'ASC');

        return $this->findEntities($qb);
    }

    /**
     * Delete all movie rows belonging to a library (used on library cascade delete).
     */
    public function deleteByLibrary(int $libraryId): void {
        $qb = $this->db->getQueryBuilder();

        $qb->delete($this->getTableName())
            ->where($qb->expr()->eq('library_id', $qb->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));

        $qb->executeStatement();
    }

    /**
     * Title search across libraries, for Nextcloud's search.
     *
     * @param int[] $libraryIds libraries the user can access
     * @return list<array<string, mixed>> id, library_id, title, release_year
     */
    public function searchByTitle(array $libraryIds, string $term, int $limit): array {
        if ($libraryIds === []) {
            return [];
        }
        $qb = $this->db->getQueryBuilder();
        $like = $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($term) . '%');

        $qb->select('id', 'library_id', 'title', 'release_year', 'poster_path')
            ->from($this->getTableName())
            ->where($qb->expr()->in('library_id', $qb->createNamedParameter($libraryIds, IQueryBuilder::PARAM_INT_ARRAY)))
            ->andWhere($qb->expr()->orX(
                $qb->expr()->iLike('title', $like),
                $qb->expr()->iLike('original_title', $like),
            ))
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
