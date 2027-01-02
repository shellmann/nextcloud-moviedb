<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Db;

use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\IDBConnection;

/**
 * PostgreSQL sorts NULL first in descending order, the other databases last. The
 * first viewing is the one the edit page changes, so the order must not depend on it.
 */
class MovieWatchOrderTest extends TestCase {
    public function testViewingsWithoutADateComeLastOnEveryDatabase(): void {
        $rec = new SqlRecording();
        $db = $this->createStub(IDBConnection::class);
        $db->method('getQueryBuilder')->willReturnCallback(fn () => new SqlRecordingQB($rec));
        // QBMapper::findEntities is a stub that runs nothing, so capture the query there.
        $mapper = new class ($db, $rec) extends MovieWatchMapper {
            public function __construct(IDBConnection $db, private SqlRecording $rec) {
                parent::__construct($db);
            }

            protected function findEntities($qb): array {
                $this->rec->executed[] = $qb->getSQL();
                return [];
            }
        };

        $mapper->findByMovie(1, 7);

        $this->assertStringEndsWith(
            'ORDER BY CASE WHEN watched_at IS NULL THEN 1 ELSE 0 END ASC, watched_at DESC, id DESC',
            end($rec->executed)
        );
    }
}
