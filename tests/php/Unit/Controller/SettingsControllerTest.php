<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Controller;

use OCA\MovieDB\Controller\SettingsController;
use OCA\MovieDB\Db\Library;
use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Service\ImportLockService;
use OCA\MovieDB\Service\SettingsService;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Http;
use OCP\Config\IUserConfig;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\MockObject\Stub;

class SettingsControllerTest extends TestCase {
    private IRequest $request;
    private IUserConfig $userConfig;
    private SettingsService $settingsService;
    private TmdbService $tmdbService;
    private WatchlistMapper $watchlistMapper;
    private LibraryMapper $libraryMapper;
    private ImportLockService&Stub $importLock;
    private IUserSession&Stub $userSession;
    private ?SettingsController $controller = null;

    protected function setUp(): void {
        parent::setUp();

        $this->request = $this->createStub(IRequest::class);
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->settingsService = $this->createStub(SettingsService::class);
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->watchlistMapper = $this->createStub(WatchlistMapper::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->importLock = $this->createStub(ImportLockService::class);
        $this->importLock->method('tryAcquire')->willReturn('token');
        $this->importLock->method('renew')->willReturn(true);

        $user = $this->createStub(IUser::class);
        $user->method('getUID')->willReturn('alice');
        $this->userSession = $this->createStub(IUserSession::class);
        $this->userSession->method('getUser')->willReturn($user);
    }

    private function controller(): SettingsController {
        return $this->controller ??= new SettingsController(
            $this->request,
            $this->userConfig,
            $this->userSession,
            $this->settingsService,
            $this->tmdbService,
            $this->watchlistMapper,
            $this->libraryMapper,
            $this->importLock
        );
    }

    public function testGetReturnsSettingsFromService(): void {
        $this->settingsService = $this->createMock(SettingsService::class);
        $settings = ['hasApiKey' => true, 'hasUserApiKey' => false, 'hasInstanceApiKey' => true];
        $this->settingsService->expects($this->atLeastOnce())->method('getUserSettings')->with('alice')->willReturn($settings);

        $response = $this->controller()->get();

        $this->assertSame(Http::STATUS_OK, $response->getStatus());
        $this->assertSame($settings, $response->getData());
    }

    public function testSavesVerifiedKeyAsSensitive(): void {
        $this->tmdbService = $this->createMock(TmdbService::class);
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['tmdbApiKey' => 'new-key']);
        $this->tmdbService->expects($this->atLeastOnce())->method('verifyApiKey')->with('new-key')->willReturn(true);

        $this->userConfig->expects($this->once())
            ->method('setValueString')
            ->with('alice', 'moviedb', 'tmdb_api_key', 'new-key', false, IUserConfig::FLAG_SENSITIVE);

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    public function testEmptyKeyRemovesItWithoutAskingTmdb(): void {
        $this->tmdbService = $this->createMock(TmdbService::class);
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['tmdbApiKey' => '']);
        $this->tmdbService->expects($this->never())->method('verifyApiKey');
        $this->userConfig->expects($this->once())
            ->method('deleteUserConfig')
            ->with('alice', 'moviedb', 'tmdb_api_key');

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    public function testLanguageOnlyDoesNotTouchKey(): void {
        $this->tmdbService = $this->createMock(TmdbService::class);
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['defaultLanguage' => 'en-US']);
        $this->tmdbService->expects($this->never())->method('verifyApiKey');
        $this->userConfig->expects($this->never())->method('deleteUserConfig');
        $this->userConfig->expects($this->once())
            ->method('setValueString')
            ->with('alice', 'moviedb', 'default_language', 'en-US');

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    public function testSavesTheChosenCountry(): void {
        $this->userConfig = $this->createStub(IUserConfig::class);
        $saved = [];
        $this->userConfig->method('setValueString')->willReturnCallback(function (string $user, string $app, string $key, string $value) use (&$saved): bool {
            $saved[$key] = $value;
            return true;
        });
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
        $this->assertSame('GB', $saved['default_region']);
    }

    public function testChangingTheCountryQueuesTheFilmsForANewReleaseDateLookup(): void {
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->userConfig->method('getValueString')->willReturn('');
        $this->watchlistMapper = $this->createMock(WatchlistMapper::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $editable = new Library();
        $editable->setId(4);
        $owned = new Library();
        $owned->setId(5);
        // A library where the member is only a viewer is not among them.
        $this->libraryMapper->method('findEditable')->willReturn([$owned, $editable]);
        $this->libraryMapper->method('findByOwner')->willReturn([$owned]);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);
        // Their own films where their country counts; every film in the libraries they own (those of
        // former members and viewers follow the owner).
        $this->watchlistMapper->expects($this->once())->method('bumpRegionGeneration')->with('alice', [5, 4]);
        $this->watchlistMapper->expects($this->once())->method('bumpLibraryRegionGeneration')->with([5]);

        $this->controller()->update();
    }

    /** A config that really stores what is written, so markers can be read back. @param array<string, string> $store */
    private function storingConfig(array &$store): IUserConfig {
        $config = $this->createStub(IUserConfig::class);
        $config->method('getValueString')->willReturnCallback(function (string $user, string $app, string $key, string $default) use (&$store): string {
            return $store[$key] ?? $default;
        });
        $config->method('setValueString')->willReturnCallback(function (string $user, string $app, string $key, string $value) use (&$store): bool {
            $store[$key] = $value;
            return true;
        });
        $config->method('deleteUserConfig')->willReturnCallback(function (string $user, string $app, string $key) use (&$store): void {
            unset($store[$key]);
        });
        return $config;
    }

    public function testAFailedQueueingIsRememberedAndNothingIsRolledBack(): void {
        $store = ['default_region' => 'DE'];
        $this->userConfig = $this->storingConfig($store);
        $this->watchlistMapper = $this->createStub(WatchlistMapper::class);
        $this->watchlistMapper->method('bumpRegionGeneration')->willThrowException(new \RuntimeException('db down'));
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);

        try {
            $this->controller()->update();
            $this->fail('the failure must reach the caller');
        } catch (\RuntimeException) {
        }

        // The country stays as saved (a newer change of another request is never overwritten), the marker stays too.
        $this->assertSame('GB', $store['default_region']);
        $this->assertSame('1', $store['region_requeue_pending'] ?? '');
    }

    public function testSendingTheSameCountryAgainQueuesTheFilmsWhileAQueueingIsPending(): void {
        $store = ['default_region' => 'GB', 'region_requeue_pending' => '1'];
        $this->userConfig = $this->storingConfig($store);
        $this->watchlistMapper = $this->createMock(WatchlistMapper::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);
        $this->watchlistMapper->expects($this->once())->method('bumpRegionGeneration');
        $this->watchlistMapper->expects($this->once())->method('bumpLibraryRegionGeneration');

        $this->controller()->update();

        $this->assertArrayNotHasKey('region_requeue_pending', $store);
    }

    public function testASuccessfulQueueingRemovesTheMarker(): void {
        $store = [];
        $this->userConfig = $this->storingConfig($store);
        $this->watchlistMapper = $this->createStub(WatchlistMapper::class);
        $this->libraryMapper = $this->createStub(LibraryMapper::class);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);

        $this->controller()->update();

        $this->assertSame(['default_region' => 'GB'], $store);
    }

    public function testTheSettingsAreReadAnewUnderTheLockAndTheLockIsReleased(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->userConfig->method('getValueString')->willReturn('');
        $this->importLock = $this->createMock(ImportLockService::class);
        $this->importLock->method('renew')->willReturn(true);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);
        $order = [];
        $this->importLock->expects($this->once())->method('tryAcquire')->with($this->matchesRegularExpression('/^region:[0-9a-f]{40}$/'), $this->anything())
            ->willReturnCallback(function () use (&$order): string {
                $order[] = 'lock';
                return 'tok';
            });
        // Nextcloud caches the settings per request: what an overlapping request stored must be read from the database.
        $this->userConfig->expects($this->once())->method('clearCache')->with('alice')
            ->willReturnCallback(function () use (&$order): void {
                $order[] = 'fresh';
            });
        $this->importLock->expects($this->once())->method('release')->with($this->matchesRegularExpression('/^region:[0-9a-f]{40}$/'), 'tok')
            ->willReturnCallback(function () use (&$order): void {
                $order[] = 'release';
            });

        $this->controller()->update();

        $this->assertSame(['lock', 'fresh', 'release'], $order);
    }

    public function testAVeryLongUserIdStillFitsTheLockKey(): void {
        $user = $this->createStub(IUser::class);
        $user->method('getUID')->willReturn(str_repeat('a', 64));
        $this->userSession = $this->createStub(IUserSession::class);
        $this->userSession->method('getUser')->willReturn($user);
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->importLock = $this->createMock(ImportLockService::class);
        $this->importLock->method('renew')->willReturn(true);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);
        $this->importLock->expects($this->once())->method('tryAcquire')
            ->with($this->callback(fn (string $key) => strlen($key) <= 64), $this->anything())->willReturn('tok');

        $this->controller()->update();
    }

    public function testAGivenUpRequestHasChangedNothingElseEither(): void {
        // API key, language and the rest are saved together with the country: a 409 must not leave half of them behind.
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->importLock = $this->createStub(ImportLockService::class);
        $this->importLock->method('tryAcquire')->willReturn(null);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB', 'defaultLanguage' => 'en-US', 'showCalendar' => true]);
        $this->userConfig->expects($this->never())->method('setValueString');
        $this->userConfig->expects($this->never())->method('deleteUserConfig');
        $controller = $this->controller();
        (new \ReflectionProperty($controller, 'regionLockWait'))->setValue($controller, 0.0);

        $this->assertSame(Http::STATUS_CONFLICT, $controller->update()->getStatus());
    }

    public function testALostLockStopsTheQueueingAndKeepsTheMarker(): void {
        $store = ['default_region' => 'DE'];
        $this->userConfig = $this->storingConfig($store);
        $this->importLock = $this->createStub(ImportLockService::class);
        $this->importLock->method('tryAcquire')->willReturn('tok');
        // Fine at the start, lost by the time the films would be queued.
        $this->importLock->method('renew')->willReturnOnConsecutiveCalls(true, false);
        $this->watchlistMapper = $this->createMock(WatchlistMapper::class);
        $this->watchlistMapper->expects($this->never())->method('bumpRegionGeneration');
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);

        try {
            $this->controller()->update();
            $this->fail('a lost lock must stop the request');
        } catch (\RuntimeException) {
        }

        $this->assertSame('1', $store['region_requeue_pending'] ?? '');
    }

    public function testWhileAnotherChangeOfTheCountryRunsNothingIsSavedOrQueued(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->importLock = $this->createStub(ImportLockService::class);
        $this->importLock->method('tryAcquire')->willReturn(null);
        $this->watchlistMapper = $this->createMock(WatchlistMapper::class);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);
        $this->userConfig->expects($this->never())->method('setValueString');
        $this->watchlistMapper->expects($this->never())->method('bumpRegionGeneration');
        $controller = $this->controller();
        (new \ReflectionProperty($controller, 'regionLockWait'))->setValue($controller, 0.0);

        $this->assertSame(Http::STATUS_CONFLICT, $controller->update()->getStatus());
    }

    public function testSavingTheSameCountryAgainQueuesNothing(): void {
        $store = ['default_region' => 'GB'];
        $this->userConfig = $this->storingConfig($store);
        $this->watchlistMapper = $this->createMock(WatchlistMapper::class);
        $this->request->method('getParams')->willReturn(['defaultRegion' => 'GB']);
        $this->watchlistMapper->expects($this->never())->method('bumpRegionGeneration');
        $this->watchlistMapper->expects($this->never())->method('bumpLibraryRegionGeneration');

        $this->controller()->update();
    }

    public function testAnEmptyCountryMeansAutomaticAndIsSaved(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['defaultRegion' => '']);
        $this->userConfig->expects($this->once())
            ->method('setValueString')
            ->with('alice', 'moviedb', 'default_region', '');

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    #[DataProvider('badCountries')]
    public function testABadCountryIsRejectedAndWritesNothing(mixed $country): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['defaultLanguage' => 'en-US', 'defaultRegion' => $country]);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    public static function badCountries(): array {
        return [['gb'], ['GBR'], ['G'], ['<x>'], [123], [null], [['GB']]];
    }

    public function testInvalidKeyFormatIsRejected(): void {
        $this->tmdbService = $this->createMock(TmdbService::class);
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['tmdbApiKey' => 'not a key']);
        $this->tmdbService->expects($this->never())->method('verifyApiKey');
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    public function testBadLanguageWithValidKeyWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn([
            'tmdbApiKey' => 'new-key',
            'defaultLanguage' => 'not-a-language',
        ]);
        $this->tmdbService->method('verifyApiKey')->willReturn(true);
        $this->userConfig->expects($this->never())->method('setValueString');
        $this->userConfig->expects($this->never())->method('deleteUserConfig');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    public function testBadAppLanguageWithValidLanguageWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn([
            'defaultLanguage' => 'en-US',
            'appLanguage' => 'nope!',
        ]);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    #[DataProvider('continueWatchingProvider')]
    public function testSavesContinueWatchingAsString(mixed $value, string $stored): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['showContinueWatching' => $value]);
        $this->userConfig->expects($this->once())->method('setValueString')
            ->with('alice', 'moviedb', 'show_continue_watching', $stored);

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    public static function continueWatchingProvider(): array {
        return [[true, '1'], ['true', '1'], ['1', '1'], [false, '0'], ['false', '0'], ['0', '0']];
    }

    public function testBadContinueWatchingValueWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn([
            'defaultLanguage' => 'en-US',
            'showContinueWatching' => 'maybe',
        ]);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    #[DataProvider('continueWatchingProvider')]
    public function testSavesComingUpAsString(mixed $value, string $stored): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['showComingUp' => $value]);
        $this->userConfig->expects($this->once())->method('setValueString')
            ->with('alice', 'moviedb', 'show_coming_up', $stored);

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    public function testBadComingUpValueWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn([
            'defaultLanguage' => 'en-US',
            'showComingUp' => 'maybe',
        ]);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    #[DataProvider('continueWatchingProvider')]
    public function testSavesNotifyReleasesAndShowCalendarAsStrings(mixed $value, string $stored): void {
        $this->request->method('getParams')->willReturn(['notifyReleases' => $value, 'showCalendar' => $value]);
        $written = [];
        $this->userConfig->method('setValueString')->willReturnCallback(function ($user, $app, $key, $v) use (&$written) {
            $written[$key] = $v;
            return true;
        });

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
        $this->assertSame(['notify_releases' => $stored, 'show_calendar' => $stored], $written);
    }

    #[DataProvider('continueWatchingProvider')]
    public function testSavesPrefillWatchDateAsString(mixed $value, string $stored): void {
        $this->request->method('getParams')->willReturn(['prefillWatchDate' => $value]);
        $written = [];
        $this->userConfig->method('setValueString')->willReturnCallback(function ($user, $app, $key, $v) use (&$written) {
            $written[$key] = $v;
            return true;
        });

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
        $this->assertSame(['prefill_watch_date' => $stored], $written);
    }

    public function testBadNotificationValueWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['defaultLanguage' => 'en-US', 'showCalendar' => 'maybe']);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    public function testSavesBothDashboardSwitchesTogether(): void {
        $this->request->method('getParams')->willReturn(['showContinueWatching' => false, 'showComingUp' => true]);
        $written = [];
        $this->userConfig->method('setValueString')->willReturnCallback(function ($user, $app, $key, $value) use (&$written) {
            $written[$key] = $value;
            return true;
        });

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
        $this->assertSame(['show_continue_watching' => '0', 'show_coming_up' => '1'], $written);
    }

    public function testSavesTheLastSeenVersion(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['lastSeenVersion' => '1.9.0']);
        $this->userConfig->expects($this->once())->method('setValueString')
            ->with('alice', 'moviedb', 'last_seen_version', '1.9.0');

        $this->assertSame(Http::STATUS_OK, $this->controller()->update()->getStatus());
    }

    public function testBadLastSeenVersionWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn([
            'defaultLanguage' => 'en-US',
            'lastSeenVersion' => ['1.9.0'],
        ]);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $this->controller()->update()->getStatus());
    }

    public function testKeyRejectedByTmdbWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn([
            'tmdbApiKey' => 'wrong-key',
            'defaultLanguage' => 'en-US',
        ]);
        $this->tmdbService->method('verifyApiKey')->willReturn(false);
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_UNPROCESSABLE_ENTITY, $this->controller()->update()->getStatus());
    }

    public function testTmdbUnreachableWritesNothing(): void {
        $this->userConfig = $this->createMock(IUserConfig::class);
        $this->request->method('getParams')->willReturn(['tmdbApiKey' => 'new-key']);
        $this->tmdbService->method('verifyApiKey')->willThrowException(new \RuntimeException('Could not reach TMDB'));
        $this->userConfig->expects($this->never())->method('setValueString');

        $this->assertSame(Http::STATUS_BAD_GATEWAY, $this->controller()->update()->getStatus());
    }
}
