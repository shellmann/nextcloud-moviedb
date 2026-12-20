<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Service\SettingsService;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\Config\IUserConfig;
use OCP\IGroupManager;
use PHPUnit\Framework\Attributes\DataProvider;

class SettingsServiceTest extends TestCase {
    private IUserConfig $userConfig;
    private TmdbService $tmdbService;
    private IGroupManager $groupManager;
    private ?SettingsService $service = null;

    protected function setUp(): void {
        parent::setUp();

        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->tmdbService = $this->createStub(TmdbService::class);
        $this->groupManager = $this->createStub(IGroupManager::class);
    }

    private function service(): SettingsService {
        return $this->service ??= new SettingsService($this->userConfig, $this->tmdbService, $this->groupManager);
    }

    private function givenUserKey(string $userKey): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $userId, string $app, string $key, string $default) => $key === 'tmdb_api_key' ? $userKey : $default
        );
    }

    #[DataProvider('keyProvider')]
    public function testKeyFlags(string $userKey, bool $instanceKey, bool $hasApiKey, bool $hasUserApiKey): void {
        $this->givenUserKey($userKey);
        $this->tmdbService->method('hasInstanceApiKey')->willReturn($instanceKey);

        $settings = $this->service()->getUserSettings('alice');

        $this->assertSame($hasApiKey, $settings['hasApiKey']);
        $this->assertSame($hasUserApiKey, $settings['hasUserApiKey']);
        $this->assertSame($instanceKey, $settings['hasInstanceApiKey']);
    }

    public static function keyProvider(): array {
        return [
            'no key' => ['', false, false, false],
            'personal key only' => ['user-key', false, true, true],
            'instance key only' => ['', true, true, false],
            'both keys' => ['user-key', true, true, true],
        ];
    }

    public function testKeyIsMasked(): void {
        $this->givenUserKey('user-key');

        $settings = $this->service()->getUserSettings('alice');

        $this->assertSame('••••••••', $settings['tmdbApiKey']);
        $this->assertNotContains('user-key', $settings);
    }

    public function testLanguagesUseDefaults(): void {
        $this->givenUserKey('');

        $settings = $this->service()->getUserSettings('alice');

        $this->assertSame('de-DE', $settings['defaultLanguage']);
        $this->assertSame('auto', $settings['appLanguage']);
    }

    public function testCountryIsAutomaticByDefault(): void {
        $this->givenUserKey('');

        $this->assertSame('', $this->service()->getUserSettings('alice')['defaultRegion']);
    }

    public function testChosenCountryIsReturned(): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $key === 'default_region' ? 'GB' : $default
        );

        $this->assertSame('GB', $this->service()->getUserSettings('alice')['defaultRegion']);
    }

    public function testAStoredGarbageCountryCountsAsAutomatic(): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $user, string $app, string $key, string $default) => $key === 'default_region' ? 'xx!' : $default
        );

        $this->assertSame('', $this->service()->getUserSettings('alice')['defaultRegion']);
    }

    public function testContinueWatchingIsOnByDefault(): void {
        $this->givenUserKey('');

        $this->assertTrue($this->service()->getUserSettings('alice')['showContinueWatching']);
    }

    public function testContinueWatchingCanBeSwitchedOff(): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $userId, string $app, string $key, string $default) => $key === 'show_continue_watching' ? '0' : $default
        );

        $this->assertFalse($this->service()->getUserSettings('alice')['showContinueWatching']);
    }

    public function testComingUpIsOnByDefault(): void {
        $this->givenUserKey('');

        $this->assertTrue($this->service()->getUserSettings('alice')['showComingUp']);
    }

    public function testComingUpCanBeSwitchedOffIndependently(): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $userId, string $app, string $key, string $default) => $key === 'show_coming_up' ? '0' : $default
        );

        $settings = $this->service()->getUserSettings('alice');
        $this->assertFalse($settings['showComingUp']);
        $this->assertTrue($settings['showContinueWatching']);
    }

    public function testNotificationsAndCalendarAreOnByDefault(): void {
        $this->givenUserKey('');

        $settings = $this->service()->getUserSettings('alice');
        $this->assertTrue($settings['notifyReleases']);
        $this->assertTrue($settings['showCalendar']);
    }

    public function testNotificationsAndCalendarCanBeSwitchedOffIndependently(): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $userId, string $app, string $key, string $default) => $key === 'notify_releases' ? '0' : $default
        );

        $settings = $this->service()->getUserSettings('alice');
        $this->assertFalse($settings['notifyReleases']);
        $this->assertTrue($settings['showCalendar']);
    }

    public function testPrefillWatchDateIsOnByDefault(): void {
        $this->givenUserKey('');

        $this->assertTrue($this->service()->getUserSettings('alice')['prefillWatchDate']);
    }

    public function testPrefillWatchDateCanBeSwitchedOff(): void {
        $this->userConfig->method('getValueString')->willReturnCallback(
            fn (string $userId, string $app, string $key, string $default) => $key === 'prefill_watch_date' ? '0' : $default
        );

        $settings = $this->service()->getUserSettings('alice');
        $this->assertFalse($settings['prefillWatchDate']);
        $this->assertTrue($settings['showCalendar']);
    }

    public function testIsAdmin(): void {
        $this->groupManager = $this->createMock(IGroupManager::class);
        $this->givenUserKey('');
        $this->groupManager->expects($this->atLeastOnce())->method('isAdmin')->with('alice')->willReturn(true);

        $this->assertTrue($this->service()->getUserSettings('alice')['isAdmin']);
    }
}
