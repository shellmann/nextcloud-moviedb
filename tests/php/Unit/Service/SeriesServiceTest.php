<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Db\Episode;
use OCA\MovieDB\Db\EpisodeMapper;
use OCA\MovieDB\Db\MovieWatch;
use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Db\PlatformMapper;
use OCA\MovieDB\Db\Series;
use OCA\MovieDB\Db\SeriesMapper;
use OCA\MovieDB\Service\ImportLockedException;
use OCA\MovieDB\Service\ImportLockService;
use OCA\MovieDB\Service\ReleaseNotificationService;
use OCA\MovieDB\Service\SeriesService;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IDBConnection;

/**
 * Unit tests for SeriesService — the episode-level TV layer.
 *
 * Model (v1.3.0, series-owned metadata): the TV show carries its own
 * rating/platform/language/date in a single series-level watch row
 * (series_id set, episode_id NULL). Episodes are a pure watched/unwatched
 * boolean flag on moviedb_episodes. Progress is derived from that flag;
 * mark-watched flips it (no per-episode watch rows).
 */
class SeriesServiceTest extends TestCase {
    private SeriesMapper $mapper;
    private EpisodeMapper $episodeMapper;
    private MovieWatchMapper $watchMapper;
    private PlatformMapper $platformMapper;
    private TmdbService $tmdbService;
    private IDBConnection $db;
    private ?SeriesService $service = null;

    private const LIBRARY_ID = 1;

    protected function setUp(): void {
        parent::setUp();

        $this->mapper = $this->createStub(SeriesMapper::class);
        $this->episodeMapper = $this->createStub(EpisodeMapper::class);
        $this->platformMapper = $this->createStub(PlatformMapper::class);
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->db = $this->createStub(IDBConnection::class);

        // Default: no series-level watch metadata. findWithProgress tests that
        // assert on the rollup re-stub via stubSummary().
        $this->stubSummary();
    }

    /**
     * Stub the series-level watch summary used by findWithProgress. Called once
     * in setUp with nulls; tests needing real values re-create the double;
     * pass mock: true when the test sets expectations on the watch mapper.
     */
    private function stubSummary(
        ?string $watchedAt = null,
        ?int $rating = null,
        ?int $platformId = null,
        ?string $languageWatched = null,
        ?string $review = null,
        bool $mock = false,
    ): void {
        $this->watchMapper = $mock ? $this->createMock(MovieWatchMapper::class) : $this->createStub(MovieWatchMapper::class);
        $this->watchMapper->method('getSeriesWatchSummary')->willReturn([
            'watchedAt' => $watchedAt,
            'rating' => $rating,
            'platformId' => $platformId,
            'languageWatched' => $languageWatched,
            'review' => $review,
        ]);
        $this->service = null;
    }

    private function service(): SeriesService {
        return $this->service ??= new SeriesService(
            $this->mapper,
            $this->episodeMapper,
            $this->watchMapper,
            $this->platformMapper,
            $this->tmdbService,
            $this->db,
        );
    }

    // ---- findWithProgress: derived aggregation from the watched flag ----

    public function testProgressExcludesSpecialsAndUnaired(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper = $this->createMock(SeriesMapper::class);
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        // Season 0 special (aired, watched), S1E1 aired+watched, S1E2 aired+
        // unwatched, S1E3 unaired. Denominator = aired non-specials = 2,
        // watched = 1 → 50%. The watched special must NOT count.
        $episodes = [
            $this->makeEpisode(10, $seriesId, 0, 1, '2000-01-01', true),  // special, watched — ignored
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),  // aired, watched
            $this->makeEpisode(12, $seriesId, 1, 2, '2000-01-03', false), // aired, unwatched
            $this->makeEpisode(13, $seriesId, 1, 3, '2999-01-01', false), // unaired
        ];

        $this->mapper->expects($this->atLeastOnce())->method('find')->with($seriesId, self::LIBRARY_ID)->willReturn($series);
        $this->episodeMapper->expects($this->atLeastOnce())->method('findBySeries')->with($seriesId)->willReturn($episodes);

        $result = $this->service()->findWithProgress($seriesId, self::LIBRARY_ID);

        $this->assertSame(2, $result['airedEpisodeCount']);
        $this->assertSame(1, $result['watchedEpisodeCount']);
        $this->assertSame(50, $result['progress']);
        $this->assertFalse($result['caughtUp']);
        $this->assertSame('in_progress', $result['watchStatus']);
    }

    public function testFindWithProgressExposesSeriesLevelWatchMetadata(): void {
        $this->platformMapper = $this->createMock(PlatformMapper::class);
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        // Real series-level watch row: date, rating, platform 7, language.
        $this->stubSummary('2020-03-04', 9, 7, 'de', 'Great show');

        $this->mapper->method('find')->willReturn($series);
        $this->episodeMapper->method('findBySeries')->willReturn([
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),
        ]);

        $platform = new \OCA\MovieDB\Db\Platform();
        $platform->setId(7);
        $platform->setName('Netflix');
        $this->platformMapper->expects($this->atLeastOnce())->method('find')->with(7)->willReturn($platform);

        $result = $this->service()->findWithProgress($seriesId, self::LIBRARY_ID);

        $this->assertSame('2020-03-04', $result['watchedAt']);
        $this->assertSame(9, $result['rating']);
        $this->assertSame('de', $result['languageWatched']);
        $this->assertSame(7, $result['platformId']);
        $this->assertSame('Netflix', $result['platformName']);
        $this->assertSame('Great show', $result['review']);
    }

    public function testNextEpisodeIsFirstAiredUnwatchedNonSpecial(): void {
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        $episodes = [
            $this->makeEpisode(10, $seriesId, 0, 1, '2000-01-01', false), // special, unwatched — skip
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),  // aired, watched
            $this->makeEpisode(12, $seriesId, 1, 2, '2000-01-03', false), // aired, unwatched → next
            $this->makeEpisode(13, $seriesId, 1, 3, '2000-01-04', false), // aired, unwatched
        ];

        $this->mapper->method('find')->willReturn($series);
        $this->episodeMapper->method('findBySeries')->willReturn($episodes);

        $result = $this->service()->findWithProgress($seriesId, self::LIBRARY_ID);

        $this->assertNotNull($result['nextEpisode']);
        $this->assertSame(12, $result['nextEpisode']['id']);
    }

    public function testCaughtUpWhenAllAiredWatched(): void {
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        $episodes = [
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),
            $this->makeEpisode(12, $seriesId, 1, 2, '2000-01-03', true),
            $this->makeEpisode(13, $seriesId, 1, 3, '2999-01-01', false), // unaired — ignored
        ];

        $this->mapper->method('find')->willReturn($series);
        $this->episodeMapper->method('findBySeries')->willReturn($episodes);

        $result = $this->service()->findWithProgress($seriesId, self::LIBRARY_ID);

        $this->assertSame(100, $result['progress']);
        $this->assertTrue($result['caughtUp']);
        $this->assertNull($result['nextEpisode']);
        // Per-episode watched flag surfaces through the seasons array.
        $season1 = $result['seasons'][0];
        $this->assertSame(1, $season1['seasonNumber']);
        $this->assertTrue($season1['episodes'][1]['watched']);
    }

    // ---- mark-watched: flip the boolean flag ----

    public function testMarkSeasonWatchedFlipsAiredUnwatchedNonSpecials(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper = $this->createMock(SeriesMapper::class);
        $this->stubSummary(mock: true);
        $seriesId = 1;
        $season = 1;

        $episodes = [
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),  // already watched → skip
            $this->makeEpisode(12, $seriesId, 1, 2, '2000-01-03', false), // aired, unwatched → flip
            $this->makeEpisode(13, $seriesId, 1, 3, '2999-01-01', false), // unaired → skip
        ];

        $this->mapper->expects($this->atLeastOnce())->method('find')->with($seriesId, self::LIBRARY_ID)->willReturn($this->makeSeries($seriesId));
        $this->episodeMapper->expects($this->atLeastOnce())->method('findBySeriesAndSeason')
            ->with($seriesId, $season)
            ->willReturn($episodes);

        // Only episode 12 flips.
        $this->episodeMapper->expects($this->once())
            ->method('setWatchedForEpisodes')
            ->with([12], true)
            ->willReturn(1);
        $this->watchMapper->expects($this->never())->method('insert');

        $changed = $this->service()->markSeasonWatched($seriesId, $season, self::LIBRARY_ID);

        $this->assertSame(1, $changed);
    }

    public function testMarkSeasonUnwatchedFlipsWatchedEpisodes(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $seriesId = 1;
        $season = 1;

        $episodes = [
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),  // watched → unflip
            $this->makeEpisode(12, $seriesId, 1, 2, '2000-01-03', false), // already unwatched → skip
        ];

        $this->mapper->method('find')->willReturn($this->makeSeries($seriesId));
        $this->episodeMapper->method('findBySeriesAndSeason')->willReturn($episodes);

        $this->episodeMapper->expects($this->once())
            ->method('setWatchedForEpisodes')
            ->with([11], false)
            ->willReturn(1);

        $changed = $this->service()->markSeasonWatched($seriesId, $season, self::LIBRARY_ID, false);

        $this->assertSame(1, $changed);
    }

    public function testMarkSeriesWatchedExcludesSpecialsAndUnaired(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $seriesId = 1;

        $episodes = [
            $this->makeEpisode(10, $seriesId, 0, 1, '2000-01-01', false), // special → excluded
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', false), // aired, unwatched → flip
            $this->makeEpisode(12, $seriesId, 1, 2, '2999-01-01', false), // unaired → skip
        ];

        $this->mapper->method('find')->willReturn($this->makeSeries($seriesId));
        $this->episodeMapper->method('findBySeries')->willReturn($episodes);

        $this->episodeMapper->expects($this->once())
            ->method('setWatchedForEpisodes')
            ->with([11], true)
            ->willReturn(1);

        $changed = $this->service()->markSeriesWatched($seriesId, self::LIBRARY_ID);

        $this->assertSame(1, $changed);
    }

    public function testMarkSeriesWatchedNoOpWhenNothingChanges(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $seriesId = 1;

        // All aired non-specials already watched → bulk setter never called.
        $episodes = [
            $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true),
        ];

        $this->mapper->method('find')->willReturn($this->makeSeries($seriesId));
        $this->episodeMapper->method('findBySeries')->willReturn($episodes);

        $this->episodeMapper->expects($this->never())->method('setWatchedForEpisodes');

        $changed = $this->service()->markSeriesWatched($seriesId, self::LIBRARY_ID);

        $this->assertSame(0, $changed);
    }

    private function episodeMapperWith(Episode $episode): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('find')->willReturn($episode);
    }

    public function testMarkEpisodeWatchedStoresTodayWhenNoDayIsGiven(): void {
        $this->episodeMapperWith($this->makeEpisode(11, 1, 1, 1, '2000-01-02', false));
        $this->episodeMapper->expects($this->once())->method('changeWatched')
            ->with(11, false, true, (new \DateTime())->format('Y-m-d'));

        $this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID);
    }

    public function testMarkEpisodeWatchedStoresTheGivenDay(): void {
        $this->episodeMapperWith($this->makeEpisode(11, 1, 1, 1, '2000-01-02', false));
        $this->episodeMapper->expects($this->once())->method('changeWatched')->with(11, false, true, '2019-05-04');

        $this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2019-05-04');
    }

    public function testMarkEpisodeUnwatchedClearsFlagAndDay(): void {
        $episode = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $episode->setWatchedAt('2019-05-04');
        $this->episodeMapperWith($episode);
        // The update is conditional on the state that was read, so a concurrent change wins.
        $this->episodeMapper->expects($this->once())->method('changeWatched')->with(11, true, false, null);

        $this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, false);
    }

    public function testEditingTheDayOfAWatchedEpisodeUpdatesIt(): void {
        $episode = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $episode->setWatchedAt('2019-05-04');
        $this->episodeMapperWith($episode);
        // Conditional on the day that was read: a day set meanwhile by someone else is kept.
        $this->episodeMapper->expects($this->once())->method('replaceWatchedAt')->with(11, '2019-05-04', '2020-01-01')->willReturn(1);
        $this->episodeMapper->expects($this->never())->method('changeWatched');

        $this->assertTrue($this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2020-01-01', true));
    }

    public function testEditingTheDayOfAnEpisodeWithoutOneExpectsNone(): void {
        $this->episodeMapperWith($this->makeEpisode(11, 1, 1, 1, '2000-01-02', true));
        $this->episodeMapper->expects($this->once())->method('replaceWatchedAt')->with(11, null, '2020-01-01')->willReturn(1);

        $this->assertTrue($this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2020-01-01', true));
    }

    public function testEditingTheDayReportsAConflictWhenTheDayChangedMeanwhile(): void {
        $read = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $read->setWatchedAt('2019-05-04');
        $now = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $now->setWatchedAt('2021-06-07'); // another request set its own day in between
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->expects($this->exactly(2))->method('find')->willReturnOnConsecutiveCalls($read, $now);
        $this->episodeMapper->expects($this->once())->method('replaceWatchedAt')->willReturn(0);

        $this->assertFalse($this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2020-01-01', true));
    }

    public function testEditingTheDayIsNoConflictWhenSomeoneSetTheSameDay(): void {
        $read = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $read->setWatchedAt('2019-05-04');
        $now = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $now->setWatchedAt('2020-01-01');
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->expects($this->exactly(2))->method('find')->willReturnOnConsecutiveCalls($read, $now);
        $this->episodeMapper->expects($this->once())->method('replaceWatchedAt')->willReturn(0);

        $this->assertTrue($this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2020-01-01', true));
    }

    public function testEditingTheDayOfAnEpisodeUnmarkedMeanwhileIsAConflict(): void {
        $this->episodeMapperWith($this->makeEpisode(11, 1, 1, 1, '2000-01-02', false));
        $this->episodeMapper->expects($this->never())->method('replaceWatchedAt');

        $this->assertFalse($this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2020-01-01', true));
    }

    public function testPlainMarkNeverOverwritesTheDayOfAWatchedEpisode(): void {
        // A stale tab sends "mark watched" (today) after another user already set a day.
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $episode = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $episode->setWatchedAt('2019-05-04');
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('find')->willReturn($episode);
        $this->episodeMapper->expects($this->never())->method('changeWatched');

        $this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2026-12-20');

        $this->assertSame('2019-05-04', $episode->getWatchedAt());
    }

    public function testReplacingTheDayOfAnUnwatchedEpisodeDoesNothing(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $episode = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', false);
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('find')->willReturn($episode);
        $this->episodeMapper->expects($this->never())->method('changeWatched');

        $this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2020-01-01', true);

        $this->assertFalse($episode->getWatched());
    }

    public function testSameDayForAWatchedEpisodeChangesNothing(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $episode = $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true);
        $episode->setWatchedAt('2019-05-04');
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('find')->willReturn($episode);
        $this->episodeMapper->expects($this->never())->method('changeWatched');

        $this->service()->markEpisodeWatched(1, 11, self::LIBRARY_ID, true, '2019-05-04', true);
    }

    public function testMarkSeasonWatchedGivesNewlyMarkedEpisodesTheDay(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $episodes = [
            $this->makeEpisode(11, 1, 1, 1, '2000-01-02', true),  // already watched → keeps its day
            $this->makeEpisode(12, 1, 1, 2, '2000-01-03', false),
        ];
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('findBySeriesAndSeason')->willReturn($episodes);
        $this->episodeMapper->expects($this->once())
            ->method('setWatchedForEpisodes')
            ->with([12], true, '2018-03-02')
            ->willReturn(1);

        $this->service()->markSeasonWatched(1, 1, self::LIBRARY_ID, true, '2018-03-02');
    }

    public function testMarkSeasonWatchedDefaultsToToday(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('findBySeriesAndSeason')
            ->willReturn([$this->makeEpisode(12, 1, 1, 2, '2000-01-03', false)]);
        $this->episodeMapper->expects($this->once())
            ->method('setWatchedForEpisodes')
            ->with([12], true, (new \DateTime())->format('Y-m-d'))
            ->willReturn(1);

        $this->service()->markSeasonWatched(1, 1, self::LIBRARY_ID);
    }

    public function testUnmarkingASeasonClearsTheDay(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper->method('find')->willReturn($this->makeSeries(1));
        $this->episodeMapper->method('findBySeriesAndSeason')
            ->willReturn([$this->makeEpisode(12, 1, 1, 2, '2000-01-03', true)]);
        $this->episodeMapper->expects($this->once())
            ->method('setWatchedForEpisodes')
            ->with([12], false, null)
            ->willReturn(1);

        $this->service()->markSeasonWatched(1, 1, self::LIBRARY_ID, false, '2018-03-02');
    }

    public function testMarkEpisodeWatchedIsIdempotent(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $seriesId = 1;
        $episode = $this->makeEpisode(11, $seriesId, 1, 1, '2000-01-02', true);

        $this->mapper->method('find')->willReturn($this->makeSeries($seriesId));
        $this->episodeMapper->method('find')->willReturn($episode);

        // Already watched → no update.
        $this->episodeMapper->expects($this->never())->method('changeWatched');

        $this->service()->markEpisodeWatched($seriesId, 11, self::LIBRARY_ID);
    }

    public function testMarkEpisodeWatchedRejectsForeignEpisode(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $seriesId = 1;
        // Episode belongs to a different series.
        $episode = $this->makeEpisode(11, 999, 1, 1, '2000-01-02', false);

        $this->mapper->method('find')->willReturn($this->makeSeries($seriesId));
        $this->episodeMapper->method('find')->willReturn($episode);
        $this->episodeMapper->expects($this->never())->method('changeWatched');

        $this->expectException(DoesNotExistException::class);
        $this->service()->markEpisodeWatched($seriesId, 11, self::LIBRARY_ID);
    }

    // ---- series-level watch metadata upsert ----

    public function testUpsertSeriesWatchInsertsWhenNone(): void {
        $this->stubSummary(mock: true);
        $seriesId = 1;
        $userId = 'testuser';

        $this->watchMapper->expects($this->atLeastOnce())->method('findSeriesWatch')->with($seriesId, self::LIBRARY_ID)->willReturn(null);
        $this->watchMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(function (MovieWatch $w) use ($seriesId, $userId) {
                return $w->getSeriesId() === $seriesId
                    && $w->getEpisodeId() === null
                    && $w->getMovieId() === null
                    && $w->getUserId() === $userId
                    && $w->getRating() === 9
                    && $w->getPlatformId() === 3
                    && $w->getLanguageWatched() === 'de'
                    && $w->getWatchedAt() === '2020-05-06';
            }))
            ->willReturnArgument(0);
        $this->watchMapper->expects($this->never())->method('update');

        $this->service()->upsertSeriesWatch($seriesId, $userId, self::LIBRARY_ID, [
            'rating' => 9,
            'platformId' => 3,
            'languageWatched' => 'de',
            'watchedAt' => '2020-05-06',
        ]);
    }

    public function testUpsertSeriesWatchUpdatesExistingRow(): void {
        $this->stubSummary(mock: true);
        $seriesId = 1;
        $userId = 'testuser';

        $existing = new MovieWatch();
        $existing->setId(50);
        $existing->setSeriesId($seriesId);
        $existing->setUserId($userId);
        $existing->setRating(4);

        $this->watchMapper->method('findSeriesWatch')->willReturn($existing);
        $this->watchMapper->expects($this->never())->method('insert');
        $this->watchMapper->expects($this->once())
            ->method('update')
            ->with($this->callback(fn (MovieWatch $w) => $w->getId() === 50 && $w->getRating() === 8))
            ->willReturnArgument(0);

        $this->service()->upsertSeriesWatch($seriesId, $userId, self::LIBRARY_ID, ['rating' => 8]);
    }

    public function testUpsertSeriesWatchKeepsAnEmptyDateEmpty(): void {
        $this->stubSummary(mock: true);
        $this->watchMapper->method('findSeriesWatch')->willReturn(null);
        // #137: an Add form that starts blank must not get today's date filled in.
        $this->watchMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(fn (MovieWatch $w) => $w->getWatchedAt() === null && $w->getLanguageWatched() === 'de'))
            ->willReturnArgument(0);

        $this->service()->upsertSeriesWatch(1, 'testuser', self::LIBRARY_ID, [
            'languageWatched' => 'de',
            'watchedAt' => null,
        ]);
    }

    public function testUpsertSeriesWatchDatesANewRowTodayWithoutADateField(): void {
        $this->stubSummary(mock: true);
        $this->watchMapper->method('findSeriesWatch')->willReturn(null);
        $today = (new \DateTime())->format('Y-m-d');
        $this->watchMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(fn (MovieWatch $w) => $w->getWatchedAt() === $today))
            ->willReturnArgument(0);

        $this->service()->upsertSeriesWatch(1, 'testuser', self::LIBRARY_ID, ['rating' => 7]);
    }

    public function testUpsertSeriesWatchKeepsTheStoredDateWithoutADateField(): void {
        $this->stubSummary(mock: true);
        $existing = new MovieWatch();
        $existing->setId(50);
        $existing->setWatchedAt('2019-01-02');
        $this->watchMapper->method('findSeriesWatch')->willReturn($existing);
        $this->watchMapper->expects($this->once())
            ->method('update')
            ->with($this->callback(fn (MovieWatch $w) => $w->getWatchedAt() === '2019-01-02'))
            ->willReturnArgument(0);

        $this->service()->upsertSeriesWatch(1, 'testuser', self::LIBRARY_ID, ['rating' => 7]);
    }

    public function testUpsertSeriesWatchClearsTheDateWhenSentEmpty(): void {
        $this->stubSummary(mock: true);
        $existing = new MovieWatch();
        $existing->setId(50);
        $existing->setWatchedAt('2019-01-02');
        $this->watchMapper->method('findSeriesWatch')->willReturn($existing);
        $this->watchMapper->expects($this->once())
            ->method('update')
            ->with($this->callback(fn (MovieWatch $w) => $w->getWatchedAt() === null))
            ->willReturnArgument(0);

        $this->service()->upsertSeriesWatch(1, 'testuser', self::LIBRARY_ID, ['watchedAt' => '']);
    }

    // ---- cascade delete ----

    // ---- stop watching ----

    public function testSetStoppedWatchingUpdatesTheSeries(): void {
        $this->mapper = $this->createMock(SeriesMapper::class);
        $series = $this->makeSeries(1);
        $this->mapper->expects($this->atLeastOnce())->method('find')->with(1, self::LIBRARY_ID)->willReturn($series);
        $this->mapper->expects($this->once())->method('update')
            ->with($this->callback(fn (Series $s) => $s->getStoppedWatching() === true && $s->getUpdatedAt() !== null));

        $this->service()->setStoppedWatching(1, self::LIBRARY_ID, true);
    }

    public function testSetStoppedWatchingIsIdempotent(): void {
        $this->mapper = $this->createMock(SeriesMapper::class);
        $series = $this->makeSeries(1);
        $series->setStoppedWatching(true);
        $this->mapper->method('find')->willReturn($series);
        $this->mapper->expects($this->never())->method('update');

        $this->service()->setStoppedWatching(1, self::LIBRARY_ID, true);
    }

    public function testStoppedShowReportsStoppedStatusOnDetail(): void {
        $series = $this->makeSeries(1);
        $series->setStoppedWatching(true);
        $this->mapper->method('find')->willReturn($series);
        $this->episodeMapper->method('findBySeries')->willReturn([
            $this->makeEpisode(1, 1, 1, 1, '2020-01-01', true),
            $this->makeEpisode(2, 1, 1, 2, '2020-01-08', false),
        ]);

        $this->assertSame('stopped', $this->service()->findWithProgress(1, self::LIBRARY_ID)['watchStatus']);
    }

    public function testDeleteCascadesEpisodesAndWatchRows(): void {
        $this->db = $this->createMock(IDBConnection::class);
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper = $this->createMock(SeriesMapper::class);
        $this->stubSummary(mock: true);
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        $this->mapper->expects($this->atLeastOnce())->method('find')->with($seriesId, self::LIBRARY_ID)->willReturn($series);

        $this->db->expects($this->once())->method('beginTransaction');
        $this->watchMapper->expects($this->once())->method('deleteBySeries')->with($seriesId, self::LIBRARY_ID);
        $this->episodeMapper->expects($this->once())->method('deleteBySeries')->with($seriesId);
        $this->mapper->expects($this->once())->method('delete')->with($series);
        $this->db->expects($this->once())->method('commit');

        $this->service()->delete($seriesId, self::LIBRARY_ID);
    }

    public function testDeleteDismissesNotificationsOnlyAfterTheCommit(): void {
        $series = $this->makeSeries(1);
        $this->mapper->method('find')->willReturn($series);
        $order = [];
        $this->db->method('commit')->willReturnCallback(function () use (&$order) {
            $order[] = 'commit';
        });
        $notifications = $this->createStub(ReleaseNotificationService::class);
        $notifications->method('dismissSeries')->willReturnCallback(function () use (&$order) {
            $order[] = 'dismiss';
        });
        $service = new SeriesService($this->mapper, $this->episodeMapper, $this->watchMapper, $this->platformMapper, $this->tmdbService, $this->db, $notifications);

        $service->delete(1, self::LIBRARY_ID);

        $this->assertSame(['commit', 'dismiss'], $order);
    }

    public function testDeleteKeepsNotificationsWhenTheTransactionRollsBack(): void {
        $this->db = $this->createMock(IDBConnection::class);
        $series = $this->makeSeries(1);
        $this->mapper->method('find')->willReturn($series);
        $this->mapper->method('delete')->willThrowException(new \RuntimeException('db down'));
        $notifications = $this->createMock(ReleaseNotificationService::class);
        $notifications->expects($this->never())->method('dismissSeries');
        $service = new SeriesService($this->mapper, $this->episodeMapper, $this->watchMapper, $this->platformMapper, $this->tmdbService, $this->db, $notifications);

        $this->db->expects($this->once())->method('rollBack');
        $this->expectException(\RuntimeException::class);

        $service->delete(1, self::LIBRARY_ID);
    }

    // ---- createFromTmdb: eager episode fetch + optional series metadata ----

    public function testCreateFromTmdbFetchesAndStoresEpisodes(): void {
        $this->db = $this->createMock(IDBConnection::class);
        $this->tmdbService = $this->createMock(TmdbService::class);
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $this->mapper = $this->createMock(SeriesMapper::class);
        $this->stubSummary(mock: true);
        $userId = 'testuser';
        $data = [
            'tmdbId' => 1399,
            'title' => 'Test Show',
            'numberOfSeasons' => 1,
            'seasons' => [['season_number' => 1]],
        ];

        $this->mapper->expects($this->once())
            ->method('insert')
            ->willReturnCallback(function (Series $s) {
                $s->setId(1);
                return $s;
            });

        $this->tmdbService->expects($this->once())
            ->method('getSeasonDetails')
            ->with(1399, 1, $userId, 'en-US')
            ->willReturn(['episodes' => [
                ['id' => 501, 'season_number' => 1, 'episode_number' => 1, 'name' => 'Pilot', 'air_date' => '2000-01-01', 'runtime' => 60],
                ['id' => 502, 'season_number' => 1, 'episode_number' => 2, 'name' => 'Ep 2', 'air_date' => '2000-01-08', 'runtime' => 58],
            ]]);

        // Neither episode exists yet.
        $this->episodeMapper->method('findByTmdbIdAndSeries')->willReturn(null);
        $this->episodeMapper->expects($this->exactly(2))
            ->method('insert')
            ->willReturnArgument(0);

        // No watch metadata supplied → no series-level watch row.
        $this->watchMapper->expects($this->never())->method('insert');

        $this->db->expects($this->once())->method('beginTransaction');
        $this->db->expects($this->once())->method('commit');

        $result = $this->service()->createFromTmdb($userId, self::LIBRARY_ID, $data);

        $this->assertInstanceOf(Series::class, $result);
        $this->assertSame(1, $result->getId());
    }

    public function testCreateFromTmdbPersistsSeriesWatchMetadata(): void {
        $this->stubSummary(mock: true);
        $userId = 'testuser';
        $data = [
            'tmdbId' => 1399,
            'title' => 'Test Show',
            'numberOfSeasons' => 0,
            'seasons' => [],
            // Add form supplied series-level metadata.
            'rating' => 8,
            'platformId' => 2,
            'languageWatched' => 'en',
            'watchedAt' => '2021-01-01',
        ];

        $this->mapper->method('insert')->willReturnCallback(function (Series $s) {
            $s->setId(1);
            return $s;
        });

        // No episodes to fetch (0 seasons).
        $this->watchMapper->method('findSeriesWatch')->willReturn(null);
        $this->watchMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(function (MovieWatch $w) {
                return $w->getSeriesId() === 1
                    && $w->getEpisodeId() === null
                    && $w->getRating() === 8
                    && $w->getPlatformId() === 2
                    && $w->getLanguageWatched() === 'en'
                    && $w->getWatchedAt() === '2021-01-01';
            }))
            ->willReturnArgument(0);

        $this->db->method('beginTransaction');
        $this->db->method('commit');

        $this->service()->createFromTmdb($userId, self::LIBRARY_ID, $data);
    }

    public function testCreateFromTmdbSkipsExistingEpisodes(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $userId = 'testuser';
        $data = [
            'tmdbId' => 1399,
            'title' => 'Test Show',
            'numberOfSeasons' => 1,
            'seasons' => [['season_number' => 1]],
        ];

        $this->mapper->method('insert')->willReturnCallback(function (Series $s) {
            $s->setId(1);
            return $s;
        });
        $this->tmdbService->method('getSeasonDetails')->willReturn(['episodes' => [
            ['id' => 501, 'season_number' => 1, 'episode_number' => 1, 'name' => 'Pilot'],
        ]]);
        // Episode 501 already stored → skip insert.
        $this->episodeMapper->expects($this->atLeastOnce())->method('findByTmdbIdAndSeries')->with(501)->willReturn($this->makeEpisode(77, 1, 1, 1, '2000-01-01', false));
        $this->episodeMapper->expects($this->never())->method('insert');

        $this->db->method('beginTransaction');
        $this->db->method('commit');

        $this->service()->createFromTmdb($userId, self::LIBRARY_ID, $data);
    }

    /**
     * Regression: a specials season (season_number 0) must be imported. The
     * Episode entity defaults seasonNumber to 0, and Nextcloud's magic setter
     * only marks a field dirty on a value change — so setSeasonNumber(0) leaves
     * the column out of the QBMapper INSERT. The DB column carries a default 0
     * to fill it in; this test locks in that the specials episode is produced
     * with seasonNumber 0 rather than being dropped or mis-seasoned.
     */
    public function testCreateFromTmdbImportsSpecialsSeasonZero(): void {
        $this->episodeMapper = $this->createMock(EpisodeMapper::class);
        $userId = 'testuser';
        $data = [
            'tmdbId' => 1396,
            'title' => 'Breaking Bad',
            'numberOfSeasons' => 1,
            // TMDB lists specials as season 0 alongside real seasons.
            'seasons' => [['season_number' => 0], ['season_number' => 1]],
        ];

        $this->mapper->method('insert')->willReturnCallback(function (Series $s) {
            $s->setId(1);
            return $s;
        });

        $this->tmdbService->method('getSeasonDetails')->willReturnCallback(
            function (int $tmdbId, int $season) {
                return ['episodes' => [[
                    'id' => 900 + $season,
                    'season_number' => $season,
                    'episode_number' => 1,
                    'name' => 'S' . $season . 'E1',
                    'air_date' => '2008-02-17',
                ]]];
            }
        );
        $this->episodeMapper->method('findByTmdbIdAndSeries')->willReturn(null);

        $insertedSeasons = [];
        $this->episodeMapper->expects($this->exactly(2))
            ->method('insert')
            ->willReturnCallback(function (Episode $ep) use (&$insertedSeasons) {
                $insertedSeasons[] = $ep->getSeasonNumber();
                return $ep;
            });

        $this->db->method('beginTransaction');
        $this->db->method('commit');

        $this->service()->createFromTmdb($userId, self::LIBRARY_ID, $data);

        sort($insertedSeasons);
        $this->assertSame([0, 1], $insertedSeasons, 'Specials (season 0) must be imported, not dropped');
    }

    // ---- update: persists series-level metadata ----

    public function testUpdatePersistsSeriesWatchMetadata(): void {
        $this->stubSummary(mock: true);
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        $this->mapper->method('find')->willReturn($series);
        $this->mapper->method('update')->willReturnArgument(0);

        $this->watchMapper->method('findSeriesWatch')->willReturn(null);
        $this->watchMapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(fn (MovieWatch $w) => $w->getRating() === 7 && $w->getPlatformId() === 4))
            ->willReturnArgument(0);

        $this->service()->update($seriesId, self::LIBRARY_ID, [
            'title' => 'Renamed',
            'rating' => 7,
            'platformId' => 4,
        ]);
    }

    public function testUpdateWithoutADateLeavesANewWatchRowUndated(): void {
        // The edit form leaves out an untouched date: the first rating is no "watched today"
        $series = $this->makeSeries(1);
        $this->mapper->method('find')->willReturn($series);
        $this->mapper->method('update')->willReturnArgument(0);
        $this->watchMapper = $this->createMock(MovieWatchMapper::class);
        $this->watchMapper->method('findSeriesWatch')->willReturn(null);
        $this->watchMapper->expects($this->once())->method('insert')
            ->with($this->callback(fn (MovieWatch $w) => $w->getRating() === 9 && $w->getWatchedAt() === null));

        $this->service()->update(1, self::LIBRARY_ID, ['rating' => 9]);
    }

    public function testUpdateWithoutMetadataDoesNotTouchWatchRow(): void {
        $this->stubSummary(mock: true);
        $seriesId = 1;
        $series = $this->makeSeries($seriesId);

        $this->mapper->method('find')->willReturn($series);
        $this->mapper->method('update')->willReturnArgument(0);

        $this->watchMapper->expects($this->never())->method('insert');
        $this->watchMapper->expects($this->never())->method('update');

        $this->service()->update($seriesId, self::LIBRARY_ID, ['title' => 'Renamed', 'isFavorite' => true]);
    }

    public function testUpdateClearsTheOnlyWatchDateOfAShow(): void {
        $this->stubSummary(mock: true);
        $series = $this->makeSeries(1);
        $this->mapper->method('find')->willReturn($series);
        $this->mapper->method('update')->willReturnArgument(0);
        $existing = new MovieWatch();
        $existing->setId(50);
        $existing->setWatchedAt('2019-01-02');
        $this->watchMapper->method('findSeriesWatch')->willReturn($existing);

        // #149 review: the Edit form sends watchedAt: null to clear it; isset() used to drop that.
        $this->watchMapper->expects($this->once())
            ->method('update')
            ->with($this->callback(fn (MovieWatch $w) => $w->getId() === 50 && $w->getWatchedAt() === null))
            ->willReturnArgument(0);

        $this->service()->update(1, self::LIBRARY_ID, ['title' => 'Silo', 'watchedAt' => null]);
    }

    public function testUpdateWithOnlyEmptyWatchFieldsCreatesNoWatchRow(): void {
        $this->stubSummary(mock: true);
        $series = $this->makeSeries(1);
        $this->mapper->method('find')->willReturn($series);
        $this->mapper->method('update')->willReturnArgument(0);
        $this->watchMapper->method('findSeriesWatch')->willReturn(null);

        // Edit saves every field; with nothing set and no row yet there is nothing to store.
        $this->watchMapper->expects($this->never())->method('insert');
        $this->watchMapper->expects($this->never())->method('update');

        $this->service()->update(1, self::LIBRARY_ID, [
            'title' => 'Renamed',
            'rating' => null,
            'platformId' => null,
            'languageWatched' => null,
            'watchedAt' => null,
        ]);
    }

    // ---- helpers ----

    private function makeSeries(int $id): Series {
        $series = new Series();
        $series->setId($id);
        $series->setUserId('testuser');
        $series->setTitle('Test Show');
        $series->setCreatedAt('2026-01-01 12:00:00');
        return $series;
    }

    private function makeEpisode(int $id, int $seriesId, int $season, int $number, ?string $airDate, bool $watched): Episode {
        $ep = new Episode();
        $ep->setId($id);
        $ep->setSeriesId($seriesId);
        $ep->setSeasonNumber($season);
        $ep->setEpisodeNumber($number);
        $ep->setName('Episode ' . $number);
        $ep->setAirDate($airDate);
        $ep->setRuntime(45);
        $ep->setWatched($watched);
        $ep->setCreatedAt('2026-01-01 12:00:00');
        return $ep;
    }

    // ---- withImportLock (#147 review: concurrent imports of one show) ----

    private function serviceWithLocks(ImportLockService $locks): SeriesService {
        return new SeriesService($this->mapper, $this->episodeMapper, $this->watchMapper, $this->platformMapper, $this->tmdbService, $this->db, null, $locks);
    }

    public function testImportLockIsPerShowAndLibraryAndReleasedAfterwards(): void {
        $locks = $this->createMock(ImportLockService::class);
        $calls = [];
        $locks->expects($this->once())->method('tryAcquire')
            ->willReturnCallback(function (string $key, int $ttl) use (&$calls) {
                $calls[] = ['acquire', $key, $ttl];
                return 'tok';
            });
        $locks->expects($this->once())->method('release')
            ->willReturnCallback(function (string $key, string $token) use (&$calls) {
                $calls[] = ['release', $key, $token];
            });

        $result = $this->serviceWithLocks($locks)->withImportLock(3, 1399, function () use (&$calls) {
            $calls[] = ['run'];
            return 'done';
        });

        $this->assertSame('done', $result);
        $this->assertSame([
            ['acquire', 'series/3/1399', 300],
            ['run'],
            ['release', 'series/3/1399', 'tok'],
        ], $calls);
    }

    public function testImportLockIsReleasedWhenTheImportFails(): void {
        $locks = $this->createMock(ImportLockService::class);
        $locks->method('tryAcquire')->willReturn('tok');
        $locks->expects($this->once())->method('release')->with('series/3/1399', 'tok');

        $this->expectException(\RuntimeException::class);
        $this->serviceWithLocks($locks)->withImportLock(3, 1399, fn () => throw new \RuntimeException('TMDB down'));
    }

    public function testASecondImportWaitsForTheFirstInsteadOfFailing(): void {
        $locks = $this->createMock(ImportLockService::class);
        $attempts = 0;
        $locks->method('tryAcquire')->willReturnCallback(function () use (&$attempts) {
            return ++$attempts < 3 ? null : 'tok';
        });
        $locks->expects($this->once())->method('release');
        $service = $this->serviceWithLocks($locks);
        $service->setImportLockWait(5.0);

        $this->assertSame('ran', $service->withImportLock(3, 1399, fn () => 'ran'));
        $this->assertSame(3, $attempts);
    }

    public function testAnImportThatWaitsTooLongGivesUpWithoutRunning(): void {
        $locks = $this->createMock(ImportLockService::class);
        $locks->method('tryAcquire')->willReturn(null);
        $locks->expects($this->never())->method('release');
        $service = $this->serviceWithLocks($locks);
        $service->setImportLockWait(0.0);
        $ran = false;

        try {
            $service->withImportLock(3, 1399, function () use (&$ran) {
                $ran = true;
            });
            $this->fail('expected ImportLockedException');
        } catch (ImportLockedException $e) {
            $this->assertFalse($ran);
        }
    }

    public function testALongImportRenewsItsLeaseAfterEverySeasonAndBeforeWriting(): void {
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->mapper = $this->createStub(SeriesMapper::class);
        $order = [];
        $this->mapper->method('insert')->willReturnCallback(function (Series $s) use (&$order) {
            $order[] = 'insert show';
            $s->setId(1);
            return $s;
        });
        $this->tmdbService->method('getSeasonDetails')->willReturnCallback(function ($tmdbId, $season) use (&$order) {
            $order[] = 'season ' . $season;
            return ['episodes' => []];
        });
        $this->db = $this->createStub(IDBConnection::class);
        $this->db->method('beginTransaction')->willReturnCallback(function () use (&$order) {
            $order[] = 'begin';
        });
        $locks = $this->createMock(ImportLockService::class);
        $locks->method('tryAcquire')->willReturn('tok');
        $locks->expects($this->exactly(3))->method('renew')
            ->willReturnCallback(function (string $key, string $token, int $ttl) use (&$order) {
                $order[] = "renew $key $token $ttl";
                return true;
            });

        $service = $this->serviceWithLocks($locks);
        $service->withImportLock(self::LIBRARY_ID, 1399, fn () => $service->createFromTmdb('testuser', self::LIBRARY_ID, [
            'tmdbId' => 1399,
            'title' => 'Long Show',
            'seasons' => [['season_number' => 1], ['season_number' => 2]],
        ]));

        $renew = 'renew series/' . self::LIBRARY_ID . '/1399 tok 300';
        // The last renewal is the first write inside the transaction: it holds the lock row
        // until commit, so no one can take the lock over while the episodes are written.
        $this->assertSame(['season 1', $renew, 'season 2', $renew, 'begin', $renew, 'insert show'], $order);
    }

    public function testAnImportThatLostItsLeaseStopsBeforeWritingAnything(): void {
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->tmdbService->method('getSeasonDetails')->willReturn(['episodes' => []]);
        $this->mapper = $this->createMock(SeriesMapper::class);
        $this->db = $this->createMock(IDBConnection::class);
        $locks = $this->createMock(ImportLockService::class);
        $locks->method('tryAcquire')->willReturn('tok');
        // The lease ran out during a stuck TMDB call and another request took the lock.
        $locks->method('renew')->willReturn(false);
        $locks->expects($this->once())->method('release');

        $this->mapper->expects($this->never())->method('insert');
        $this->db->expects($this->never())->method('commit');

        $service = $this->serviceWithLocks($locks);
        $this->expectException(ImportLockedException::class);
        $service->withImportLock(self::LIBRARY_ID, 1399, fn () => $service->createFromTmdb('testuser', self::LIBRARY_ID, [
            'tmdbId' => 1399,
            'title' => 'Long Show',
            'seasons' => [['season_number' => 1]],
        ]));
    }

    public function testCreateFromTmdbWithoutALockDoesNotRenew(): void {
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->tmdbService->method('getSeasonDetails')->willReturn(['episodes' => []]);
        $this->mapper = $this->createStub(SeriesMapper::class);
        $this->mapper->method('insert')->willReturnCallback(function (Series $s) {
            $s->setId(1);
            return $s;
        });
        $locks = $this->createMock(ImportLockService::class);
        $locks->expects($this->never())->method('renew');

        // Called outside withImportLock (no lock held): nothing to renew.
        $this->serviceWithLocks($locks)->createFromTmdb('testuser', self::LIBRARY_ID, [
            'tmdbId' => 1399,
            'title' => 'Show',
            'seasons' => [['season_number' => 1]],
        ]);
    }

    public function testALeaseLostRightBeforeWritingRollsTheTransactionBack(): void {
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->tmdbService->method('getSeasonDetails')->willReturn(['episodes' => []]);
        $this->mapper = $this->createMock(SeriesMapper::class);
        $this->db = $this->createMock(IDBConnection::class);
        $locks = $this->createMock(ImportLockService::class);
        $locks->method('tryAcquire')->willReturn('tok');
        // Still ours after the season call, taken over by the time the transaction starts.
        $locks->method('renew')->willReturnOnConsecutiveCalls(true, false);
        $locks->expects($this->once())->method('release')->with('series/' . self::LIBRARY_ID . '/1399', 'tok');

        $this->mapper->expects($this->never())->method('insert');
        $this->db->expects($this->once())->method('beginTransaction');
        $this->db->expects($this->once())->method('rollBack');
        $this->db->expects($this->never())->method('commit');

        $service = $this->serviceWithLocks($locks);
        $this->expectException(ImportLockedException::class);
        $service->withImportLock(self::LIBRARY_ID, 1399, fn () => $service->createFromTmdb('testuser', self::LIBRARY_ID, [
            'tmdbId' => 1399,
            'title' => 'Show',
            'seasons' => [['season_number' => 1]],
        ]));
    }
}
