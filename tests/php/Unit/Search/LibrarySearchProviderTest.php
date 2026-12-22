<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Search;

use OCA\MovieDB\Db\Library;
use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\MovieMapper;
use OCA\MovieDB\Db\SeriesMapper;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Search\LibrarySearchProvider;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\Search\ISearchQuery;

class LibrarySearchProviderTest extends TestCase {
    private const BASE = 'https://cloud.example/apps/moviedb/';

    private function library(int $id, string $name): Library {
        $library = new Library();
        $library->setId($id);
        $library->setName($name);
        return $library;
    }

    /**
     * @param Library[] $libraries
     * @param list<array<string, mixed>> $movies
     * @param list<array<string, mixed>> $series
     * @param list<array<string, mixed>> $watchlist
     */
    private function provider(array $libraries, array $movies = [], array $series = [], array $watchlist = []): LibrarySearchProvider {
        $l = $this->createStub(IL10N::class);
        $l->method('t')->willReturnArgument(0);
        $urls = $this->createStub(IURLGenerator::class);
        $urls->method('linkToRouteAbsolute')->willReturn(self::BASE);
        $urls->method('imagePath')->willReturn('/apps/moviedb/img/app-dark.svg');
        $libraryMapper = $this->createStub(LibraryMapper::class);
        $libraryMapper->method('findAccessible')->willReturn($libraries);
        $movieMapper = $this->createStub(MovieMapper::class);
        $movieMapper->method('searchByTitle')->willReturnCallback(
            fn (array $ids, string $term, int $max): array => array_slice($movies, 0, $max),
        );
        $seriesMapper = $this->createStub(SeriesMapper::class);
        $seriesMapper->method('searchByTitle')->willReturnCallback(
            fn (array $ids, string $term, int $max): array => array_slice($series, 0, $max),
        );
        $watchlistMapper = $this->createStub(WatchlistMapper::class);
        $watchlistMapper->method('searchByTitle')->willReturnCallback(
            fn (array $ids, string $term, int $max): array => array_slice($watchlist, 0, $max),
        );

        return new LibrarySearchProvider($l, $urls, $libraryMapper, $movieMapper, $seriesMapper, $watchlistMapper);
    }

    private function search(LibrarySearchProvider $provider, string $term, int $limit = 5, ?int $cursor = null): array {
        $user = $this->createStub(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $query = $this->createStub(ISearchQuery::class);
        $query->method('getTerm')->willReturn($term);
        $query->method('getLimit')->willReturn($limit);
        $query->method('getCursor')->willReturn($cursor);

        $result = $provider->search($user, $query)->jsonSerialize();
        $result['entries'] = array_map(static fn ($entry): array => $entry->jsonSerialize(), $result['entries']);
        return $result;
    }

    private function movie(int $id, string $title, int $libraryId = 1): array {
        return ['id' => (string)$id, 'library_id' => (string)$libraryId, 'title' => $title, 'release_year' => '1999'];
    }

    public function testListsMoviesShowsAndWatchlistWithLinksIntoTheApp(): void {
        $provider = $this->provider(
            [$this->library(1, 'Mine')],
            [$this->movie(7, 'Matrix')],
            [['id' => '3', 'library_id' => '1', 'title' => 'Matrix Stories', 'first_air_year' => null]],
            [['id' => '9', 'library_id' => '1', 'title' => 'Matrix 5', 'media_type' => 'movie', 'release_date' => '2027-05-01']],
        );

        $entries = $this->search($provider, 'matrix')['entries'];

        $this->assertSame(['Matrix', 'Matrix Stories', 'Matrix 5'], array_column($entries, 'title'));
        $this->assertSame(['Movie · 1999', 'TV show', 'Watchlist · Movie · 2027'], array_column($entries, 'subline'));
        $this->assertSame([
            self::BASE . '?found=movie-7#/movies/7?library=1',
            self::BASE . '?found=tv-3#/tv/3?library=1',
            self::BASE . '?found=watchlist-9#/watchlist?library=1&item=9',
        ], array_column($entries, 'resourceUrl'));
    }

    public function testShowsTheTmdbPosterAndOtherwiseTheAppIcon(): void {
        $provider = $this->provider(
            [$this->library(1, 'Mine')],
            [
                $this->movie(1, 'A') + ['poster_path' => '/abc.jpg'],
                $this->movie(2, 'B') + ['poster_path' => null],
                $this->movie(3, 'C') + ['poster_path' => 'https://elsewhere.example/c.jpg'],
            ],
        );

        $entries = $this->search($provider, 'x')['entries'];

        $this->assertSame(
            ['https://image.tmdb.org/t/p/w92/abc.jpg', '', ''],
            array_column($entries, 'thumbnailUrl'),
        );
        $this->assertSame('/apps/moviedb/img/app-dark.svg', $entries[1]['icon']);
    }

    public function testNamesTheLibraryWhenThereIsMoreThanOne(): void {
        $provider = $this->provider(
            [$this->library(1, 'Mine'), $this->library(2, 'Family')],
            [$this->movie(7, 'Matrix', 2)],
        );

        $this->assertSame('Movie · 1999 · Family', $this->search($provider, 'matrix')['entries'][0]['subline']);
    }

    public function testPagesRunOnAcrossTheKinds(): void {
        $provider = $this->provider(
            [$this->library(1, 'Mine')],
            [$this->movie(1, 'A'), $this->movie(2, 'B')],
            [['id' => '3', 'library_id' => '1', 'title' => 'C', 'first_air_year' => '2001']],
            [['id' => '4', 'library_id' => '1', 'title' => 'D', 'media_type' => 'series', 'release_date' => null]],
        );

        $first = $this->search($provider, 'x', 3);
        $second = $this->search($provider, 'x', 3, 3);

        $this->assertSame(['A', 'C', 'D'], array_column($first['entries'], 'title'));
        $this->assertSame('Watchlist · TV show', $first['entries'][2]['subline']);
        $this->assertTrue($first['isPaginated']);
        $this->assertSame(3, $first['cursor']);
        $this->assertSame(['B'], array_column($second['entries'], 'title'));
        $this->assertFalse($second['isPaginated']);
    }

    /** NC 33 and 34 never show more than 25 results, whatever follows. */
    public function testManyMoviesDoNotHideShowsAndTheWatchlist(): void {
        $provider = $this->provider(
            [$this->library(1, 'Mine')],
            array_map(fn (int $i): array => $this->movie($i, "Movie $i"), range(1, 30)),
            [['id' => '31', 'library_id' => '1', 'title' => 'Show', 'first_air_year' => '2001']],
            [['id' => '32', 'library_id' => '1', 'title' => 'Wish', 'media_type' => 'movie', 'release_date' => null]],
        );

        $titles = array_column($this->search($provider, 'x', 25)['entries'], 'title');

        $this->assertCount(25, $titles);
        $this->assertSame(['Movie 1', 'Show', 'Wish', 'Movie 2'], array_slice($titles, 0, 4));
    }

    public function testAnEmptyTermFindsNothing(): void {
        $provider = $this->provider([$this->library(1, 'Mine')], [$this->movie(1, 'A')]);

        $this->assertSame([], $this->search($provider, '   ')['entries']);
    }

    public function testComesFirstInsideTheApp(): void {
        $provider = $this->provider([]);

        $this->assertLessThan(
            $provider->getOrder('files.view.index', []),
            $provider->getOrder('moviedb.page.index', []),
        );
    }
}
