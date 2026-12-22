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

    private function db(string $provider = IDBConnection::PLATFORM_MYSQL): IDBConnection {
        $this->rec = new SqlRecording();
        $db = $this->createStub(IDBConnection::class);
        $db->method('getDatabaseProvider')->willReturn($provider);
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

    /** SQLite's LIKE would not find "MÄDCHEN" for "mäd". */
    public function testSqliteComparesOtherThanAsciiLettersItself(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            $db = $this->db(IDBConnection::PLATFORM_SQLITE);
            $this->rec->resultSets = [[
                ['id' => 1, 'title' => 'Das MÄDCHEN', 'original_title' => null],
                ['id' => 2, 'title' => 'Something else', 'original_title' => null],
                ['id' => 3, 'title' => 'Mädchen Amick', 'original_title' => null],
                ['id' => 4, 'title' => 'Mädchenjahre', 'original_title' => null],
            ]];

            $rows = (new $class($db))->searchByTitle([1], 'mäd', 2);

            $this->assertSame([1, 3], array_column($rows, 'id'), $class);
            $this->assertStringNotContainsString('ILIKE', $this->rec->executed[0], $class);
            $this->assertStringNotContainsString('LIMIT', $this->rec->executed[0], $class);
        }
    }

    public function testSqliteLeavesAsciiTermsToTheDatabase(): void {
        (new MovieMapper($this->db(IDBConnection::PLATFORM_SQLITE)))->searchByTitle([1], 'mad', 2);

        $this->assertStringContainsString('ILIKE', $this->rec->executed[0]);
    }

    /** The list search pages and counts in the database, so it narrows by id. */
    public function testSqliteListSearchNarrowsByTheMatchingIds(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            $db = $this->db(IDBConnection::PLATFORM_SQLITE);
            $this->rec->resultSets = [
                [['id' => '4', 'title' => 'MÄDCHEN'], ['id' => '5', 'title' => 'Other'], ['id' => '6', 'title' => 'Mädchenjahre']],
                [['count' => '2']],
            ];

            $this->assertSame(2, (new $class($db))->countAll(1, ['search' => 'mäd']), $class);
            $this->assertStringContainsString('IN (4,6)', $this->rec->executed[1], $class);
            $this->assertStringNotContainsString('ILIKE', $this->rec->executed[1], $class);
        }
    }

    /** Older SQLite versions allow 999 bound values in a statement. */
    public function testSqliteListSearchBindsNoValuePerMatch(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            $db = $this->db(IDBConnection::PLATFORM_SQLITE);
            $this->rec->resultSets = [
                array_map(static fn (int $id): array => ['id' => $id, 'title' => 'Mädchen'], range(1, 1500)),
                [['count' => '1500']],
            ];

            (new $class($db))->countAll(1, ['search' => 'mäd']);

            $this->assertLessThan(10, count($this->rec->params, COUNT_RECURSIVE), $class);
            $this->assertStringContainsString(',1499,1500)', $this->rec->executed[1], $class);
        }
    }

    public function testSqliteListSearchWithoutAMatchFindsNothing(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            $db = $this->db(IDBConnection::PLATFORM_SQLITE);
            $this->rec->resultSets = [[['id' => '4', 'title' => 'Other']], [['count' => '0']]];

            (new $class($db))->countAll(1, ['search' => 'ñ']);

            $this->assertMatchesRegularExpression('/\\bid = /', $this->rec->executed[1], $class);
            $this->assertContains(0, $this->rec->params, $class);
        }
    }

    public function testOtherDatabasesSearchTheListWithLike(): void {
        foreach ([MovieMapper::class, SeriesMapper::class, WatchlistMapper::class] as $class) {
            (new $class($this->db()))->countAll(1, ['search' => 'mäd']);

            $this->assertCount(1, $this->rec->executed, $class);
            $this->assertStringContainsString('ILIKE', $this->rec->executed[0], $class);
        }
    }
}
