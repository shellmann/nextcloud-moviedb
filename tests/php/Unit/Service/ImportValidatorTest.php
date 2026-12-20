<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Service\ImportValidator;
use OCA\MovieDB\Tests\Unit\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;

class ImportValidatorTest extends TestCase {
    private ImportValidator $validator;

    protected function setUp(): void {
        parent::setUp();
        $this->validator = new ImportValidator();
    }

    private function file(array $overrides = []): array {
        return array_merge(['app' => 'moviedb', 'formatVersion' => 1], $overrides);
    }

    public function testRejectsForeignFile(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->validator->validate(['app' => 'other', 'formatVersion' => 1]);
    }

    public function testRejectsNewerFormatVersion(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('newer version');
        $this->validator->validate($this->file(['formatVersion' => 2]));
    }

    public function testRejectsNonIntegerVersion(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->validator->validate($this->file(['formatVersion' => '1']));
    }

    public function testRejectsSectionThatIsNotAList(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->validator->validate($this->file(['movies' => ['a' => 1]]));
    }

    public function testRejectsTooManyMovies(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->validator->validate($this->file([
            'movies' => array_fill(0, ImportValidator::MAX_MOVIES + 1, ['title' => 'x']),
        ]));
    }

    public function testEmptyFileIsValid(): void {
        $r = $this->validator->validate($this->file());
        $this->assertSame([], $r['movies']);
        $this->assertSame([], $r['series']);
        $this->assertSame([], $r['watchlist']);
    }

    public function testMovieIsRebuiltFromKnownFieldsOnly(): void {
        $r = $this->validator->validate($this->file(['movies' => [[
            'id' => 99, 'userId' => 'mallory', 'libraryId' => 7, 'evil' => 'x',
            'tmdbId' => 603, 'title' => '  The Matrix ', 'releaseDate' => '1999-03-31',
            'posterPath' => '/abc.jpg', 'isFavorite' => true,
            'watches' => [['watchedAt' => '2024-01-02', 'rating' => 9, 'platform' => 'Netflix']],
        ]]]));

        $movie = $r['movies'][0];
        $this->assertSame('The Matrix', $movie['title']);
        $this->assertSame(603, $movie['tmdbId']);
        $this->assertSame(1999, $movie['releaseYear']);
        $this->assertTrue($movie['isFavorite']);
        foreach (['id', 'userId', 'libraryId', 'evil'] as $forbidden) {
            $this->assertArrayNotHasKey($forbidden, $movie);
        }
        $this->assertSame('netflix', strtolower($r['platforms'][0]['name']));
    }

    public function testMovieWithoutTitleIsSkippedAndCounted(): void {
        $r = $this->validator->validate($this->file(['movies' => [['tmdbId' => 1], 'junk', ['title' => 'Ok']]]));
        $this->assertCount(1, $r['movies']);
        $this->assertSame(2, $r['invalid']['movies']);
    }

    #[DataProvider('badPathProvider')]
    public function testMaliciousImagePathsAreDropped(string $path): void {
        $r = $this->validator->validate($this->file(['movies' => [['title' => 'A', 'posterPath' => $path]]]));
        $this->assertNull($r['movies'][0]['posterPath']);
    }

    public static function badPathProvider(): array {
        return [
            'traversal' => ['/../etc/passwd'],
            'url' => ['http://evil.example/x.jpg'],
            'markup' => ['<script>alert(1)</script>.jpg'],
            'subdir' => ['/a/b.jpg'],
            'bad extension' => ['/abc.php'],
        ];
    }

    public function testTextIsKeptAsPlainTextAndLengthCapped(): void {
        $r = $this->validator->validate($this->file(['movies' => [[
            'title' => str_repeat('a', 600),
            'director' => '<script>alert(1)</script>',
        ]]]));
        $this->assertSame(512, mb_strlen($r['movies'][0]['title']));
        $this->assertSame('<script>alert(1)</script>', $r['movies'][0]['director']);
    }

    #[DataProvider('badRatingProvider')]
    public function testWatchWithInvalidRatingIsDropped(mixed $rating): void {
        $r = $this->validator->validate($this->file(['movies' => [[
            'title' => 'A', 'watches' => [['watchedAt' => '2024-01-01', 'rating' => $rating]],
        ]]]));
        $this->assertSame([], $r['movies'][0]['watches']);
        $this->assertSame(1, $r['invalid']['watches']);
    }

    public static function badRatingProvider(): array {
        return [[0], [11], [-3], ['9'], [5.5]];
    }

    public function testNullRatingIsAllowed(): void {
        $r = $this->validator->validate($this->file(['movies' => [[
            'title' => 'A', 'watches' => [['watchedAt' => '2024-01-01', 'rating' => null]],
        ]]]));
        $this->assertCount(1, $r['movies'][0]['watches']);
        $this->assertNull($r['movies'][0]['watches'][0]['rating']);
    }

    public function testInvalidDatesBecomeNull(): void {
        $r = $this->validator->validate($this->file(['movies' => [[
            'title' => 'A', 'releaseDate' => '2024-02-31',
            'watches' => [['watchedAt' => 'yesterday']],
        ]]]));
        $this->assertNull($r['movies'][0]['releaseDate']);
        $this->assertNull($r['movies'][0]['watches'][0]['watchedAt']);
    }

    public function testSeriesWithEpisodesAndWatch(): void {
        $r = $this->validator->validate($this->file(['series' => [[
            'tmdbId' => 1396, 'title' => 'Breaking Bad', 'firstAirDate' => '2008-01-20',
            'watch' => ['rating' => 10, 'watchedAt' => '2024-05-01', 'platform' => 'Netflix'],
            'episodes' => [
                ['season' => 1, 'episode' => 1, 'name' => 'Pilot', 'watched' => true],
                ['season' => 'x', 'episode' => 2],
                ['season' => 1, 'episode' => 3, 'stillPath' => '/../x.jpg'],
            ],
        ]]]));

        $s = $r['series'][0];
        $this->assertSame(2008, $s['firstAirYear']);
        $this->assertSame(10, $s['watch']['rating']);
        $this->assertCount(2, $s['episodes']);
        $this->assertTrue($s['episodes'][0]['watched']);
        $this->assertNull($s['episodes'][1]['stillPath']);
        $this->assertSame(1, $r['invalid']['episodes']);
    }

    public function testEpisodeWatchedDayIsKeptOnlyForWatchedEpisodes(): void {
        $r = $this->validator->validate($this->file(['series' => [[
            'title' => 'Show',
            'episodes' => [
                ['season' => 1, 'episode' => 1, 'watched' => true, 'watchedAt' => '2019-05-04'],
                ['season' => 1, 'episode' => 2, 'watched' => true, 'watchedAt' => 'yesterday'],
                ['season' => 1, 'episode' => 3, 'watched' => true],
                ['season' => 1, 'episode' => 4, 'watched' => false, 'watchedAt' => '2019-05-04'],
            ],
        ]]]));

        $eps = $r['series'][0]['episodes'];
        $this->assertSame('2019-05-04', $eps[0]['watchedAt']);
        $this->assertNull($eps[1]['watchedAt']);
        $this->assertNull($eps[2]['watchedAt']);
        $this->assertNull($eps[3]['watchedAt']);
    }

    public function testStoppedWatchingIsKeptAndDefaultsToFalse(): void {
        $r = $this->validator->validate($this->file(['series' => [
            ['title' => 'Dropped', 'stoppedWatching' => true],
            ['title' => 'Old export'],
            ['title' => 'Junk', 'stoppedWatching' => 'yes'],
        ]]));

        $this->assertSame([true, false, false], array_column($r['series'], 'stoppedWatching'));
    }

    public function testWatchlistRejectsUnknownMediaType(): void {
        $r = $this->validator->validate($this->file(['watchlist' => [
            ['title' => 'A', 'mediaType' => 'series', 'priority' => 2],
            ['title' => 'B', 'mediaType' => 'tv'],
            ['title' => 'C'],
        ]]));
        $this->assertCount(2, $r['watchlist']);
        $this->assertSame('movie', $r['watchlist'][1]['mediaType']);
        $this->assertSame(1, $r['invalid']['watchlist']);
    }

    public function testWatchlistFallsBackToNowForBadAddedAt(): void {
        $r = $this->validator->validate($this->file(['watchlist' => [['title' => 'A', 'addedAt' => 'nope']]]));
        $this->assertMatchesRegularExpression('/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/', $r['watchlist'][0]['addedAt']);
    }

    public function testPlatformsAreMergedFromListAndWatches(): void {
        $r = $this->validator->validate($this->file([
            'platforms' => [['name' => 'My Cinema', 'icon' => 'film']],
            'movies' => [['title' => 'A', 'watches' => [['platform' => 'my cinema'], ['platform' => 'Disney+']]]],
        ]));
        $names = array_column($r['platforms'], 'name');
        sort($names);
        $this->assertSame(['Disney+', 'My Cinema'], $names);
    }

    #[DataProvider('sectionLimitProvider')]
    public function testRejectsTooManyEntriesPerSection(string $section, int $limit): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->validator->validate($this->file([$section => array_fill(0, $limit + 1, ['title' => 'x', 'name' => 'x'])]));
    }

    public static function sectionLimitProvider(): array {
        return [
            'series' => ['series', ImportValidator::MAX_SERIES],
            'watchlist' => ['watchlist', ImportValidator::MAX_WATCHLIST],
            'platforms' => ['platforms', ImportValidator::MAX_PLATFORMS],
        ];
    }

    public function testSectionExactlyAtTheLimitIsAccepted(): void {
        $r = $this->validator->validate($this->file([
            'platforms' => array_fill(0, ImportValidator::MAX_PLATFORMS, ['name' => 'x']),
        ]));
        $this->assertCount(1, $r['platforms']); // same name, merged
    }

    public function testRejectsShowWithTooManyEpisodes(): void {
        $this->expectException(\InvalidArgumentException::class);
        $this->validator->validate($this->file(['series' => [[
            'title' => 'Endless',
            'episodes' => array_fill(0, ImportValidator::MAX_EPISODES_PER_SERIES + 1, ['season' => 1, 'episode' => 1]),
        ]]]));
    }

    public function testRejectsTooManyEpisodesAcrossAllShows(): void {
        // Validating ~200k episodes needs far more than the 128 MB CLI default.
        // Not restored afterwards: PHP refuses to lower it below current usage.
        ini_set('memory_limit', '1G');
        $show = [
            'title' => 'Big',
            'episodes' => array_fill(0, ImportValidator::MAX_EPISODES_PER_SERIES, ['season' => 1, 'episode' => 1]),
        ];
        $shows = intdiv(ImportValidator::MAX_EPISODES_TOTAL, ImportValidator::MAX_EPISODES_PER_SERIES) + 1;

        $this->expectException(\InvalidArgumentException::class);
        $this->expectExceptionMessage('too many episodes');
        $this->validator->validate($this->file(['series' => array_fill(0, $shows, $show)]));
    }

    public function testExtraWatchesBeyondTheLimitAreDroppedNotFatal(): void {
        $r = $this->validator->validate($this->file(['movies' => [[
            'title' => 'Rewatched',
            'watches' => array_fill(0, ImportValidator::MAX_WATCHES_PER_MOVIE + 5, ['rating' => 5]),
        ]]]));
        $this->assertCount(ImportValidator::MAX_WATCHES_PER_MOVIE, $r['movies'][0]['watches']);
    }

    public function testGenreIdsKeepOnlyPositiveIntegersAndAreCapped(): void {
        $r = $this->validator->validate($this->file(['movies' => [
            ['title' => 'Mixed', 'genreIds' => [28, '12', 0, -3, 1.5, null, 878]],
            ['title' => 'Many', 'genreIds' => range(1, 80)],
            ['title' => 'Object', 'genreIds' => ['a' => 1]],
            ['title' => 'Scalar', 'genreIds' => 28],
        ]]));
        $this->assertSame([28, 878], $r['movies'][0]['genreIds']);
        $this->assertCount(50, $r['movies'][1]['genreIds']);
        $this->assertNull($r['movies'][2]['genreIds']);
        $this->assertNull($r['movies'][3]['genreIds']);
    }

    public function testNewSeriesFieldsAreKeptSanitizedAndDefaultToNull(): void {
        $r = $this->validator->validate($this->file(['series' => [
            ['title' => 'New', 'seriesType' => 'Scripted', 'tmdbRating' => 84, 'tmdbVoteCount' => 10,
                'networks' => [['name' => 'HBO', 'logoPath' => '/hbo.png', 'x' => 1], ['name' => 'Bad', 'logoPath' => '../x'], ['logoPath' => '/a.png'], 'junk']],
            ['title' => 'Old export'],
            ['title' => 'Out of range', 'tmdbRating' => 500, 'networks' => 'nope'],
        ]]));
        $this->assertSame('Scripted', $r['series'][0]['seriesType']);
        $this->assertSame([['name' => 'HBO', 'logoPath' => '/hbo.png'], ['name' => 'Bad', 'logoPath' => null]], $r['series'][0]['networks']);
        $this->assertSame(84, $r['series'][0]['tmdbRating']);
        $this->assertNull($r['series'][1]['seriesType']);
        $this->assertNull($r['series'][1]['networks']);
        $this->assertNull($r['series'][2]['tmdbRating']);
        $this->assertNull($r['series'][2]['networks']);
    }

    public function testCastKeepsValidActorsOnlyAndIsCapped(): void {
        $actors = [
            ['name' => 'Keanu Reeves', 'character' => 'Neo', 'profilePath' => '/abc.jpg', 'extra' => 'dropped'],
            ['character' => 'No Name'],
            'not an actor',
            ['name' => 'Evil', 'profilePath' => '../../etc/passwd'],
        ];
        $r = $this->validator->validate($this->file(['movies' => [
            ['title' => 'Cast', 'castData' => $actors],
            ['title' => 'Crowd', 'castData' => array_fill(0, 80, ['name' => 'Extra'])],
            ['title' => 'Object', 'castData' => ['name' => 'Solo']],
        ]]));

        $this->assertSame(
            [
                ['name' => 'Keanu Reeves', 'character' => 'Neo', 'profilePath' => '/abc.jpg'],
                ['name' => 'Evil', 'character' => null, 'profilePath' => null],
            ],
            $r['movies'][0]['castData']
        );
        $this->assertCount(50, $r['movies'][1]['castData']);
        $this->assertNull($r['movies'][2]['castData']);
    }

    public function testControlCharactersAreStrippedButLayoutIsKept(): void {
        $r = $this->validator->validate($this->file(['movies' => [
            [
                'title' => "Nul\0Byte\x07",
                'overview' => "line one\nline two\ttabbed\r\nwindows \x1B[31mred\x7F",
                'watches' => [['review' => "a\0b", 'platform' => "Net\0flix"]],
            ],
            ['title' => "\0\0"],
        ]]));

        $this->assertCount(1, $r['movies']);
        $this->assertSame('NulByte', $r['movies'][0]['title']);
        $this->assertSame("line one\nline two\ttabbed\r\nwindows [31mred", $r['movies'][0]['overview']);
        $this->assertSame('ab', $r['movies'][0]['watches'][0]['review']);
        $this->assertSame('Netflix', $r['movies'][0]['watches'][0]['platform']);
        $this->assertSame(1, $r['invalid']['movies']);
    }

    public function testTheNoTypeMarkerSurvivesAnImport(): void {
        $r = $this->validator->validate($this->file(['series' => [['title' => 'Typeless', 'seriesType' => '']]]));
        $this->assertSame('', $r['series'][0]['seriesType']);
    }
}
