<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Db\EpisodeMapper;
use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Service\LibraryService;
use OCA\MovieDB\Service\WatchedDayService;
use OCA\MovieDB\Tests\Unit\TestCase;

class WatchedDayServiceTest extends TestCase {
    public function testMoviesComeFirstAndEpisodesAreGroupedByShow(): void {
        $libraries = $this->createStub(LibraryService::class);
        $libraries->method('getAccessibleLibraryIds')->willReturn([1, 2]);
        $watches = $this->createMock(MovieWatchMapper::class);
        $watches->expects($this->once())->method('findMoviesWatchedOn')
            ->with('alice', '2026-12-21', [1, 2])
            ->willReturn([['movie_id' => '7', 'library_id' => '2', 'title' => 'Heat', 'rating' => null]]);
        $episodes = $this->createStub(EpisodeMapper::class);
        $episodes->method('findWatchedOn')->willReturn([
            ['series_id' => '3', 'library_id' => '1', 'title' => 'Dark', 'season_number' => '1', 'episode_number' => '2'],
            ['series_id' => '3', 'library_id' => '1', 'title' => 'Dark', 'season_number' => '1', 'episode_number' => '3'],
        ]);

        $watched = (new WatchedDayService($watches, $episodes, $libraries))->watchedOn('alice', '2026-12-21');

        $this->assertSame([
            ['type' => 'movie', 'id' => 7, 'libraryId' => 2, 'title' => 'Heat', 'rating' => null, 'episodes' => []],
            ['type' => 'series', 'id' => 3, 'libraryId' => 1, 'title' => 'Dark', 'rating' => null, 'episodes' => [
                ['season' => 1, 'episode' => 2],
                ['season' => 1, 'episode' => 3],
            ]],
        ], $watched);
    }
}
