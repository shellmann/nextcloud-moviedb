<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Db\WatchlistItem;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Service\WatchlistReleaseService;
use OCA\MovieDB\Tests\Unit\TestCase;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\MockObject\Stub;

class WatchlistReleaseServiceTest extends TestCase {
    private WatchlistMapper&Stub $mapper;
    private TmdbService&Stub $tmdb;
    private ?WatchlistReleaseService $service = null;

    protected function setUp(): void {
        parent::setUp();
        $this->mapper = $this->createStub(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $this->tmdb = $this->createStub(TmdbService::class);
    }

    private function service(): WatchlistReleaseService {
        return $this->service ??= new WatchlistReleaseService($this->mapper, $this->tmdb);
    }

    private function item(?string $releaseDate, string $mediaType = 'movie', ?int $tmdbId = 42): WatchlistItem {
        $i = new WatchlistItem();
        $i->setId(1);
        $i->setTmdbId($tmdbId);
        $i->setMediaType($mediaType);
        $i->setReleaseDate($releaseDate);
        return $i;
    }

    public function testTakesOverANewDateAndMarksItAsNews(): void {
        $this->tmdb = $this->createMock(TmdbService::class);
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item(null);
        $this->tmdb->expects($this->atLeastOnce())->method('getMovieDetails')->with(42, 'owner', 'de-DE')->willReturn(['release_date' => '2027-03-12']);
        $this->mapper->expects($this->once())->method('updateReleaseDate')->with((int)$item->getId(), '2027-03-12', $this->anything());

        $this->assertTrue($this->service()->refresh($item, 'owner', 'de-DE'));
        $this->assertSame('2027-03-12', $item->getReleaseDate());
        $this->assertTrue($item->hasReleaseDateNews());
    }

    public function testAFilmTakesTheDateOfTheChosenCountry(): void {
        $this->tmdb = $this->createMock(TmdbService::class);
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12');
        $this->tmdb->expects($this->atLeastOnce())->method('getMovieDetails')->with(42, 'owner', 'en-US', true, 'GB')
            ->willReturn(['release_date' => '2027-03-12', 'regional_release_date' => '2027-03-19']);
        $this->mapper->expects($this->once())->method('updateReleaseDate')->with((int)$item->getId(), '2027-03-19', $this->anything());

        $this->assertTrue($this->service()->refresh($item, 'owner', 'en-US', 'GB'));
        $this->assertSame('2027-03-19', $item->getReleaseDate());
    }

    public function testAFilmWithoutADateInTheCountryKeepsTheGlobalOne(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item(null);
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-03-12', 'regional_release_date' => null]);
        $this->mapper->expects($this->once())->method('updateReleaseDate')->with((int)$item->getId(), '2027-03-12', $this->anything());

        $this->assertTrue($this->service()->refresh($item, 'owner', 'en-US', 'GB'));
    }

    public function testWithoutACountryTheRegionalDateIsIgnored(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12');
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-03-12', 'regional_release_date' => '2027-03-19']);
        $this->mapper->expects($this->never())->method('updateReleaseDate');

        $this->assertFalse($this->service()->refresh($item, 'owner', 'en-US'));
    }

    public function testShowsKeepTheirFirstAirDateWhateverTheCountry(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12', 'series');
        $this->tmdb->method('getSeriesDetails')->willReturn(['first_air_date' => '2027-03-12']);
        $this->mapper->expects($this->never())->method('updateReleaseDate');

        $this->assertFalse($this->service()->refresh($item, 'owner', 'en-US', 'GB'));
    }

    public function testTakesOverAMovedDate(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12');
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-06-01']);
        $this->mapper->expects($this->once())->method('updateReleaseDate');

        $this->assertTrue($this->service()->refresh($item, 'owner', 'de-DE'));
        $this->assertSame('2027-06-01', $item->getReleaseDate());
        $this->assertTrue($item->hasReleaseDateNews());
    }

    public function testDoesNothingWhenTheDateIsTheSame(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12');
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-03-12']);
        $this->mapper->expects($this->never())->method('updateReleaseDate');

        $this->assertFalse($this->service()->refresh($item, 'owner', 'de-DE'));
        $this->assertFalse($item->hasReleaseDateNews());
    }

    #[DataProvider('noDateProvider')]
    public function testKeepsTheStoredDateWhenTmdbHasNone(array $details): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12');
        $this->tmdb->method('getMovieDetails')->willReturn($details);
        $this->mapper->expects($this->never())->method('updateReleaseDate');

        $this->assertFalse($this->service()->refresh($item, 'owner', 'de-DE'));
        $this->assertSame('2027-03-12', $item->getReleaseDate());
    }

    public static function noDateProvider(): array {
        return [
            'empty string' => [['release_date' => '']],
            'missing' => [[]],
            'garbage' => [['release_date' => 'soon']],
        ];
    }

    public function testUsesTheFirstAirDateForSeries(): void {
        $this->tmdb = $this->createMock(TmdbService::class);
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item(null, 'series');
        $this->tmdb->expects($this->never())->method('getMovieDetails');
        $this->tmdb->expects($this->atLeastOnce())->method('getSeriesDetails')->with(42, 'owner', 'de-DE')->willReturn(['first_air_date' => '2027-01-15']);
        $this->mapper->expects($this->once())->method('updateReleaseDate');

        $this->assertTrue($this->service()->refresh($item, 'owner', 'de-DE'));
        $this->assertSame('2027-01-15', $item->getReleaseDate());
    }

    public function testIgnoresItemsWithoutTmdbId(): void {
        $this->tmdb = $this->createMock(TmdbService::class);
        $this->tmdb->expects($this->never())->method('getMovieDetails');

        $this->assertFalse($this->service()->refresh($this->item(null, 'movie', null), 'owner', 'de-DE'));
    }

    public function testAPostponedTitleThatWasAlreadyAnnouncedIsAnnouncedAgain(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('updateReleaseDate')->willReturn(true);
        $item = $this->item('2027-03-12');
        $item->setReleaseNotifiedAt('2027-03-12 08:00:00');
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-06-01']);
        // one statement moves the date AND forgets the announcement: nothing can slip in between
        $this->mapper->expects($this->once())->method('updateReleaseDate')->with((int)$item->getId(), '2027-06-01', $this->anything());

        $this->service()->refresh($item, 'owner', 'de-DE');

        $this->assertNull($item->getReleaseNotifiedAt());
    }

    public function testTheDateIsOnlyWrittenForTheCountryGenerationTheLookupStartedWith(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $item = $this->item(null);
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-03-12']);
        $this->mapper->expects($this->once())->method('updateReleaseDate')->with(1, '2027-03-12', $this->anything(), 4)->willReturn(true);

        $this->assertTrue($this->service()->refresh($item, 'owner', 'de-DE', 'GB', 4));
    }

    public function testALookupForAnOutdatedCountryWritesNothingAndChangesNothing(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $item = $this->item('2027-01-01');
        $item->setReleaseNotifiedAt('2027-01-01 08:00:00');
        $this->tmdb->method('getMovieDetails')->willReturn(['release_date' => '2027-03-12']);
        // The country changed while TMDB was asked: the update matches no row.
        $this->mapper->expects($this->once())->method('updateReleaseDate')->willReturn(false);

        $this->assertFalse($this->service()->refresh($item, 'owner', 'de-DE', 'GB', 4));
        $this->assertSame('2027-01-01', $item->getReleaseDate());
        $this->assertSame('2027-01-01 08:00:00', $item->getReleaseNotifiedAt());
        $this->assertFalse($item->hasReleaseDateNews());
    }
}
