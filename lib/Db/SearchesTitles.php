<?php

declare(strict_types=1);

namespace OCA\MovieDB\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * Title search that ignores case on every database, for Nextcloud's search and
 * the search of the lists.
 *
 * SQLite's LIKE ignores the case of ASCII letters only ("mäd" would miss
 * "MÄDCHEN"), so there a term with other characters is compared in PHP.
 */
trait SearchesTitles {
    private function comparesInPhp(string $term): bool {
        return preg_match('/[^\x00-\x7F]/', $term) === 1
            && $this->db->getDatabaseProvider() === IDBConnection::PLATFORM_SQLITE;
    }

    /**
     * The `search` filter of a list, as a condition: the query that uses it can
     * still sort, page and count in the database.
     *
     * @param string $alias prefix of the query's columns, e.g. 'm.' or ''
     */
    private function filterByTitle(IQueryBuilder $qb, string $alias, int $libraryId, string $term): void {
        if (!$this->comparesInPhp($term)) {
            $qb->andWhere($qb->expr()->iLike($alias . 'title',
                $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($term) . '%')));
            return;
        }

        $candidates = $this->db->getQueryBuilder();
        $candidates->select('id', 'title')
            ->from($this->getTableName())
            ->where($candidates->expr()->eq('library_id', $candidates->createNamedParameter($libraryId, IQueryBuilder::PARAM_INT)));
        $ids = array_map(
            static fn (array $row): int => (int)$row['id'],
            $this->rowsWithTitle($candidates, ['title'], $term, PHP_INT_MAX),
        );
        if ($ids === []) {
            // No title has this id, so the list stays empty
            $qb->andWhere($qb->expr()->eq($alias . 'id', $qb->createNamedParameter(0, IQueryBuilder::PARAM_INT)));
            return;
        }
        // Nextcloud allows 1000 values per list
        $qb->andWhere($qb->expr()->orX(...array_map(
            static fn (array $chunk) => $qb->expr()->in($alias . 'id', $qb->createNamedParameter($chunk, IQueryBuilder::PARAM_INT_ARRAY)),
            array_chunk($ids, 1000),
        )));
    }

    /**
     * Rows of the query with the term in one of the title columns.
     *
     * @param list<string> $columns must be selected by the query
     * @return list<array<string, mixed>>
     */
    private function rowsWithTitle(IQueryBuilder $qb, array $columns, string $term, int $limit): array {
        $inPhp = $this->comparesInPhp($term);
        if (!$inPhp) {
            $like = $qb->createNamedParameter('%' . $this->db->escapeLikeParameter($term) . '%');
            $qb->andWhere($qb->expr()->orX(...array_map(
                static fn (string $column) => $qb->expr()->iLike($column, $like),
                $columns,
            )))->setMaxResults($limit);
        }

        $result = $qb->executeQuery();
        $rows = [];
        while (count($rows) < $limit && ($row = $result->fetch()) !== false) {
            $matches = !$inPhp || array_filter(
                $columns,
                static fn (string $column): bool => mb_stripos((string)($row[$column] ?? ''), $term) !== false,
            ) !== [];
            if ($matches) {
                $rows[] = $row;
            }
        }
        $result->closeCursor();

        return $rows;
    }
}
