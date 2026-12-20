<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Controller;

use OCA\MovieDB\Controller\SeriesController;
use OCA\MovieDB\Service\LibraryService;
use OCA\MovieDB\Service\SeriesProgressService;
use OCA\MovieDB\Service\SeriesRefreshService;
use OCA\MovieDB\Service\ImportLockedException;
use OCA\MovieDB\Service\SeriesService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Http;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\MockObject;
use PHPUnit\Framework\MockObject\Stub;
use Psr\Log\LoggerInterface;

class SeriesControllerTest extends TestCase {

    private IRequest&Stub $request;
    private SeriesService&Stub $service;
    private LibraryService&Stub $libraryService;
    private SeriesProgressService&Stub $progressService;
    private SeriesRefreshService&Stub $refreshService;
    private IUserSession&Stub $userSession;

    private const LIB = 4;

    protected function setUp(): void {
        parent::setUp();
        $this->request = $this->createStub(IRequest::class);
        $this->service = $this->createStub(SeriesService::class);
        $this->libraryService = $this->createStub(LibraryService::class);
        $this->progressService = $this->createStub(SeriesProgressService::class);
        $this->refreshService = $this->createStub(SeriesRefreshService::class);

        $user = $this->createStub(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $this->userSession = $this->createStub(IUserSession::class);
        $this->userSession->method('getUser')->willReturn($user);
    }

    private function controller(?IUserSession $session = null): SeriesController {
        return new SeriesController(
            $this->request,
            $this->service,
            $this->libraryService,
            $session ?? $this->userSession,
            $this->createStub(LoggerInterface::class),
            $this->progressService,
            $this->refreshService,
        );
    }

    private function params(array $params): void {
        $this->request->method('getParam')->willReturnCallback(fn ($k, $d = null) => $params[$k] ?? $d);
    }

    public function testNewEndpointsRequireAuthentication(): void {
        $session = $this->createStub(IUserSession::class);
        $session->method('getUser')->willReturn(null);
        $controller = $this->controller($session);

        $this->assertSame(Http::STATUS_UNAUTHORIZED, $controller->continueWatching()->getStatus());
        $this->assertSame(Http::STATUS_UNAUTHORIZED, $controller->stopped(1)->getStatus());
        $this->assertSame(Http::STATUS_UNAUTHORIZED, $controller->comingUp()->getStatus());
        $this->assertSame(Http::STATUS_UNAUTHORIZED, $controller->refresh(1)->getStatus());
    }

    public function testContinueWatchingPassesLibraryAndLimit(): void {
        $this->progressService = $this->createMock(SeriesProgressService::class);
        $this->params(['limit' => '7']);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->progressService->expects($this->once())->method('continueWatching')->with(self::LIB, 7)
            ->willReturn([['id' => 1]]);

        $this->assertSame(['series' => [['id' => 1]]], $this->controller()->continueWatching()->getData());
    }

    public function testContinueWatchingDefaultsToTen(): void {
        $this->progressService = $this->createMock(SeriesProgressService::class);
        $this->params([]);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->progressService->expects($this->once())->method('continueWatching')->with(self::LIB, 10)->willReturn([]);

        $this->controller()->continueWatching();
    }

    public function testComingUpPassesLibraryDaysAndLimit(): void {
        $this->progressService = $this->createMock(SeriesProgressService::class);
        $this->params(['days' => '14', 'limit' => '5']);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->progressService->expects($this->once())->method('comingUp')->with(self::LIB, 14, 5)
            ->willReturn([['id' => 3]]);

        $this->assertSame(['series' => [['id' => 3]]], $this->controller()->comingUp()->getData());
    }

    public function testComingUpDefaultsToThirtyDaysAndTenShows(): void {
        $this->progressService = $this->createMock(SeriesProgressService::class);
        $this->params([]);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->progressService->expects($this->once())->method('comingUp')->with(self::LIB, 30, 10)->willReturn([]);

        $this->controller()->comingUp();
    }

    public function testRefreshRequiresEditPermission(): void {
        $this->refreshService = $this->createMock(SeriesRefreshService::class);
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(false);
        $this->refreshService->expects($this->never())->method('refresh');

        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->refresh(1)->getStatus());
    }

    public function testRefreshForInaccessibleLibraryIsForbidden(): void {
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willThrowException(new \InvalidArgumentException());

        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->refresh(1)->getStatus());
    }

    public function testRefreshWithoutAnyTmdbKeyIsABadRequestWithACode(): void {
        $this->refreshService = $this->createMock(SeriesRefreshService::class);
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->refreshService->expects($this->atLeastOnce())->method('hasApiKey')->with('alice')->willReturn(false);
        $this->refreshService->expects($this->never())->method('refresh');

        $response = $this->controller()->refresh(1);

        $this->assertSame(Http::STATUS_BAD_REQUEST, $response->getStatus());
        $this->assertSame('no_api_key', $response->getData()['code']);
    }

    public function testRefreshFallsBackToTheLibraryOwnersKeyForAnEditorWithoutOne(): void {
        $this->refreshService = $this->createMock(SeriesRefreshService::class);
        $this->libraryService = $this->createMock(LibraryService::class);
        $this->params(['language' => 'en-US']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->libraryService->expects($this->atLeastOnce())->method('getOwner')->with(self::LIB)->willReturn('anna');
        $this->refreshService->method('hasApiKey')->willReturnCallback(fn (?string $u) => $u === 'anna');
        $series = new \OCA\MovieDB\Db\Series();
        $this->service->method('find')->willReturn($series);
        $this->service->method('findWithProgress')->willReturn(['id' => 1]);
        $this->refreshService->expects($this->once())->method('refresh')->with($series, 'anna', 'en-US', true)
            ->willReturn(['newEpisodes' => 0, 'updatedEpisodes' => 0, 'newSeasons' => 0]);

        $this->assertSame(Http::STATUS_OK, $this->controller()->refresh(1)->getStatus());
    }

    public function testRefreshPrefersTheUsersOwnKeyOverTheOwners(): void {
        $this->refreshService = $this->createMock(SeriesRefreshService::class);
        $this->libraryService = $this->createMock(LibraryService::class);
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->libraryService->expects($this->never())->method('getOwner');
        $this->refreshService->method('hasApiKey')->willReturn(true);
        $this->service->method('find')->willReturn(new \OCA\MovieDB\Db\Series());
        $this->service->method('findWithProgress')->willReturn(['id' => 1]);
        $this->refreshService->expects($this->once())->method('refresh')
            ->with($this->anything(), 'alice', $this->anything(), true)
            ->willReturn(['newEpisodes' => 0, 'updatedEpisodes' => 0, 'newSeasons' => 0]);

        $this->controller()->refresh(1);
    }

    public function testRefreshWithNeitherUserNorOwnerKeyIsABadRequest(): void {
        $this->refreshService = $this->createMock(SeriesRefreshService::class);
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->libraryService->method('getOwner')->willReturn('anna');
        $this->refreshService->method('hasApiKey')->willReturn(false);
        $this->refreshService->expects($this->never())->method('refresh');

        $this->assertSame('no_api_key', $this->controller()->refresh(1)->getData()['code']);
    }

    public function testRefreshForUnknownSeriesIsNotFound(): void {
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->refreshService->method('hasApiKey')->willReturn(true);
        $this->service->method('find')->willThrowException(new DoesNotExistException('x'));

        $this->assertSame(Http::STATUS_NOT_FOUND, $this->controller()->refresh(99)->getStatus());
    }

    public function testRefreshReadsEverySeasonWithTheCurrentUsersKeyAndTheRequestedLanguage(): void {
        $this->refreshService = $this->createMock(SeriesRefreshService::class);
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['language' => 'de-DE']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->refreshService->method('hasApiKey')->willReturn(true);
        $series = new \OCA\MovieDB\Db\Series();
        $this->service->expects($this->atLeastOnce())->method('find')->with(1, self::LIB)->willReturn($series);
        $this->service->expects($this->atLeastOnce())->method('findWithProgress')->with(1, self::LIB)->willReturn(['id' => 1]);
        $result = ['newEpisodes' => 2, 'updatedEpisodes' => 0, 'newSeasons' => 1];
        $this->refreshService->expects($this->once())->method('refresh')->with($series, 'alice', 'de-DE', true)->willReturn($result);

        $response = $this->controller()->refresh(1);

        $this->assertSame(Http::STATUS_OK, $response->getStatus());
        $this->assertSame(['series' => ['id' => 1], 'result' => $result], $response->getData());
    }

    public function testRefreshReportsTmdbFailuresWithoutLeakingDetails(): void {
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->refreshService->method('hasApiKey')->willReturn(true);
        $this->service->method('find')->willReturn(new \OCA\MovieDB\Db\Series());
        $this->refreshService->method('refresh')->willThrowException(new \RuntimeException('secret url with key', 500));

        $response = $this->controller()->refresh(1);

        $this->assertSame(Http::STATUS_BAD_REQUEST, $response->getStatus());
        $this->assertSame('tmdb_error', $response->getData()['code']);
        $this->assertStringNotContainsString('secret', json_encode($response->getData()));
    }

    public function testRefreshTellsWhenTmdbIsBusy(): void {
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->refreshService->method('hasApiKey')->willReturn(true);
        $this->service->method('find')->willReturn(new \OCA\MovieDB\Db\Series());
        $this->refreshService->method('refresh')->willThrowException(new \RuntimeException('429', 429));

        $this->assertSame('tmdb_busy', $this->controller()->refresh(1)->getData()['code']);
    }

    public function testMarkWatchedPassesTheDayToTheEpisode(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['episodeId' => '11', 'watchedAt' => '2019-05-04']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->once())->method('markEpisodeWatched')->with(1, 11, self::LIB, true, '2019-05-04', false)->willReturn(true);
        $this->service->method('findWithProgress')->willReturn(['id' => 1]);

        $this->assertSame(Http::STATUS_OK, $this->controller()->markWatched(1)->getStatus());
    }

    public function testMarkWatchedPassesReplaceDateOnlyWhenAsked(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['episodeId' => '11', 'watchedAt' => '2019-05-04', 'replaceDate' => true]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->once())->method('markEpisodeWatched')->with(1, 11, self::LIB, true, '2019-05-04', true)->willReturn(true);
        $this->service->method('findWithProgress')->willReturn(['id' => 1]);

        $this->controller()->markWatched(1);
    }

    public function testLostDayEditAnswersWithConflictAndTheCurrentSeries(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['episodeId' => '11', 'watchedAt' => '2019-05-04', 'replaceDate' => true]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->once())->method('markEpisodeWatched')->willReturn(false);
        $this->service->expects($this->once())->method('findWithProgress')->willReturn(['id' => 1]);

        $response = $this->controller()->markWatched(1);

        $this->assertSame(Http::STATUS_CONFLICT, $response->getStatus());
        $this->assertSame('conflict', $response->getData()['code']);
        $this->assertSame(['id' => 1], $response->getData()['series']);
    }

    public function testMarkWatchedWithoutADayPassesNull(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['episodeId' => '11']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->once())->method('markEpisodeWatched')->with(1, 11, self::LIB, true, null, false)->willReturn(true);
        $this->service->method('findWithProgress')->willReturn(['id' => 1]);

        $this->controller()->markWatched(1);
    }

    public function testMarkSeasonWatchedPassesTheDay(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['watchedAt' => '2018-03-02']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->once())->method('markSeasonWatched')->with(1, 2, self::LIB, true, '2018-03-02');
        $this->service->method('findWithProgress')->willReturn(['id' => 1]);

        $this->assertSame(Http::STATUS_OK, $this->controller()->markSeasonWatched(1, 2)->getStatus());
    }

    #[DataProvider('invalidDayProvider')]
    public function testMarkWatchedRejectsAnInvalidDay(string $day): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['episodeId' => '11', 'watchedAt' => $day]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->never())->method('markEpisodeWatched');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->markWatched(1)->getStatus());
    }

    public static function invalidDayProvider(): array {
        return [['yesterday'], ['2019-02-31'], ['04.05.2019']];
    }

    public function testStoppedRequiresEditPermission(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['stopped' => 'true']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(false);
        $this->service->expects($this->never())->method('setStoppedWatching');

        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->stopped(1)->getStatus());
    }

    public function testStoppedForInaccessibleLibraryIsForbidden(): void {
        $this->params([]);
        $this->libraryService->method('resolveLibraryId')->willThrowException(new \InvalidArgumentException());

        $this->assertSame(Http::STATUS_FORBIDDEN, $this->controller()->stopped(1)->getStatus());
    }

    public function testStoppedForUnknownSeriesIsNotFound(): void {
        $this->params(['stopped' => 'true']);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->method('setStoppedWatching')->willThrowException(new DoesNotExistException('x'));

        $this->assertSame(Http::STATUS_NOT_FOUND, $this->controller()->stopped(99)->getStatus());
    }

    #[DataProvider('stoppedProvider')]
    public function testStoppedSetsOrClearsTheFlag(string $param, bool $stopped): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['stopped' => $param]);
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->service->expects($this->once())->method('setStoppedWatching')->with(1, self::LIB, $stopped);
        $this->service->expects($this->atLeastOnce())->method('findWithProgress')->with(1, self::LIB)->willReturn(['id' => 1]);

        $response = $this->controller()->stopped(1);

        $this->assertSame(Http::STATUS_OK, $response->getStatus());
        $this->assertSame(['series' => ['id' => 1]], $response->getData());
    }

    public static function stoppedProvider(): array {
        return [['true', true], ['1', true], ['false', false], ['0', false]];
    }

    public function testIndexPassesAKnownWatchStatusToTheQuery(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['watchStatus' => 'finished']);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->service->expects($this->once())->method('findAll')
            ->with(self::LIB, $this->callback(fn (array $f) => $f['watchStatus'] === 'finished'))->willReturn([]);
        $this->service->expects($this->once())->method('count')
            ->with(self::LIB, $this->callback(fn (array $f) => $f['watchStatus'] === 'finished'))->willReturn(0);
        $this->progressService->method('attachProgress')->willReturn([]);

        $this->assertSame(Http::STATUS_OK, $this->controller()->index()->getStatus());
    }

    public function testIndexWithoutWatchStatusListsAllShows(): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['watchStatus' => '']);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->service->expects($this->once())->method('findAll')
            ->with(self::LIB, $this->callback(fn (array $f) => !isset($f['watchStatus'])))->willReturn([]);
        $this->progressService->method('attachProgress')->willReturn([]);

        $this->controller()->index();
    }

    #[DataProvider('badWatchStatusProvider')]
    public function testIndexRejectsAnUnknownWatchStatus(mixed $value): void {
        $this->service = $this->createMock(SeriesService::class);
        $this->params(['watchStatus' => $value]);
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIB);
        $this->service->expects($this->never())->method('findAll');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->index()->getStatus());
    }

    public static function badWatchStatusProvider(): array {
        return [['bogus'], [['finished']]];
    }

    // ---- create: check and import under the show's lock (#147 review) ----

    private function allowEditing(): void {
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIB);
        $this->libraryService->method('canEdit')->willReturn(true);
        $this->request->method('getParams')->willReturn(['title' => 'Silo', 'tmdbId' => 125988]);
        $this->params([]);
    }

    public function testCreateChecksAndImportsUnderTheShowsLock(): void {
        $this->allowEditing();
        $this->service = $this->createMock(SeriesService::class);
        $insideLock = false;
        $this->service->expects($this->once())
            ->method('withImportLock')
            ->with(self::LIB, 125988, $this->anything())
            ->willReturnCallback(function (int $libraryId, int $tmdbId, callable $fn) use (&$insideLock) {
                $insideLock = true;
                try {
                    return $fn();
                } finally {
                    $insideLock = false;
                }
            });
        $this->service->method('findByTmdbId')->willReturnCallback(function () use (&$insideLock) {
            $this->assertTrue($insideLock, 'duplicate check ran outside the import lock');
            return null;
        });
        $this->service->expects($this->once())->method('createFromTmdb')
            ->willReturnCallback(function () use (&$insideLock) {
                $this->assertTrue($insideLock, 'import ran outside the import lock');
                return new \OCA\MovieDB\Db\Series();
            });

        $this->assertSame(Http::STATUS_CREATED, $this->controller()->create()->getStatus());
    }

    public function testCreateOfATrackedShowStillAnswersConflictWithItsId(): void {
        $this->allowEditing();
        $existing = new \OCA\MovieDB\Db\Series();
        $existing->setId(7);
        $this->service->method('withImportLock')->willReturnCallback(fn ($l, $t, callable $fn) => $fn());
        $this->service->method('findByTmdbId')->willReturn($existing);

        $response = $this->controller()->create();

        $this->assertSame(Http::STATUS_CONFLICT, $response->getStatus());
        $this->assertSame(7, $response->getData()['existingId']);
    }

    public function testCreateAnswersConflictWhenTheOtherImportTakesTooLong(): void {
        $this->allowEditing();
        $this->service->method('withImportLock')->willThrowException(new ImportLockedException('busy'));

        $response = $this->controller()->create();

        $this->assertSame(Http::STATUS_CONFLICT, $response->getStatus());
        $this->assertArrayNotHasKey('existingId', $response->getData());
    }
}
