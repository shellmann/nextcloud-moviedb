<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Db;

use OCA\MovieDB\Db\MovieMapper;
use OCA\MovieDB\Db\SeriesMapper;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\IDBConnection;

/** Nextcloud's search: titles of the accessible libraries only. */
class SearchByTitleQueriesTest extends TestCase {
    private SqlRecording $rec;

    private function db(): IDBConnection {
        $this->rec = new SqlRecording();
        $db = $this->createStub(IDBConnection::class);
        $db->method('getQueryBuilder')->willReturnCallback(fn () => new SqlRecordingQB($this->rec));
        $db->method('escapeLikeParameter')->willReturnCallback(
            static fn (string $term): string => addcslashes($term, '\\_%'),
        );
        return $db;
    }

    public function testSearchesTheGivenLibrariesWithTheTermTakenLiterally(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            (new $class($this->db()))->searchByTitle([1, 2], '100%', 6);

            $sql = $this->rec->executed[0];
            $this->assertStringContainsString('library_id IN', $sql, $class);
            $this->assertStringContainsString('poster_path', $sql, $class);
            $this->assertStringContainsString('title ILIKE', $sql, $class);
            $this->assertStringContainsString('LIMIT 6', $sql, $class);
            $this->assertContains([1, 2], $this->rec->params, $class);
            $this->assertContains('%100\\%%', $this->rec->params, $class);
        }
    }

    public function testMoviesAndShowsAreAlsoFoundByTheirOriginalTitle(): void {
        foreach ([MovieMapper::class, SeriesMapper::class] as $class) {
            (new $class($this->db()))->searchByTitle([1], 'x', 6);

            $this->assertStringContainsString('original_title ILIKE', $this->rec->executed[0], $class);
        }
    }

    public function testWithoutALibraryNothingIsQueried(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            $db = $this->db();

            $this->assertSame([], (new $class($db))->searchByTitle([], 'x', 6), $class);
            $this->assertSame([], $this->rec->executed, $class);
        }
    }
}
