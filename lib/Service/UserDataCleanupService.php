<?php

declare(strict_types=1);

namespace OCA\MovieDB\Service;

use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\LibraryMember;
use OCA\MovieDB\Db\LibraryMemberMapper;
use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Db\PlatformMapper;
use OCA\MovieDB\Db\QuizResultMapper;
use OCA\MovieDB\Db\WatchlistMapper;
use OCP\IDBConnection;
use Psr\Log\LoggerInterface;

/**
 * Removes the MovieDB data of a deleted Nextcloud user.
 *
 * - Personal libraries are purged (they cannot have members).
 * - A shared library owned by the user goes to the oldest member with edit
 *   permission, else to the oldest member; without members it is purged.
 * - Memberships, custom platforms and quiz results of the user are deleted. Their films in the
 *   libraries that stay are looked up again for the country that counts from now on (the owner's),
 *   and so is every film of a library that changed hands (after the commit, best effort).
 *   Watches that referenced a deleted custom platform lose the platform.
 *
 * Rows the user created inside libraries that survive (movies, watches, …)
 * stay: they belong to the library, not to their creator.
 *
 * Everything runs in ONE transaction: either all of it happens or none.
 */
class UserDataCleanupService {

    public function __construct(
        private LibraryMapper $libraryMapper,
        private LibraryMemberMapper $memberMapper,
        private PlatformMapper $platformMapper,
        private MovieWatchMapper $watchMapper,
        private QuizResultMapper $quizResultMapper,
        private LibraryService $libraryService,
        private WatchlistMapper $watchlistMapper,
        private IDBConnection $db,
        private LoggerInterface $logger,
    ) {
    }

    public function deleteUserData(string $userId): void {
        $purged = 0;
        $handedOver = [];
        $transferred = 0;

        $this->db->beginTransaction();
        try {
            $libraryIds = array_map(fn ($library) => (int)$library->getId(), $this->libraryMapper->findAccessible($userId));
            foreach ($this->libraryMapper->findByOwner($userId) as $library) {
                $heir = $library->getIsPersonal() ? null : $this->pickHeir($library->getId());

                if ($heir === null) {
                    $this->libraryService->purgeLibrary($library->getId());
                    $purged++;
                    continue;
                }

                $library->setOwner($heir->getUserId());
                $this->libraryMapper->update($library);
                // The owner has no member row.
                $this->memberMapper->delete($heir);
                $handedOver[] = (int)$library->getId();
                $transferred++;
            }

            $this->memberMapper->deleteByUser($userId);

            $platformIds = $this->platformMapper->findCustomIdsByUser($userId);
            $this->watchMapper->clearPlatforms($platformIds);
            $this->platformMapper->deleteCustomByUser($userId);

            $this->quizResultMapper->deleteByUser($userId);

            $this->db->commit();
        } catch (\Throwable $e) {
            $this->db->rollBack();
            throw $e;
        }

        $this->requeueFilms($userId, $libraryIds, $handedOver);

        $this->logger->info('MovieDB: cleaned up data of deleted user', [
            'userId' => $userId,
            'librariesPurged' => $purged,
            'librariesTransferred' => $transferred,
            'platformsDeleted' => count($platformIds),
        ]);
    }

    /**
     * After the commit, and not part of the transaction: the Nextcloud account is gone by then
     * and the listener does not run the cleanup again, so a failure here must not undo it. The
     * films then keep their dates until their country is looked up again for another reason.
     *
     * @param int[] $libraryIds libraries the user belonged to
     * @param int[] $handedOver libraries that went to a new owner
     */
    private function requeueFilms(string $userId, array $libraryIds, array $handedOver): void {
        try {
            $this->watchlistMapper->bumpRegionGeneration($userId, $libraryIds);
            $this->watchlistMapper->bumpLibraryRegionGeneration($handedOver);
        } catch (\Throwable $e) {
            $this->logger->warning('MovieDB: could not queue the release dates of a deleted user\'s films for the new country', ['exception' => $e, 'userId' => $userId]);
        }
    }

    /**
     * Editors first, then oldest membership (created_at, then id).
     */
    private function pickHeir(int $libraryId): ?LibraryMember {
        $members = $this->memberMapper->findByLibrary($libraryId);
        if ($members === []) {
            return null;
        }

        usort($members, static function (LibraryMember $a, LibraryMember $b): int {
            return [!$a->getPermissionEdit(), $a->getCreatedAt(), $a->getId()]
                <=> [!$b->getPermissionEdit(), $b->getCreatedAt(), $b->getId()];
        });

        return $members[0];
    }
}
