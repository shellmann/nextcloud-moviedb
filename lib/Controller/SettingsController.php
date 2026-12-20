<?php

declare(strict_types=1);

namespace OCA\MovieDB\Controller;

use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Service\ImportLockService;
use OCA\MovieDB\Service\SettingsService;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Service\WhatsNewService;
use OCA\MovieDB\Util\TmdbApiKey;
use OCA\MovieDB\Util\WatchRegion;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\Config\IUserConfig;
use OCP\IRequest;
use OCP\IUserSession;

class SettingsController extends AuthenticatedController {
    /** Set while the films of a country change are not queued yet (see saveRegion()). */
    private const REGION_REQUEUE_PENDING = 'region_requeue_pending';
    private const REGION_LOCK_TTL = 120;

    use VerifiesTmdbApiKey;

    private IUserConfig $userConfig;
    private SettingsService $settingsService;
    private TmdbService $tmdbService;
    private WatchlistMapper $watchlistMapper;
    private LibraryMapper $libraryMapper;
    private float $regionLockWait = 5.0;

    public function __construct(
        IRequest $request,
        IUserConfig $userConfig,
        IUserSession $userSession,
        SettingsService $settingsService,
        TmdbService $tmdbService,
        WatchlistMapper $watchlistMapper,
        LibraryMapper $libraryMapper,
        private ImportLockService $importLock
    ) {
        parent::__construct(Application::APP_ID, $request, $userSession);
        $this->userConfig = $userConfig;
        $this->settingsService = $settingsService;
        $this->tmdbService = $tmdbService;
        $this->watchlistMapper = $watchlistMapper;
        $this->libraryMapper = $libraryMapper;
    }

    #[NoAdminRequired]
    public function get(): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        return new JSONResponse($this->settingsService->getUserSettings($this->userId));
    }

    #[NoAdminRequired]
    public function update(): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        $data = $this->request->getParams();

        // Validate everything before writing anything, so a rejected request
        // changes nothing.

        // TMDB API key: null leaves it unchanged, an empty string removes it
        $apiKey = null;
        if (isset($data['tmdbApiKey']) && $data['tmdbApiKey'] !== '••••••••') {
            $apiKey = (string)$data['tmdbApiKey'];
            if ($apiKey !== '' && !TmdbApiKey::isValid($apiKey)) {
                return new JSONResponse(['error' => 'Invalid API key format'], Http::STATUS_BAD_REQUEST);
            }
        }

        $language = null;
        if (isset($data['defaultLanguage'])) {
            $language = (string)$data['defaultLanguage'];
            // Validate BCP-47 language format (e.g., en-US, de-DE)
            if (!preg_match('/^[a-z]{2}(-[A-Z]{2})?$/', $language)) {
                return new JSONResponse(['error' => 'Invalid language format'], Http::STATUS_BAD_REQUEST);
            }
        }

        // Country for streaming offers and film release dates: "" = automatic (follows the language)
        $region = null;
        if (array_key_exists('defaultRegion', $data)) {
            $region = is_string($data['defaultRegion']) ? $data['defaultRegion'] : null;
            if ($region === null || ($region !== '' && WatchRegion::normalize($region) === null)) {
                return new JSONResponse(['error' => 'Invalid country format'], Http::STATUS_BAD_REQUEST);
            }
        }

        $appLanguage = null;
        if (isset($data['appLanguage'])) {
            $appLanguage = (string)$data['appLanguage'];
            if (strlen($appLanguage) > 10 || !preg_match('/^[a-z]{2,5}(-[A-Z]{2})?$|^auto$/', $appLanguage)) {
                return new JSONResponse(['error' => 'Invalid app language format'], Http::STATUS_BAD_REQUEST);
            }
        }

        // On/off switches, stored as '1'/'0'
        $switches = [];
        foreach (['showContinueWatching' => 'show_continue_watching', 'showComingUp' => 'show_coming_up', 'notifyReleases' => 'notify_releases', 'showCalendar' => 'show_calendar', 'prefillWatchDate' => 'prefill_watch_date'] as $field => $configKey) {
            if (!array_key_exists($field, $data)) {
                continue;
            }
            $raw = $data[$field];
            if (in_array($raw, [true, 'true', '1', 1], true)) {
                $switches[$configKey] = '1';
            } elseif (in_array($raw, [false, 'false', '0', 0], true)) {
                $switches[$configKey] = '0';
            } else {
                return new JSONResponse(['error' => 'Invalid value for ' . $field], Http::STATUS_BAD_REQUEST);
            }
        }

        // The version whose "What's new" the user dismissed
        $lastSeenVersion = null;
        if (array_key_exists('lastSeenVersion', $data)) {
            $lastSeenVersion = is_string($data['lastSeenVersion']) ? $data['lastSeenVersion'] : '';
            if (!WhatsNewService::isValidVersion($lastSeenVersion)) {
                return new JSONResponse(['error' => 'Invalid version'], Http::STATUS_BAD_REQUEST);
            }
        }

        // Checked last because it is the only check that calls TMDB
        if ($apiKey !== null && $apiKey !== '') {
            if ($error = $this->verifyTmdbApiKey($this->tmdbService, $apiKey)) {
                return $error;
            }
        }

        // The country is changed under a lock per user (see saveRegion()). It is taken before anything
        // is written, so a request that has to give up (409) has changed nothing.
        $lockKey = null;
        $lockToken = null;
        if ($region !== null) {
            // A hash: the key column is 64 characters wide, a user id can be longer.
            $lockKey = 'region:' . substr(hash('sha256', $this->userId), 0, 40);
            $deadline = microtime(true) + $this->regionLockWait;
            while (($lockToken = $this->importLock->tryAcquire($lockKey, self::REGION_LOCK_TTL)) === null) {
                if (microtime(true) >= $deadline) {
                    return new JSONResponse(['error' => 'The country is being changed right now, please try again'], Http::STATUS_CONFLICT);
                }
                usleep(100000);
            }
        }

        try {
            if ($apiKey === '') {
                $this->userConfig->deleteUserConfig($this->userId, Application::APP_ID, 'tmdb_api_key');
            } elseif ($apiKey !== null) {
                // Stored as sensitive
                $this->userConfig->setValueString(
                    $this->userId,
                    Application::APP_ID,
                    'tmdb_api_key',
                    $apiKey,
                    false,
                    IUserConfig::FLAG_SENSITIVE
                );
            }

            if ($language !== null) {
                $this->userConfig->setValueString($this->userId, Application::APP_ID, 'default_language', $language);
            }

            if ($region !== null) {
                $this->saveRegion($region, $lockKey, $lockToken);
            }

            if ($appLanguage !== null) {
                $this->userConfig->setValueString($this->userId, Application::APP_ID, 'app_language', $appLanguage);
            }

            if ($lastSeenVersion !== null) {
                $this->userConfig->setValueString($this->userId, Application::APP_ID, WhatsNewService::CONFIG_KEY, $lastSeenVersion);
            }

            foreach ($switches as $configKey => $value) {
                $this->userConfig->setValueString($this->userId, Application::APP_ID, $configKey, $value);
            }

            return new JSONResponse(['success' => true]);
        } finally {
            if ($lockKey !== null && $lockToken !== null) {
                $this->importLock->release($lockKey, $lockToken);
            }
        }
    }

    /**
     * Saves the country and queues the member's films for a new release date lookup. Runs under a
     * lock per user, and reads the settings anew first (Nextcloud caches them per request): the
     * overlapping request that held the lock before has finished by then, so what it saved and
     * left behind is seen, and nothing can be cleared that it set meanwhile.
     *
     * A change whose films could not be queued leaves a marker, so that sending the same
     * country again does it (the saved country already matches then). No rollback: a newer
     * change must not be overwritten. Any successful queueing covers all pending changes, it
     * queues the films whatever the country is.
     */
    private function saveRegion(string $region, string $lockKey, string $lockToken): void {
        $this->keepLock($lockKey, $lockToken);
        $this->userConfig->clearCache($this->userId);
        $previousRegion = $this->userConfig->getValueString($this->userId, Application::APP_ID, 'default_region', '');
        $requeue = $previousRegion !== $region
            || $this->userConfig->getValueString($this->userId, Application::APP_ID, self::REGION_REQUEUE_PENDING, '') === '1';
        if ($requeue) {
            $this->userConfig->setValueString($this->userId, Application::APP_ID, self::REGION_REQUEUE_PENDING, '1');
        }
        $this->userConfig->setValueString($this->userId, Application::APP_ID, 'default_region', $region);
        if (!$requeue) {
            return;
        }
        // The lock must still be ours before the part that can take long: if it ran out and another
        // request took over, nothing more is written (the marker stays, repeating the change queues).
        $this->keepLock($lockKey, $lockToken);

        // The release dates of this member's films are looked up once more, in the libraries
        // where their country counts (owner or editor; a viewer or former member moves nothing),
        // and every film in the libraries they own: those of former members and viewers follow the owner.
        $ids = fn (array $libraries): array => array_map(fn ($library) => (int)$library->getId(), $libraries);
        $this->watchlistMapper->bumpRegionGeneration($this->userId, $ids($this->libraryMapper->findEditable($this->userId)));
        $this->watchlistMapper->bumpLibraryRegionGeneration($ids($this->libraryMapper->findByOwner($this->userId)));
        $this->userConfig->deleteUserConfig($this->userId, Application::APP_ID, self::REGION_REQUEUE_PENDING);
    }

    /** Extends the lock; gives up when it was lost (it ran out and another request has it now). */
    private function keepLock(string $key, string $token): void {
        if (!$this->importLock->renew($key, $token, self::REGION_LOCK_TTL)) {
            throw new \RuntimeException('The lock for changing the country was lost');
        }
    }
}
