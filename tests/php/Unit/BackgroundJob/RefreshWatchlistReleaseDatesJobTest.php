<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\BackgroundJob;

use OCA\MovieDB\BackgroundJob\RefreshWatchlistReleaseDatesJob;
use OCA\MovieDB\Db\Library;
use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\LibraryMember;
use OCA\MovieDB\Db\LibraryMemberMapper;
use OCA\MovieDB\Db\WatchlistItem;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Service\WatchlistReleaseService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\Config\IUserConfig;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\MockObject\Stub;
use Psr\Log\LoggerInterface;

class RefreshWatchlistReleaseDatesJobTest extends TestCase {
    private WatchlistMapper&Stub $mapper;
    private LibraryMapper&Stub $libraryMapper;
    private LibraryMemberMapper&Stub $memberMapper;
    private WatchlistReleaseService&Stub $releaseService;
    private TmdbService&Stub $tmdb;
    private IUserConfig&Stub $userConfig;
    private LoggerInterface&Stub $logger;

    protected function setUp(): void {
        parent::setUp();
        $this->mapper = $this->createStub(WatchlistMapper::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->memberMapper = $this->createStub(LibraryMemberMapper::class);
        $editor = new LibraryMember();
        $editor->setPermissionEdit(true);
        $this->memberMapper->method('findMembership')->willReturn($editor);
        $this->releaseService = $this->createStub(WatchlistReleaseService::class);
        $this->tmdb = $this->createStub(TmdbService::class);
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->logger = $this->createStub(LoggerInterface::class);
    }

    private function job(): RefreshWatchlistReleaseDatesJob {
        return new class (
            $this->createStub(ITimeFactory::class),
            $this->mapper,
            $this->libraryMapper,
            $this->memberMapper,
            $this->releaseService,
            $this->tmdb,
            $this->userConfig,
            $this->logger,
        ) extends RefreshWatchlistReleaseDatesJob {
            protected function pause(): void {
            }
        };
    }

    private function item(int $id, int $libraryId = 1): WatchlistItem {
        $i = new WatchlistItem();
        $i->setId($id);
        $i->setLibraryId($libraryId);
        $i->setUserId('creator');
        $i->setTmdbId(100 + $id);
        return $i;
    }

    private function library(string $owner): Library {
        $l = new Library();
        $l->setOwner($owner);
        return $l;
    }

    public function testRunsOnceADayWithoutBeingTimeSensitive(): void {
        $job = $this->job();

        $this->assertSame(24 * 3600, $job->getInterval());
        $this->assertSame(\OCP\BackgroundJob\IJob::TIME_INSENSITIVE, $job->getTimeSensitivity());
    }

    public function testAsksForItemsWithoutDateOrWithADateFromTodayOn(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->expects($this->once())->method('findDueForReleaseCheck')
            ->with(500, date('Y-m-d'))
            ->willReturn([]);

        $this->job()->runNow();
    }

    public function testChecksWithTheOwnersKeyAndLanguageAndTheCountryOfTheMemberWhoAddedIt(): void {
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->tmdb = $this->createStub(TmdbService::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1, 9)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $app === 'moviedb'
                ? match (true) {
                    $user === 'owner' && $key === 'default_language' => 'fr-FR',
                    // The entry was added by 'creator': their country counts, not the owner's.
                    $user === 'creator' && $key === 'default_region' => 'GB',
                    $user === 'owner' && $key === 'default_region' => 'JP',
                    default => $default,
                }
                : $default
        );
        $this->releaseService->expects($this->once())->method('refresh')
            ->with($this->isInstanceOf(WatchlistItem::class), 'owner', 'fr-FR', 'GB')
            ->willReturn(true);

        $this->job()->runNow();
    }

    public function testWithoutAChosenCountryNoRegionIsUsed(): void {
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->tmdb = $this->createStub(TmdbService::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1, 9)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnArgument(3);
        $this->releaseService->expects($this->once())->method('refresh')
            ->with($this->anything(), 'owner', 'de-DE', null);

        $this->job()->runNow();
    }

    private function releasedItem(int $id, string $mediaType = 'movie'): WatchlistItem {
        $item = $this->item($id);
        $item->setMediaType($mediaType);
        $item->setReleaseDate(date('Y-m-d', strtotime('-30 days')));
        return $item;
    }

    public function testAFilmReleasedLongAgoIsLookedUpInTheCountryOfTheMemberWhoAddedIt(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->releasedItem(1)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $user === 'creator' && $key === 'default_region' ? 'DE' : $default
        );
        $this->releaseService->expects($this->once())->method('refresh')->with($this->anything(), 'owner', 'de-DE', 'DE');
        $this->mapper->expects($this->once())->method('markRegionChecked')->with(1, 0);

        $this->job()->runNow();
    }

    public function testAFilmReleasedLongAgoWithoutACountryIsNotAskedAtTmdb(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->releasedItem(1)]);
        $this->userConfig->method('getValueString')->willReturnArgument(3);
        $this->releaseService->expects($this->never())->method('refresh');
        $this->mapper->expects($this->once())->method('markRegionChecked')->with(1, 0);

        $this->job()->runNow();
    }

    public function testSwitchingBackToAutomaticRestoresTheWorldwideDateOfALongReleasedFilm(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $item = $this->releasedItem(1);
        $item->setReleaseRegionGen(2); // the member changed the country twice: a lookup is due, now without a country
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$item]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnArgument(3);
        $this->releaseService->expects($this->once())->method('refresh')->with($this->anything(), 'owner', 'de-DE', null);
        $this->mapper->expects($this->once())->method('markRegionChecked')->with(1, 2);

        $this->job()->runNow();
    }

    public function testAMemberWhoLeftTheLibraryNoLongerSetsTheCountryOfTheirEntries(): void {
        $this->memberMapper = $this->createStub(LibraryMemberMapper::class);
        $this->memberMapper->method('findMembership')->willReturn(null); // 'creator' is no member any more
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1, 9)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $key === 'default_region' ? ($user === 'creator' ? 'JP' : 'GB') : $default
        );
        $this->releaseService->expects($this->once())->method('refresh')->with($this->anything(), 'owner', 'de-DE', 'GB');

        $this->job()->runNow();
    }

    public function testASeriesReleasedLongAgoIsNeverAskedAgain(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->releasedItem(1, 'series')]);
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $key === 'default_region' ? 'DE' : $default
        );
        $this->releaseService->expects($this->never())->method('refresh');
        $this->mapper->expects($this->once())->method('markRegionChecked')->with(1, 0);

        $this->job()->runNow();
    }

    public function testFallsBackToTheCreatorWhenTheLibraryIsGone(): void {
        $this->tmdb = $this->createMock(TmdbService::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1, 9)]);
        $this->libraryMapper->method('find')->willThrowException(new DoesNotExistException('x'));
        $this->tmdb->expects($this->atLeastOnce())->method('hasApiKey')->with('creator')->willReturn(true);
        $this->releaseService->expects($this->once())->method('refresh')->with($this->anything(), 'creator', $this->anything());

        $this->job()->runNow();
    }

    public function testSkipsItemsWithoutAnyKey(): void {
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(false);
        $this->releaseService->expects($this->never())->method('refresh');

        $this->job()->runNow();
    }

    public function testOneFailingItemDoesNotStopTheBatch(): void {
        $this->logger = $this->createMock(LoggerInterface::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1), $this->item(2)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $calls = [];
        $this->releaseService->method('refresh')->willReturnCallback(function (WatchlistItem $i) use (&$calls) {
            $calls[] = $i->getId();
            if ($i->getId() === 1) {
                throw new \RuntimeException('gone');
            }
            return false;
        });
        $this->logger->expects($this->once())->method('warning');

        $this->job()->runNow();

        $this->assertSame([1, 2], $calls);
    }

    public function testStopsWhenTmdbAsksToSlowDown(): void {
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1), $this->item(2)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->releaseService->expects($this->once())->method('refresh')
            ->willThrowException(new \RuntimeException('Too many requests', 429));

        $this->job()->runNow();
    }

    public function testEveryLookedAtEntryGoesToTheBackOfTheQueue(): void {
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1), $this->item(2), $this->item(3)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturnOnConsecutiveCalls(true, true, false);
        $this->releaseService->method('refresh')->willReturnOnConsecutiveCalls(true, $this->throwException(new \RuntimeException('gone')));
        $marked = [];
        $this->mapper->method('markReleaseChecked')->willReturnCallback(function (int $id) use (&$marked): void {
            $marked[] = $id;
        });

        $this->job()->runNow();

        $this->assertSame([1, 2, 3], $marked, 'changed, failed and key-less entries are all stamped, so none blocks the rotation');
    }

    public function testAnEntryThatIsRateLimitedEveryTimeDoesNotPinTheQueue(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1), $this->item(2)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->releaseService->method('refresh')->willThrowException(new \RuntimeException('HTTP 429 Too Many Requests', 429));
        $this->mapper->expects($this->once())->method('markReleaseChecked')->with(1, $this->anything());

        $this->job()->runNow();
    }

    public function testAViewerDoesNotSetTheCountryOfTheirEntries(): void {
        $viewer = new LibraryMember();
        $viewer->setPermissionEdit(false);
        $this->memberMapper = $this->createStub(LibraryMemberMapper::class);
        $this->memberMapper->method('findMembership')->willReturn($viewer);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$this->item(1, 9)]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $key === 'default_region' ? ($user === 'creator' ? 'JP' : 'GB') : $default
        );
        $this->releaseService->expects($this->once())->method('refresh')->with($this->anything(), 'owner', 'de-DE', 'GB');

        $this->job()->runNow();
    }

    public function testTheLookupAndTheCheckMarkCarryTheGenerationTheEntryWasLoadedWith(): void {
        $this->mapper = $this->createMock(WatchlistMapper::class);
        $this->releaseService = $this->createMock(WatchlistReleaseService::class);
        $item = $this->item(1);
        $item->setReleaseRegionGen(3);
        $this->mapper->method('findDueForReleaseCheck')->willReturn([$item]);
        $this->libraryMapper->method('find')->willReturn($this->library('owner'));
        $this->tmdb->method('hasApiKey')->willReturn(true);
        $this->userConfig->method('getValueString')->willReturnArgument(3);
        // A country change during the lookup must neither get its date written nor its "due again" mark overwritten.
        $this->releaseService->expects($this->once())->method('refresh')->with($this->anything(), 'owner', 'de-DE', null, 3);
        $this->mapper->expects($this->once())->method('markReleaseChecked')->with(1, $this->anything(), 3);

        $this->job()->runNow();
    }
}
