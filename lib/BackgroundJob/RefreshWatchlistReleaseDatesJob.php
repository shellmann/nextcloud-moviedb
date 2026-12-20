<?php

declare(strict_types=1);

namespace OCA\MovieDB\BackgroundJob;

use DateTime;
use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\LibraryMemberMapper;
use OCA\MovieDB\Db\WatchlistItem;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Service\SeriesRefreshService;
use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Service\WatchlistReleaseService;
use OCA\MovieDB\Util\WatchRegion;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Utility\ITimeFactory;
use OCP\BackgroundJob\IJob;
use OCP\BackgroundJob\TimedJob;
use OCP\Config\IUserConfig;
use Psr\Log\LoggerInterface;

/**
 * Once a day, looks up the release date of watchlist items that have none yet
 * or a date that is still ahead, and takes over what TMDB says (see
 * WatchlistReleaseService). Released titles are not asked again. TMDB gets a
 * short pause between items, far below its rate limit, and the run stops when
 * TMDB asks to slow down. The library owner's TMDB key is used, or the
 * instance-wide one. A film's release date is stored once per entry, so it follows the
 * country of the member who added it (the owner's when that member has left the library).
 * A film that came out long ago is looked up once more for that country (its date there may
 * differ; "Automatic" restores the worldwide date), and again after the member changes the
 * country, leaves the library or changes the role (see WatchlistMapper::bumpRegionGeneration).
 */
class RefreshWatchlistReleaseDatesJob extends TimedJob {
    public const INTERVAL_SECONDS = 24 * 3600;
    public const BATCH_SIZE = 500;
    private const PAUSE_MICROSECONDS = 250000;

    /** @var array<int, string> library id => owner */
    private array $owners = [];

    public function __construct(
        ITimeFactory $time,
        private WatchlistMapper $watchlistMapper,
        private LibraryMapper $libraryMapper,
        private LibraryMemberMapper $memberMapper,
        private WatchlistReleaseService $releaseService,
        private TmdbService $tmdbService,
        private IUserConfig $userConfig,
        private LoggerInterface $logger,
    ) {
        parent::__construct($time);
        $this->setInterval(self::INTERVAL_SECONDS);
        $this->setTimeSensitivity(IJob::TIME_INSENSITIVE);
    }

    protected function run($argument): void {
        $due = $this->watchlistMapper->findDueForReleaseCheck(self::BATCH_SIZE, (new DateTime())->format('Y-m-d'));

        $today = (new DateTime())->format('Y-m-d');
        $windowStart = (new DateTime($today))->modify('-' . WatchlistMapper::RELEASE_CORRECTION_DAYS . ' days')->format('Y-m-d');
        $checked = 0;
        $changed = 0;
        $skipped = 0;
        foreach ($due as $item) {
            $owner = $this->ownerOf($item->getLibraryId(), $item->getUserId());
            $region = WatchRegion::normalize($this->userConfig->getValueString($this->countryOwnerOf($item, $owner), Application::APP_ID, 'default_region', ''));
            $gen = $item->getReleaseRegionGen();
            $released = $item->getReleaseDate() !== null && $item->getReleaseDate() < $windowStart;
            if ($released && ($item->getMediaType() !== 'movie' || ($region === null && $gen === 0))) {
                // Out for a long time and never looked up in a country (or not a film): nothing to ask TMDB.
                $this->markRegionChecked($item, $gen);
                continue;
            }

            if (!$this->tmdbService->hasApiKey($owner)) {
                $skipped++;
                $this->markChecked($item);
                continue;
            }

            try {
                $language = $this->userConfig->getValueString($owner, Application::APP_ID, 'default_language', 'de-DE');
                if ($this->releaseService->refresh($item, $owner, $language, $region, $gen)) {
                    $changed++;
                }
                $checked++;
                $this->markRegionChecked($item, $gen);
            } catch (\Throwable $e) {
                if (SeriesRefreshService::isRateLimited($e)) {
                    $this->logger->warning('TMDB asked to slow down; the release date check continues in the next run.', ['checked' => $checked]);
                    // Back of the queue like the rest: an entry that is rate limited every time must
                    // not stay first and keep everyone behind it from ever being checked.
                    $this->markChecked($item);
                    return;
                }
                // A removed or broken title is simply tried again tomorrow.
                $this->logger->warning('Could not check the release date of a watchlist item at TMDB.', ['exception' => $e, 'itemId' => $item->getId()]);
            }
            $this->markChecked($item);
            $this->pause();
        }

        $this->logger->debug('Watchlist release date check finished.', ['checked' => $checked, 'changed' => $changed, 'skippedWithoutKey' => $skipped]);
    }

    private function markRegionChecked(WatchlistItem $item, int $gen): void {
        try {
            $this->watchlistMapper->markRegionChecked((int)$item->getId(), $gen);
        } catch (\Throwable $e) {
            $this->logger->warning('Could not record the country check.', ['exception' => $e, 'itemId' => $item->getId()]);
        }
    }

    /** Every entry that was looked at (or cannot be) goes to the back of the queue until tomorrow. */
    private function markChecked(WatchlistItem $item): void {
        try {
            // Only while the country generation is the one the entry was loaded with: a country
            // change in between made it due again, and this mark must not hide that.
            $this->watchlistMapper->markReleaseChecked((int)$item->getId(), (new DateTime())->format('Y-m-d H:i:s'), $item->getReleaseRegionGen());
        } catch (\Throwable $e) {
            $this->logger->warning('Could not record the release date check.', ['exception' => $e, 'itemId' => $item->getId()]);
        }
    }

    /** Overridden in tests. */
    protected function pause(): void {
        usleep(self::PAUSE_MICROSECONDS);
    }

    /**
     * Whose country counts for an entry: the member who added it, as long as they may still add
     * entries to the library (owner or editor). Once they have left or are only a viewer, their
     * setting must not move dates that others see: the owner's counts then.
     */
    private function countryOwnerOf(WatchlistItem $item, string $owner): string {
        $creator = $item->getUserId();
        $libraryId = $item->getLibraryId();
        if ($libraryId === null || $creator === $owner) {
            return $creator;
        }
        $membership = $this->memberMapper->findMembership($libraryId, $creator);
        if ($membership !== null && $membership->getPermissionEdit()) {
            return $creator;
        }
        return $owner;
    }

    private function ownerOf(?int $libraryId, string $fallback): string {
        if ($libraryId === null) {
            return $fallback;
        }
        if (!isset($this->owners[$libraryId])) {
            try {
                $this->owners[$libraryId] = $this->libraryMapper->find($libraryId)->getOwner();
            } catch (DoesNotExistException $e) {
                $this->owners[$libraryId] = $fallback;
            }
        }
        return $this->owners[$libraryId];
    }
}
