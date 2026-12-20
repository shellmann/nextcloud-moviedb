<?php

declare(strict_types=1);

namespace OCA\MovieDB\Service;

use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Util\WatchRegion;
use OCP\Config\IUserConfig;
use OCP\IGroupManager;

/**
 * The settings a user sees: their preferences and which TMDB key is in use.
 *
 * Used by GET /api/settings and for the initial state of the app page, so
 * both always carry the same fields.
 */
class SettingsService {
    public function __construct(
        private IUserConfig $userConfig,
        private TmdbService $tmdbService,
        private IGroupManager $groupManager,
    ) {
    }

    public function getUserSettings(string $userId): array {
        $hasUserApiKey = $this->userConfig->getValueString($userId, Application::APP_ID, 'tmdb_api_key', '') !== '';
        $hasInstanceApiKey = $this->tmdbService->hasInstanceApiKey();

        return [
            'tmdbApiKey' => $hasUserApiKey ? '••••••••' : '', // Don't expose the actual key
            // A personal key overrides the instance-wide one (see TmdbService::getApiKey)
            'hasApiKey' => $hasUserApiKey || $hasInstanceApiKey,
            'hasUserApiKey' => $hasUserApiKey,
            'hasInstanceApiKey' => $hasInstanceApiKey,
            'isAdmin' => $this->groupManager->isAdmin($userId),
            'defaultLanguage' => $this->userConfig->getValueString($userId, Application::APP_ID, 'default_language', 'de-DE'),
            // Country (ISO 3166-1) for streaming offers and film release dates; '' = follow the language (#183).
            'defaultRegion' => WatchRegion::normalize($this->userConfig->getValueString($userId, Application::APP_ID, 'default_region', '')) ?? '',
            'appLanguage' => $this->userConfig->getValueString($userId, Application::APP_ID, 'app_language', 'auto'),
            // Stored as '1'/'0'; on unless the user switched it off.
            'showContinueWatching' => $this->userConfig->getValueString($userId, Application::APP_ID, 'show_continue_watching', '1') !== '0',
            'showComingUp' => $this->userConfig->getValueString($userId, Application::APP_ID, 'show_coming_up', '1') !== '0',
            'notifyReleases' => $this->userConfig->getValueString($userId, Application::APP_ID, 'notify_releases', '1') !== '0',
            'showCalendar' => $this->userConfig->getValueString($userId, Application::APP_ID, 'show_calendar', '1') !== '0',
            // Whether new viewings start with today's date (off: the date field starts empty, #137).
            'prefillWatchDate' => $this->userConfig->getValueString($userId, Application::APP_ID, 'prefill_watch_date', '1') !== '0',
        ];
    }
}
