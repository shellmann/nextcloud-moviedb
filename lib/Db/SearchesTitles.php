<?php

declare(strict_types=1);

namespace OCA\MovieDB\Db;

use OCP\DB\QueryBuilder\IQueryBuilder;
use OCP\IDBConnection;

/**
 * Title search for Nextcloud's search, ignoring case on every database.
 */
trait SearchesTitles {
    /**
     * Rows of the query with the term in one of the title columns.
     *
     * SQLite's LIKE ignores the case of ASCII letters only ("mäd" would miss
     * "MÄDCHEN"), so there a term with other characters is compared in PHP.
     *
     * @param list<string> $columns must be selected by the query
     * @return list<array<string, mixed>>
     */
    private function rowsWithTitle(IQueryBuilder $qb, array $columns, string $term, int $limit): array {
        $inPhp = preg_match('/[^\x00-\x7F]/', $term) === 1
            && $this->db->getDatabaseProvider() === IDBConnection::PLATFORM_SQLITE;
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
