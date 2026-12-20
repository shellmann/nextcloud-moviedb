<?php

declare(strict_types=1);

namespace OCA\MovieDB\Controller;

use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Service\LibraryService;
use OCA\MovieDB\Service\SeriesProgressService;
use OCA\MovieDB\Service\SeriesRefreshService;
use OCA\MovieDB\Service\ImportLockedException;
use OCA\MovieDB\Service\SeriesService;
use OCA\MovieDB\Util\DateValue;
use OCP\AppFramework\Db\DoesNotExistException;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\Attribute\UserRateLimit;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

/**
 * Controller for TV series CRUD, episode listing, and mark-watched fan-out.
 */
class SeriesController extends AuthenticatedController {
    private SeriesService $service;
    private LibraryService $libraryService;
    private LoggerInterface $logger;
    private SeriesProgressService $progressService;
    private SeriesRefreshService $refreshService;

    public function __construct(
        IRequest $request,
        SeriesService $service,
        LibraryService $libraryService,
        IUserSession $userSession,
        LoggerInterface $logger,
        SeriesProgressService $progressService,
        SeriesRefreshService $refreshService
    ) {
        parent::__construct(Application::APP_ID, $request, $userSession);
        $this->service = $service;
        $this->libraryService = $libraryService;
        $this->logger = $logger;
        $this->progressService = $progressService;
        $this->refreshService = $refreshService;
    }

    #[NoAdminRequired]
    public function index(): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        $libraryId = $this->libraryService->resolveReadLibraryId($this->requestedLibraryId(), $this->userId);

        $page = max(1, (int)$this->request->getParam('page', 1));
        $limit = max(1, min((int)$this->request->getParam('limit', 24), 100));
        $offset = ($page - 1) * $limit;

        $filters = [
            'genre' => $this->request->getParam('genre'),
            'year' => $this->request->getParam('year'),
            'search' => $this->request->getParam('search'),
            'sort' => $this->request->getParam('sort', 'date_watched'),
            'dir' => $this->request->getParam('dir', 'DESC'),
            'favorite' => $this->request->getParam('favorite'),
        ];

        // Empty means all shows; anything else must be a known status.
        $watchStatus = $this->request->getParam('watchStatus', '');
        if ($watchStatus !== '' && $watchStatus !== null) {
            // in_array with strict types also rejects arrays (watchStatus[]=…) without a warning.
            if (!in_array($watchStatus, SeriesProgressService::STATUSES, true)) {
                return new JSONResponse(['error' => 'Invalid watchStatus'], Http::STATUS_BAD_REQUEST);
            }
            $filters['watchStatus'] = $watchStatus;
        }

        $series = $this->service->findAll($libraryId, $filters, $limit, $offset);
        $total = $this->service->count($libraryId, $filters);

        return new JSONResponse([
            'series' => $this->progressService->attachProgress($series, $libraryId),
            'total' => $total,
            'page' => $page,
            'limit' => $limit,
            'totalPages' => (int)ceil($total / $limit),
        ]);
    }

    #[NoAdminRequired]
    public function show(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        $libraryId = $this->libraryService->resolveReadLibraryId($this->requestedLibraryId(), $this->userId);

        try {
            $series = $this->service->findWithProgress($id, $libraryId);
            return new JSONResponse(['series' => $series]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        }
    }

    #[NoAdminRequired]
    public function create(): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        $data = $this->request->getParams();

        if (empty($data['title'])) {
            return new JSONResponse(['error' => 'Title is required'], Http::STATUS_BAD_REQUEST);
        }

        $language = $this->request->getParam('language', 'en-US');

        // Check and import under one lock per show, so a double submit or a second tab
        // can't pass the check twice and import the show twice (#147).
        $create = function () use ($libraryId, $data, $language): JSONResponse {
            if (!empty($data['tmdbId'])) {
                $existing = $this->service->findByTmdbId($libraryId, (int)$data['tmdbId']);
                if ($existing !== null) {
                    return new JSONResponse([
                        'error' => 'Series already in your list',
                        'existingId' => $existing->getId(),
                    ], Http::STATUS_CONFLICT);
                }
            }
            $series = $this->service->createFromTmdb($this->userId, $libraryId, $data, $language);
            return new JSONResponse(['series' => $series], Http::STATUS_CREATED);
        };

        try {
            return !empty($data['tmdbId'])
                ? $this->service->withImportLock($libraryId, (int)$data['tmdbId'], $create)
                : $create();
        } catch (ImportLockedException $e) {
            return new JSONResponse(
                ['error' => 'This show is still being added. Please try again in a moment.'],
                Http::STATUS_CONFLICT
            );
        } catch (\Exception $e) {
            $this->logger->error('Failed to create series', [
                'exception' => $e,
                'userId' => $this->userId,
            ]);
            return new JSONResponse(
                ['error' => 'Failed to create series. Please try again.'],
                Http::STATUS_BAD_REQUEST
            );
        }
    }

    #[NoAdminRequired]
    public function update(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        $data = $this->request->getParams();

        try {
            $series = $this->service->update($id, $libraryId, $data);
            return new JSONResponse(['series' => $series]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        } catch (\Exception $e) {
            $this->logger->error('Failed to update series', [
                'exception' => $e,
                'userId' => $this->userId,
                'seriesId' => $id,
            ]);
            return new JSONResponse(
                ['error' => 'Failed to update series. Please try again.'],
                Http::STATUS_BAD_REQUEST
            );
        }
    }

    #[NoAdminRequired]
    public function destroy(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        try {
            $this->service->delete($id, $libraryId);
            return new JSONResponse(['success' => true]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        }
    }

    #[NoAdminRequired]
    public function episodes(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        $libraryId = $this->libraryService->resolveReadLibraryId($this->requestedLibraryId(), $this->userId);

        try {
            $episodes = $this->service->getEpisodes($id, $libraryId);
            return new JSONResponse(['episodes' => $episodes]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        }
    }

    #[NoAdminRequired]
    public function markWatched(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        // Episodes are a plain watched/unwatched toggle; default true so an
        // omitted flag still marks watched (season/series "mark all" buttons).
        $watched = $this->parseWatchedFlag($this->request->getParam('watched'));

        try {
            // Optional day (Y-m-d) the episode(s) were watched; today when omitted.
            $watchedAt = $this->parseWatchedAt($this->request->getParam('watchedAt'));
            $episodeId = $this->request->getParam('episodeId');
            if ($episodeId !== null && $episodeId !== '') {
                // Single episode.
                // replaceDate: the day of an episode was edited on purpose (a plain mark never overwrites it).
                $replaceDate = in_array($this->request->getParam('replaceDate'), [true, 'true', '1', 1], true);
                if (!$this->service->markEpisodeWatched($id, (int)$episodeId, $libraryId, $watched, $watchedAt, $replaceDate)) {
                    // The day changed meanwhile: say so, and hand back the current state.
                    return new JSONResponse([
                        'error' => 'The watched date was changed by someone else.',
                        'code' => 'conflict',
                        'series' => $this->service->findWithProgress($id, $libraryId),
                    ], Http::STATUS_CONFLICT);
                }
            } else {
                // Whole series.
                $this->service->markSeriesWatched($id, $libraryId, $watched, $watchedAt);
            }
            $series = $this->service->findWithProgress($id, $libraryId);
            return new JSONResponse(['series' => $series]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series or episode not found'], Http::STATUS_NOT_FOUND);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        } catch (\Exception $e) {
            $this->logger->error('Failed to mark watched', [
                'exception' => $e,
                'userId' => $this->userId,
                'seriesId' => $id,
            ]);
            return new JSONResponse(['error' => 'Failed to mark watched. Please try again.'], Http::STATUS_BAD_REQUEST);
        }
    }

    #[NoAdminRequired]
    public function markSeasonWatched(int $id, int $seasonNumber): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        $watched = $this->parseWatchedFlag($this->request->getParam('watched'));

        try {
            $watchedAt = $this->parseWatchedAt($this->request->getParam('watchedAt'));
            $this->service->markSeasonWatched($id, $seasonNumber, $libraryId, $watched, $watchedAt);
            $series = $this->service->findWithProgress($id, $libraryId);
            return new JSONResponse(['series' => $series]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => $e->getMessage()], Http::STATUS_BAD_REQUEST);
        } catch (\Exception $e) {
            $this->logger->error('Failed to mark season watched', [
                'exception' => $e,
                'userId' => $this->userId,
                'seriesId' => $id,
                'seasonNumber' => $seasonNumber,
            ]);
            return new JSONResponse(['error' => 'Failed to mark season watched. Please try again.'], Http::STATUS_BAD_REQUEST);
        }
    }

    /**
     * Dashboard "continue watching": shows with aired, unwatched episodes.
     */
    #[NoAdminRequired]
    public function continueWatching(): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        $libraryId = $this->libraryService->resolveReadLibraryId($this->requestedLibraryId(), $this->userId);
        $limit = (int)$this->request->getParam('limit', 10);

        return new JSONResponse(['series' => $this->progressService->continueWatching($libraryId, $limit)]);
    }

    /**
     * Dashboard "coming up": shows you are up to date on whose next episode airs soon.
     */
    #[NoAdminRequired]
    public function comingUp(): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        $libraryId = $this->libraryService->resolveReadLibraryId($this->requestedLibraryId(), $this->userId);
        $days = (int)$this->request->getParam('days', SeriesProgressService::COMING_UP_DAYS_DEFAULT);
        $limit = (int)$this->request->getParam('limit', SeriesProgressService::COMING_UP_LIMIT_DEFAULT);

        return new JSONResponse(['series' => $this->progressService->comingUp($libraryId, $days, $limit)]);
    }

    /**
     * Update a show's seasons and episodes from TMDB (edit permission). Watched
     * flags are never changed. At most 10 updates a minute per user.
     */
    #[NoAdminRequired]
    #[UserRateLimit(limit: 10, period: 60)]
    public function refresh(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        // The user's own key (or the instance-wide one); in a shared library an editor
        // without one falls back to the owner's key, as the background job does.
        $keyUser = $this->userId;
        if (!$this->refreshService->hasApiKey($keyUser)) {
            $owner = $this->libraryService->getOwner($libraryId);
            if ($owner === null || !$this->refreshService->hasApiKey($owner)) {
                return new JSONResponse(['error' => 'No TMDB API key configured.', 'code' => 'no_api_key'], Http::STATUS_BAD_REQUEST);
            }
            $keyUser = $owner;
        }

        $language = (string)$this->request->getParam('language', 'en-US');

        try {
            $series = $this->service->find($id, $libraryId);
            $result = $this->refreshService->refresh($series, $keyUser, $language, true);
            return new JSONResponse([
                'series' => $this->service->findWithProgress($id, $libraryId),
                'result' => $result,
            ]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        } catch (\Exception $e) {
            $this->logger->error('Failed to refresh a series from TMDB', [
                'exception' => $e,
                'userId' => $this->userId,
                'seriesId' => $id,
            ]);
            $code = SeriesRefreshService::isRateLimited($e) ? 'tmdb_busy' : 'tmdb_error';
            return new JSONResponse(['error' => 'Could not update the show from TMDB. Please try again later.', 'code' => $code], Http::STATUS_BAD_REQUEST);
        }
    }

    /**
     * Set or clear "stop watching" for a show (edit permission, like episodes).
     */
    #[NoAdminRequired]
    public function stopped(int $id): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        try {
            $libraryId = $this->libraryService->resolveLibraryId($this->requestedLibraryId(), $this->userId);
        } catch (\InvalidArgumentException $e) {
            return new JSONResponse(['error' => 'Library not found or access denied.'], Http::STATUS_FORBIDDEN);
        }

        if (!$this->libraryService->canEdit($libraryId, $this->userId)) {
            return new JSONResponse(['error' => 'You do not have edit permission for this library.'], Http::STATUS_FORBIDDEN);
        }

        $stopped = $this->parseWatchedFlag($this->request->getParam('stopped'));

        try {
            $this->service->setStoppedWatching($id, $libraryId, $stopped);
            return new JSONResponse(['series' => $this->service->findWithProgress($id, $libraryId)]);
        } catch (DoesNotExistException $e) {
            return new JSONResponse(['error' => 'Series not found'], Http::STATUS_NOT_FOUND);
        } catch (\Exception $e) {
            $this->logger->error('Failed to update stop-watching status', [
                'exception' => $e,
                'userId' => $this->userId,
                'seriesId' => $id,
            ]);
            return new JSONResponse(['error' => 'Failed to update the show. Please try again.'], Http::STATUS_BAD_REQUEST);
        }
    }

    /**
     * The day an episode was watched: null when the request has none, a strict
     * Y-m-d date otherwise.
     *
     * @throws \InvalidArgumentException when a value is sent that is not a date
     */
    private function parseWatchedAt(mixed $raw): ?string {
        if ($raw === null || $raw === '') {
            return null;
        }
        $date = DateValue::normalize($raw);
        if ($date === null) {
            throw new \InvalidArgumentException('watchedAt must be a date (YYYY-MM-DD).');
        }
        return $date;
    }

    /**
     * Interpret the optional `watched` request param. Absent → true (mark
     * watched); accepts booleans and the strings "false"/"0" for un-marking.
     */
    private function parseWatchedFlag(mixed $raw): bool {
        if ($raw === null) {
            return true;
        }
        if (is_bool($raw)) {
            return $raw;
        }
        return !in_array((string)$raw, ['false', '0', ''], true);
    }
}
