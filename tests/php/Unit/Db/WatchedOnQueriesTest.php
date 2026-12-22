<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Db;

use OCA\MovieDB\Db\EpisodeMapper;
use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\IDBConnection;

/** The "what did I watch that day" queries: own entries, accessible libraries only. */
class WatchedOnQueriesTest extends TestCase {
    private SqlRecording $rec;

    private function db(): IDBConnection {
        $this->rec = new SqlRecording();
        $db = $this->createStub(IDBConnection::class);
        $db->method('getQueryBuilder')->willReturnCallback(fn () => new SqlRecordingQB($this->rec));
        return $db;
    }

    public function testMoviesAreLimitedToTheUserTheDayAndTheirLibraries(): void {
        $mapper = new MovieWatchMapper($this->db());
        $mapper->findMoviesWatchedOn('alice', '2026-12-21', [1, 2]);

        $sql = $this->rec->executed[0];
        $this->assertStringContainsString('w.user_id = :p', $sql);
        $this->assertStringContainsString('w.watched_at = :p', $sql);
        $this->assertStringContainsString('w.library_id', $sql);
        $this->assertContains([1, 2], $this->rec->params);
        $this->assertContains('alice', $this->rec->params);
    }

    public function testEpisodesAreLimitedToTheUsersShowsAndLibraries(): void {
        $mapper = new EpisodeMapper($this->db());
        $mapper->findWatchedOn('alice', '2026-12-21', [1]);

        $sql = $this->rec->executed[0];
        $this->assertStringContainsString('s.user_id = :p', $sql);
        $this->assertStringContainsString('e.watched = :p', $sql);
        $this->assertStringContainsString('s.library_id', $sql);
    }

    public function testWithoutALibraryNothingIsQueried(): void {
        $db = $this->db();

        $this->assertSame([], (new MovieWatchMapper($db))->findMoviesWatchedOn('alice', '2026-12-21', []));
        $this->assertSame([], (new EpisodeMapper($db))->findWatchedOn('alice', '2026-12-21', []));
        $this->assertSame([], $this->rec->executed);
    }
}
