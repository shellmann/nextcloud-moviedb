<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Db;

use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\IDBConnection;

/**
 * Query shape of WatchlistMapper::findDueForReleaseCheck. Released titles
 * must never be asked again, and titles without a TMDB id cannot be asked.
 */
class WatchlistReleaseCheckQueryTest extends TestCase {
    private SqlRecording $rec;

    protected function setUp(): void {
        parent::setUp();
        $this->rec = new SqlRecording();
    }

    private function sql(): string {
        $db = $this->createStub(IDBConnection::class);
        $db->method('getQueryBuilder')->willReturnCallback(fn () => new SqlRecordingQB($this->rec));

        $rec = $this->rec;
        $mapper = new class ($db, $rec) extends WatchlistMapper {
            public function __construct(IDBConnection $db, private SqlRecording $rec) {
                parent::__construct($db);
            }

            protected function findEntities($qb): array {
                $this->rec->executed[] = $qb->getSQL();
                return [];
            }
        };
        $mapper->findDueForReleaseCheck(500, '2026-10-29');

        return end($this->rec->executed) ?: '';
    }

    public function testPicksItemsWithoutDateOrWithADateWithinTheCorrectionWindow(): void {
        $sql = $this->sql();

        $this->assertStringContainsString('tmdb_id IS NOT NULL', $sql);
        $this->assertStringContainsString('release_date IS NULL', $sql);
        $this->assertStringContainsString('release_date >= :', $sql);
        // today minus the 7-day correction window: a postponement shortly after the release is still noticed
        $this->assertContains('2026-10-22', $this->rec->params);
    }

    public function testNeverPicksReleasedTitles(): void {
        $this->assertStringNotContainsString('release_date <', $this->sql());
    }

    public function testPicksFilmsNotYetLookedUpInTheMembersCountryOnce(): void {
        $sql = $this->sql();

        // A film out for a long time stays due until its country was checked (NULL counts as not checked).
        $this->assertMatchesRegularExpression('/media_type = :\w+ AND \(release_region_checked_gen IS NULL OR release_region_checked_gen <> release_region_gen\)/', $sql);
        $this->assertContains('movie', $this->rec->params);
    }

    public function testRotatesThroughAllEntriesInsteadOfAlwaysTakingTheLowestIds(): void {
        $sql = $this->sql();

        // not looked at today yet ...
        $this->assertStringContainsString('release_checked_at IS NULL', $sql);
        $this->assertStringContainsString('release_checked_at <', $sql);
        $this->assertContains('2026-10-29 00:00:00', $this->rec->params);
        // ... never checked first, then the longest waiting, then by id
        $this->assertStringContainsString('CASE WHEN release_checked_at IS NULL THEN 0 ELSE 1 END ASC, release_checked_at ASC, id ASC', $sql);
        $this->assertStringContainsString('LIMIT 500', $sql);
    }

    private function mapper(): WatchlistMapper {
        $db = $this->createStub(IDBConnection::class);
        $db->method('getQueryBuilder')->willReturnCallback(fn () => new SqlRecordingQB($this->rec));
        return new WatchlistMapper($db);
    }

    public function testACheckOnlyCountsWhileItsCountryGenerationIsStillCurrent(): void {
        $this->mapper()->markRegionChecked(7, 3);

        $sql = $this->rec->executed[0];
        // A country change during the lookup bumped the generation: the update then matches no row.
        $this->assertSame(1, preg_match('/SET release_region_checked_gen = (:p\d+) WHERE id = :p\d+ AND release_region_gen = (:p\d+)/', $sql, $m));
        $this->assertSame(3, $this->rec->params[$m[1]]);
        $this->assertSame(3, $this->rec->params[$m[2]]);
    }

    public function testChangingTheCountryBumpsTheGenerationOfTheMembersFilmsInTheirLibrariesOnly(): void {
        $this->mapper()->bumpRegionGeneration('alice', [4, 5]);

        $sql = $this->rec->executed[0];
        $this->assertStringContainsString('SET release_region_gen = release_region_gen + 1', $sql);
        $this->assertMatchesRegularExpression('/release_checked_at = (:p\\d+)/', $sql); // due at the next run
        $this->assertStringContainsString('user_id = ', $sql);
        $this->assertStringContainsString('media_type = ', $sql);
        $this->assertMatchesRegularExpression('/library_id IN \(:p\d+\)/', $sql);
        $this->assertContains([4, 5], $this->rec->params);
    }

    public function testNoLibrariesNoUpdate(): void {
        $this->mapper()->bumpRegionGeneration('alice', []);

        $this->assertSame([], $this->rec->executed);
    }

    public function testAnOwnersCountryChangeBumpsEveryFilmInTheirLibraries(): void {
        $this->mapper()->bumpLibraryRegionGeneration([4, 5]);

        $sql = $this->rec->executed[0];
        $this->assertStringContainsString('SET release_region_gen = release_region_gen + 1', $sql);
        $this->assertStringNotContainsString('user_id', $sql);
        $this->assertMatchesRegularExpression('/library_id IN \(:p\d+\)/', $sql);
        $this->assertContains([4, 5], $this->rec->params);
    }

    public function testNoLibrariesNoLibraryWideUpdate(): void {
        $this->mapper()->bumpLibraryRegionGeneration([]);

        $this->assertSame([], $this->rec->executed);
    }

    public function testTheDateIsOnlyWrittenWhileTheGenerationIsStillCurrent(): void {
        $this->assertTrue($this->mapper()->updateReleaseDate(7, '2027-03-12', '2026-12-20 03:00:00', 3));

        $this->assertMatchesRegularExpression('/WHERE id = :p\d+ AND release_region_gen = (:p\d+)/', $this->rec->executed[0]);
        $this->assertContains(3, $this->rec->params);
    }

    public function testWithoutAGenerationTheDateIsWrittenUnconditionally(): void {
        $this->mapper()->updateReleaseDate(7, '2027-03-12', '2026-12-20 03:00:00');

        $this->assertStringNotContainsString('release_region_gen', $this->rec->executed[0]);
    }

    public function testTheDailyCheckMarkKeepsTheDueMarkOfACountryChangeThatCameInBetween(): void {
        $this->mapper()->markReleaseChecked(7, '2026-12-20 03:00:00', 3);

        $this->assertMatchesRegularExpression('/WHERE id = :p\d+ AND release_region_gen = :p\d+/', $this->rec->executed[0]);
    }
}
