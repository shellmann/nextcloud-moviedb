<?php

declare(strict_types=1);

namespace OCA\MovieDB\Service;

use DateTime;
use OCA\MovieDB\Db\Episode;
use OCA\MovieDB\Db\EpisodeMapper;
use OCA\MovieDB\Db\MovieWatch;
use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Db\PlatformMapper;
use OCA\MovieDB\Db\Series;
use OCA\MovieDB\Db\SeriesMapper;
use OCA\MovieDB\Util\DateValue;
use OCA\MovieDB\Util\TmdbEpisode;
use OCA\MovieDB\Util\TmdbSeriesFields;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\IDBConnection;

class SeriesService {
    private SeriesMapper $mapper;
    private EpisodeMapper $episodeMapper;
    private MovieWatchMapper $watchMapper;
    private PlatformMapper $platformMapper;
    private TmdbService $tmdbService;
    private IDBConnection $db;

    /** How long a second import of the same show waits for the first one (seconds). */
    private float $importLockWait = 20.0;

    /**
     * When an import lock runs out if its request dies without releasing it (seconds).
     * A running import renews it after every TMDB season call and as the first write of
     * its transaction, which holds the lock row until commit (renewImportLock), so only
     * a dead request lets it expire.
     */
    private const IMPORT_LOCK_TTL = 300;

    /** @var array{key: string, token: string}|null The import lock this request holds */
    private ?array $heldImportLock = null;

    public function __construct(
        SeriesMapper $mapper,
        EpisodeMapper $episodeMapper,
        MovieWatchMapper $watchMapper,
        PlatformMapper $platformMapper,
        TmdbService $tmdbService,
        IDBConnection $db,
        private ?ReleaseNotificationService $notifications = null,
        private ?ImportLockService $importLock = null,
    ) {
        $this->mapper = $mapper;
        $this->episodeMapper = $episodeMapper;
        $this->watchMapper = $watchMapper;
        $this->platformMapper = $platformMapper;
        $this->tmdbService = $tmdbService;
        $this->db = $db;
    }

    /**
     * Runs $fn while holding the import lock of one show in one library, so two requests
     * can't both pass the "already tracked?" check and import it twice (#147: double-click
     * on "Add to TV Shows", two tabs). $fn must do the check, the import and the commit;
     * the lock is released only afterwards, so a waiting request sees the committed show.
     *
     * The lock is a row in moviedb_import_locks (ImportLockService), so it works whatever
     * the instance's file locking setting. A second request waits for the first instead
     * of failing; the lock is non-blocking, hence the polling. Call it outside a
     * transaction. Without an ImportLockService (unit tests only) $fn runs unguarded.
     *
     * @template T
     * @param callable(): T $fn
     * @return T
     * @throws ImportLockedException when the other import does not finish within the wait
     */
    public function withImportLock(int $libraryId, int $tmdbId, callable $fn): mixed {
        if ($this->importLock === null) {
            return $fn();
        }
        $key = 'series/' . $libraryId . '/' . $tmdbId;
        $deadline = microtime(true) + $this->importLockWait;
        while (($token = $this->importLock->tryAcquire($key, self::IMPORT_LOCK_TTL)) === null) {
            if (microtime(true) >= $deadline) {
                throw new ImportLockedException('TV show ' . $tmdbId . ' is being imported by another request');
            }
            usleep(250_000);
        }
        $this->heldImportLock = ['key' => $key, 'token' => $token];
        try {
            return $fn();
        } finally {
            $this->heldImportLock = null;
            $this->importLock->release($key, $token);
        }
    }

    /**
     * Renews the lease of the import lock this request holds (no-op without one), so a
     * long import never outlives it. A lease that was lost anyway (one call stuck longer
     * than the TTL, and another request took over) aborts the import before it writes.
     *
     * @throws ImportLockedException when the lock is no longer ours
     */
    private function renewImportLock(): void {
        if ($this->heldImportLock === null || $this->importLock === null) {
            return;
        }
        if (!$this->importLock->renew($this->heldImportLock['key'], $this->heldImportLock['token'], self::IMPORT_LOCK_TTL)) {
            throw new ImportLockedException('The import lock expired while the import was running');
        }
    }

    /** @internal Tests only: shorten the wait for a held import lock. */
    public function setImportLockWait(float $seconds): void {
        $this->importLockWait = $seconds;
    }

    /**
     * @throws DoesNotExistException
     */
    public function find(int $id, int $libraryId): Series {
        return $this->mapper->find($id, $libraryId);
    }

    /**
     * @return Series[]
     */
    public function findAll(int $libraryId, array $filters = [], int $limit = 50, int $offset = 0): array {
        return $this->mapper->findAll($libraryId, $filters, $limit, $offset);
    }

    public function count(int $libraryId, array $filters = []): int {
        return $this->mapper->countAll($libraryId, $filters);
    }

    public function existsByTmdbId(int $libraryId, int $tmdbId): bool {
        return $this->mapper->findByTmdbId($libraryId, $tmdbId) !== null;
    }

    public function findByTmdbId(int $libraryId, int $tmdbId): ?Series {
        return $this->mapper->findByTmdbId($libraryId, $tmdbId);
    }

    /**
     * Create a series from TMDB data and eagerly fetch + persist all its episodes
     * (one TMDB call per season). Wrapped in a transaction so a failed episode
     * fetch does not leave a series with a partial episode set.
     *
     * @param array $data Series metadata (title required) + tmdbId to drive the
     *                    per-season episode fetch. $language selects TMDB locale.
     */
    public function createFromTmdb(string $userId, int $libraryId, array $data, string $language = 'en-US'): Series {
        // Pre-fetch all season payloads from TMDB before opening a transaction so
        // slow/failing HTTP calls never hold DB row locks.
        $tmdbId = isset($data['tmdbId']) ? (int)$data['tmdbId'] : null;
        $seasonPayloads = [];
        if ($tmdbId !== null) {
            $seasonNumbers = [];
            foreach (($data['seasons'] ?? []) as $s) {
                if (isset($s['season_number'])) {
                    $seasonNumbers[] = (int)$s['season_number'];
                }
            }
            if (empty($seasonNumbers)) {
                $numSeasons = (int)($data['numberOfSeasons'] ?? 0);
                for ($n = 1; $n <= $numSeasons; $n++) {
                    $seasonNumbers[] = $n;
                }
            }
            $seasonNumbers = array_values(array_unique($seasonNumbers));
            sort($seasonNumbers);

            foreach ($seasonNumbers as $seasonNumber) {
                $seasonPayloads[$seasonNumber] = $this->tmdbService->getSeasonDetails($tmdbId, $seasonNumber, $userId, $language);
                // Season calls run one after another; keep the import lock alive (#147).
                $this->renewImportLock();
            }
        }

        $this->db->beginTransaction();
        try {
            // First write of the transaction: renewing the lock row also locks that row
            // until commit (and on SQLite the whole database). Another request clearing
            // "expired" locks or inserting its own waits for the commit, however long the
            // episode writes take, and then finds this show as already tracked (#147).
            // A lease that was lost before this point rolls back before anything is written.
            $this->renewImportLock();

            $series = new Series();
            $series->setUserId($userId);
            $series->setLibraryId($libraryId);
            $series->setTmdbId($tmdbId);
            $series->setTitle($data['title']);
            $series->setOriginalTitle($data['originalTitle'] ?? null);
            $series->setPosterPath($data['posterPath'] ?? null);
            $series->setBackdropPath($data['backdropPath'] ?? null);
            $series->setOverview($data['overview'] ?? null);
            $series->setGenreIds($data['genreIds'] ?? null);
            $series->setFirstAirDate($data['firstAirDate'] ?? null);
            $series->setFirstAirYear($data['firstAirYear'] ?? $this->extractYear($data['firstAirDate'] ?? null));
            $series->setNumberOfSeasons($data['numberOfSeasons'] ?? null);
            $series->setNumberOfEpisodes($data['numberOfEpisodes'] ?? null);
            $series->setStatus($data['status'] ?? null);
            $series->setCastData($data['castData'] ?? null);
            $series->setDirector($data['director'] ?? null);
            $series->setIsFavorite($data['isFavorite'] ?? false);
            $series->setSeriesType(is_string($data['seriesType'] ?? null) ? mb_substr($data['seriesType'], 0, 32) : null);
            $series->setNetworks(TmdbSeriesFields::sanitizeNetworks($data['networks'] ?? null));
            $series->setTmdbRating(isset($data['tmdbRating']) ? max(0, min(100, (int)$data['tmdbRating'])) : null);
            $series->setTmdbVoteCount(isset($data['tmdbVoteCount']) ? max(0, (int)$data['tmdbVoteCount']) : null);
            $series->setCreatedAt((new DateTime())->format('Y-m-d H:i:s'));

            $series = $this->mapper->insert($series);

            foreach ($seasonPayloads as $seasonNumber => $season) {
                $this->storeSeasonEpisodes($series->getId(), $seasonNumber, $season);
            }

            // If the Add form supplied series-level watch metadata (rating,
            // platform, language, date), persist it as the single series-level
            // watch row. The TV show owns this metadata, not individual episodes.
            if ($this->hasWatchMetadata($data)) {
                $this->upsertSeriesWatch($series->getId(), $userId, $libraryId, $data);
            }

            $this->db->commit();
            return $series;
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }
    }

    private function storeSeasonEpisodes(int $seriesId, int $seasonNumber, array $season): void {
        foreach (($season['episodes'] ?? []) as $ep) {
            $epTmdbId = isset($ep['id']) ? (int)$ep['id'] : null;
            // Skip episodes already stored for this series (idempotent re-fetch).
            // Scoped to seriesId so one user's episodes never block another user's.
            if ($epTmdbId !== null && $this->episodeMapper->findByTmdbIdAndSeries($epTmdbId, $seriesId) !== null) {
                continue;
            }
            $episode = new Episode();
            $episode->setSeriesId($seriesId);
            TmdbEpisode::apply($episode, $ep, $seasonNumber);
            $episode->setCreatedAt((new DateTime())->format('Y-m-d H:i:s'));
            $this->episodeMapper->insert($episode);
        }
    }

    /**
     * Series detail with episodes grouped by season and derived progress.
     *
     * @throws DoesNotExistException
     */
    public function findWithProgress(int $id, int $libraryId): array {
        $series = $this->mapper->find($id, $libraryId);
        $data = $series->jsonSerialize();

        $episodes = $this->episodeMapper->findBySeries($id);
        $today = (new DateTime())->format('Y-m-d');

        $seasons = [];
        $watchedCount = 0;
        $airedCount = 0;
        $nextEpisode = null;

        foreach ($episodes as $ep) {
            $epArr = $ep->jsonSerialize();
            $watched = $ep->getWatched();
            $epArr['watched'] = $watched;

            $aired = $ep->getAirDate() !== null && $ep->getAirDate() <= $today;
            $epArr['aired'] = $aired;

            // Specials (season 0) are excluded from progress denominator.
            $isSpecial = $ep->getSeasonNumber() === 0;
            if ($aired && !$isSpecial) {
                $airedCount++;
                if ($watched) {
                    $watchedCount++;
                } elseif ($nextEpisode === null) {
                    // First aired, unwatched, non-special episode (episodes are
                    // already ordered by season then episode number).
                    $nextEpisode = $epArr;
                }
            }

            $sn = $ep->getSeasonNumber();
            if (!isset($seasons[$sn])) {
                $seasons[$sn] = [
                    'seasonNumber' => $sn,
                    'episodes' => [],
                    'watchedCount' => 0,
                    'airedCount' => 0,
                ];
            }
            $seasons[$sn]['episodes'][] = $epArr;
            if ($aired && !$isSpecial) {
                $seasons[$sn]['airedCount']++;
                if ($watched) {
                    $seasons[$sn]['watchedCount']++;
                }
            }
        }

        ksort($seasons);
        foreach ($seasons as &$season) {
            $season['progress'] = $season['airedCount'] > 0
                ? (int)round(($season['watchedCount'] / $season['airedCount']) * 100)
                : 0;
        }
        unset($season);

        $data['seasons'] = array_values($seasons);
        $data['watchedEpisodeCount'] = $watchedCount;
        $data['airedEpisodeCount'] = $airedCount;
        $data['progress'] = $airedCount > 0 ? (int)round(($watchedCount / $airedCount) * 100) : 0;
        $data['nextEpisode'] = $nextEpisode;
        $data['caughtUp'] = $airedCount > 0 && $watchedCount >= $airedCount;
        $data['watchStatus'] = SeriesProgressService::watchStatus((bool)$series->getStoppedWatching(), $watchedCount, $airedCount);

        // Series-level watch metadata (the TV show's own rating/platform/
        // language/date), read from the single series-level watch row.
        $summary = $this->watchMapper->getSeriesWatchSummary($id, $libraryId);
        $data['rating'] = $summary['rating'];
        $data['review'] = $summary['review'];
        $data['watchedAt'] = $summary['watchedAt'];
        $data['languageWatched'] = $summary['languageWatched'];
        $data['platformId'] = $summary['platformId'];
        $data['platformName'] = null;
        if ($summary['platformId'] !== null) {
            try {
                $data['platformName'] = $this->platformMapper
                    ->find($summary['platformId'])
                    ->getName();
            } catch (\Throwable $e) {
                // Platform was deleted; leave the name null.
            }
        }

        return $data;
    }

    /**
     * @return Episode[]
     */
    public function getEpisodes(int $seriesId, int $libraryId): array {
        // Verify access.
        $this->mapper->find($seriesId, $libraryId);
        return $this->episodeMapper->findBySeries($seriesId);
    }

    /**
     * Set a single episode's watched flag and the day it was watched.
     *
     * Marking watched stores $watchedAt (Y-m-d), or today when none is given;
     * unmarking clears the day. An episode that is already watched keeps its day
     * when it is marked again: another tab or user may have set it, and a stale
     * "mark watched" must not overwrite it. Only $replaceDate (the date was edited
     * on purpose) changes the day of a watched episode; it does nothing for one
     * that is not watched.
     *
     * Updates are conditional on the state that was read. A plain mark or unmark that
     * loses a race has still reached the state it asked for (the other request set the
     * same flag), so it counts as done. Replacing the day is different: if the day
     * changed meanwhile, the edit is not applied and false is returned so the caller
     * can tell the user instead of silently dropping their input.
     *
     * @return bool false when the day could not be replaced because the episode changed meanwhile
     * @throws DoesNotExistException
     */
    public function markEpisodeWatched(int $seriesId, int $episodeId, int $libraryId, bool $watched = true, ?string $watchedAt = null, bool $replaceDate = false): bool {
        $this->mapper->find($seriesId, $libraryId);
        $episode = $this->episodeMapper->find($episodeId);
        if ($episode->getSeriesId() !== $seriesId) {
            throw new DoesNotExistException('Episode does not belong to series');
        }
        if ($replaceDate) {
            if (!$watched || $watchedAt === null) {
                return true; // nothing to replace
            }
            if (!$episode->getWatched()) {
                return false; // unmarked meanwhile: there is no day to edit any more
            }
            if ($episode->getWatchedAt() === $watchedAt) {
                return true; // idempotent
            }
            // Conditional on the day that was read; if it changed meanwhile, report it.
            if ($this->episodeMapper->replaceWatchedAt($episodeId, $episode->getWatchedAt(), $watchedAt) > 0) {
                return true;
            }
            return $this->episodeMapper->find($episodeId)->getWatchedAt() === $watchedAt;
        }
        if ($episode->getWatched() === $watched) {
            return true; // idempotent; a watched episode keeps its day
        }
        // Conditional on the flag that was read. Losing the race means another request set
        // the same flag, so the asked-for state is reached either way.
        $this->episodeMapper->changeWatched($episodeId, (bool)$episode->getWatched(), $watched, $watched ? ($watchedAt ?? $this->today()) : null);
        return true;
    }

    /**
     * Set or clear "stop watching": the show leaves "continue watching" but keeps
     * its episodes and history. Applies to the whole library, like episode flags.
     *
     * @throws DoesNotExistException
     */
    public function setStoppedWatching(int $seriesId, int $libraryId, bool $stopped): void {
        $series = $this->mapper->find($seriesId, $libraryId);
        if ((bool)$series->getStoppedWatching() === $stopped) {
            return; // idempotent
        }
        $series->setStoppedWatching($stopped);
        $series->setUpdatedAt((new DateTime())->format('Y-m-d H:i:s'));
        $this->mapper->update($series);
    }

    /**
     * Flip the watched flag on all aired episodes of a season. Episodes newly
     * marked get $watchedAt (today when null); ones already watched keep their day.
     *
     * @throws DoesNotExistException
     */
    public function markSeasonWatched(int $seriesId, int $seasonNumber, int $libraryId, bool $watched = true, ?string $watchedAt = null): int {
        $this->mapper->find($seriesId, $libraryId);
        $episodes = $this->episodeMapper->findBySeriesAndSeason($seriesId, $seasonNumber);
        return $this->setEpisodesWatched($episodes, $watched, $watchedAt);
    }

    /**
     * Flip the watched flag on all aired episodes of the series (excluding specials).
     * Episodes newly marked get $watchedAt (today when null).
     *
     * @throws DoesNotExistException
     */
    public function markSeriesWatched(int $seriesId, int $libraryId, bool $watched = true, ?string $watchedAt = null): int {
        $this->mapper->find($seriesId, $libraryId);
        $episodes = array_filter(
            $this->episodeMapper->findBySeries($seriesId),
            static fn (Episode $e): bool => $e->getSeasonNumber() !== 0
        );
        return $this->setEpisodesWatched($episodes, $watched, $watchedAt);
    }

    private function today(): string {
        return (new DateTime())->format('Y-m-d');
    }

    /**
     * Flip the watched flag on the aired episodes in $episodes via one bulk
     * UPDATE. Only episodes whose flag actually changes are counted.
     *
     * @param Episode[] $episodes
     * @return int number of episodes whose flag changed
     */
    private function setEpisodesWatched(array $episodes, bool $watched, ?string $watchedAt = null): int {
        $today = $this->today();
        $ids = [];
        foreach ($episodes as $ep) {
            $aired = $ep->getAirDate() !== null && $ep->getAirDate() <= $today;
            if (!$aired) {
                continue;
            }
            if ($ep->getWatched() === $watched) {
                continue; // idempotent
            }
            $ids[] = $ep->getId();
        }
        if (empty($ids)) {
            return 0;
        }
        return $this->episodeMapper->setWatchedForEpisodes($ids, $watched, $watched ? ($watchedAt ?? $today) : null);
    }

    private const WATCH_FIELDS = ['rating', 'platformId', 'languageWatched', 'watchedAt', 'review'];

    /**
     * Does $data carry any series-level watch metadata worth persisting (a value, not null)?
     */
    private function hasWatchMetadata(array $data): bool {
        foreach (self::WATCH_FIELDS as $field) {
            if (isset($data[$field])) {
                return true;
            }
        }
        return false;
    }

    /**
     * Does $data send any series-level watch field at all, null included? An edit that
     * clears a field (watchedAt: null) must still reach the watch row (#137).
     */
    private function sendsWatchMetadata(array $data): bool {
        foreach (self::WATCH_FIELDS as $field) {
            if (array_key_exists($field, $data)) {
                return true;
            }
        }
        return false;
    }

    /**
     * Create or update the single series-level watch row (series_id set,
     * episode_id NULL) carrying the show's rating/platform/language/date.
     */
    public function upsertSeriesWatch(int $seriesId, string $userId, int $libraryId, array $data, bool $defaultToday = true): void {
        $watch = $this->watchMapper->findSeriesWatch($seriesId, $libraryId);
        $isNew = $watch === null;
        // Clearing fields of a show that has no watch row: nothing to store, and no
        // empty row (an edit that only changed the title sends every field as null).
        if ($isNew && !$this->hasWatchMetadata($data)) {
            return;
        }
        if ($isNew) {
            $watch = new MovieWatch();
            $watch->setSeriesId($seriesId);
            $watch->setUserId($userId);
            $watch->setLibraryId($libraryId);
            $watch->setCreatedAt((new DateTime())->format('Y-m-d H:i:s'));
        }

        // A sent date wins, and an empty one means "no date" (#137: the Add form can start
        // blank). Without the key the stored date stays; only a brand-new row gets today,
        // and not from an edit ($defaultToday = false), which leaves the key out when the
        // date was not touched.
        if (array_key_exists('watchedAt', $data)) {
            $watch->setWatchedAt(DateValue::normalize($data['watchedAt']));
        } elseif ($isNew && $defaultToday) {
            $watch->setWatchedAt((new DateTime())->format('Y-m-d'));
        }
        if (array_key_exists('rating', $data)) {
            $watch->setRating($data['rating'] !== null ? (int)$data['rating'] : null);
        }
        if (array_key_exists('review', $data)) {
            $watch->setReview($data['review']);
        }
        if (array_key_exists('platformId', $data)) {
            $watch->setPlatformId($data['platformId'] !== null ? (int)$data['platformId'] : null);
        }
        if (array_key_exists('languageWatched', $data)) {
            $watch->setLanguageWatched($data['languageWatched']);
        }

        if ($isNew) {
            $this->watchMapper->insert($watch);
        } else {
            $this->watchMapper->update($watch);
        }
    }

    /**
     * @throws DoesNotExistException
     */
    public function update(int $id, int $libraryId, array $data): Series {
        $series = $this->mapper->find($id, $libraryId);

        if (isset($data['title'])) {
            $series->setTitle($data['title']);
        }
        if (array_key_exists('overview', $data)) {
            $series->setOverview($data['overview']);
        }
        if (array_key_exists('genreIds', $data)) {
            $series->setGenreIds($data['genreIds']);
        }
        if (array_key_exists('castData', $data)) {
            $series->setCastData($data['castData']);
        }
        if (array_key_exists('director', $data)) {
            $series->setDirector($data['director']);
        }
        if (array_key_exists('isFavorite', $data)) {
            $series->setIsFavorite($data['isFavorite']);
        }

        $series->setUpdatedAt((new DateTime())->format('Y-m-d H:i:s'));

        $updated = $this->mapper->update($series);

        // Series-level watch metadata (rating/platform/language/date) lives in a
        // dedicated watch row, not on the series entity. Persist it if sent, a cleared
        // field (null) included, so the Edit form can remove the date (#137).
        if ($this->sendsWatchMetadata($data)) {
            $this->upsertSeriesWatch($id, $series->getUserId(), $libraryId, $data, false);
        }

        return $updated;
    }

    /**
     * Delete a series and cascade to its episodes and watch rows. No DB FK
     * exists, so the service deletes all three explicitly in a transaction.
     *
     * @throws DoesNotExistException
     */
    public function delete(int $id, int $libraryId): void {
        $series = $this->mapper->find($id, $libraryId);

        $this->db->beginTransaction();
        try {
            $this->watchMapper->deleteBySeries($id, $libraryId);
            $this->episodeMapper->deleteBySeries($id);
            $this->mapper->delete($series);
            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        // After the commit: the notification tables are not part of this transaction, so a
        // rollback must not leave the show with its notifications already gone.
        $this->notifications?->dismissSeries($id);
    }

    private function extractYear(?string $date): ?int {
        if ($date === null) {
            return null;
        }
        $parts = explode('-', $date);
        return isset($parts[0]) && $parts[0] !== '' ? (int)$parts[0] : null;
    }
}
