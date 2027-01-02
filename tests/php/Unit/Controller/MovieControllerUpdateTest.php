<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Controller;

use OCA\MovieDB\Controller\MovieController;
use OCA\MovieDB\Db\Movie;
use OCA\MovieDB\Db\MovieWatch;
use OCA\MovieDB\Service\LibraryService;
use OCA\MovieDB\Service\MovieService;
use OCA\MovieDB\Service\MovieWatchService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Http;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

/**
 * Tests that MovieController::update persists watch fields (rating, review,
 * dateWatched) to the latest watch entry, not just movie metadata.
 *
 * This is the regression test for the bug where edits to rating/review/date
 * showed a success toast but were silently dropped because MovieService::update
 * no longer handles watch fields in the rewatch model.
 */
class MovieControllerUpdateTest extends TestCase {
    private IRequest $request;
    private MovieService $movieService;
    private MovieWatchService $watchService;
    private LibraryService $libraryService;
    private IUserSession $userSession;
    private LoggerInterface $logger;
    private MovieController $controller;

    private const LIBRARY_ID = 1;

    protected function setUp(): void {
        parent::setUp();

        $this->request = $this->createStub(IRequest::class);
        $this->movieService = $this->createStub(MovieService::class);
        $this->watchService = $this->createMock(MovieWatchService::class);
        $this->libraryService = $this->createStub(LibraryService::class);
        $this->logger = $this->createStub(LoggerInterface::class);
        $this->userSession = $this->createStub(IUserSession::class);

        $user = $this->createStub(IUser::class);
        $user->method('getUID')->willReturn('testuser');
        $this->userSession->method('getUser')->willReturn($user);

        // The controller resolves the libraryId from the request via libraryService.
        $this->libraryService->method('resolveLibraryId')->willReturn(self::LIBRARY_ID);
        $this->libraryService->method('canEdit')->willReturn(true);

        $this->controller = new MovieController(
            $this->request,
            $this->movieService,
            $this->watchService,
            $this->libraryService,
            $this->userSession,
            $this->logger
        );
    }

    private function makeMovie(int $id = 1): Movie {
        $movie = new Movie();
        $movie->setId($id);
        $movie->setTitle('Inception');
        $movie->setUserId('testuser');
        return $movie;
    }

    private function makeWatch(int $id = 10): MovieWatch {
        $watch = new MovieWatch();
        $watch->setId($id);
        $watch->setMovieId(1);
        $watch->setUserId('testuser');
        $watch->setRating(8);
        $watch->setWatchedAt('2024-06-15');
        return $watch;
    }

    public function testUpdatePersistsRatingToLatestWatch(): void {
        $this->request->method('getParams')->willReturn([
            'title' => 'Inception',
            'rating' => 9,
        ]);

        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch()]);

        $this->watchService->expects($this->once())
            ->method('update')
            ->with(10, self::LIBRARY_ID, $this->arrayHasKey('rating'));

        $response = $this->controller->update(1);
        $this->assertEquals(Http::STATUS_OK, $response->getStatus());
    }

    public function testUpdatePersistsReviewToLatestWatch(): void {
        $this->request->method('getParams')->willReturn([
            'title' => 'Inception',
            'review' => 'Still amazing',
        ]);

        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch()]);

        $this->watchService->expects($this->once())
            ->method('update')
            ->with(10, self::LIBRARY_ID, $this->callback(fn($d) => ($d['review'] ?? null) === 'Still amazing'));

        $this->controller->update(1);
    }

    public function testUpdatePersistsDateWatchedToLatestWatch(): void {
        $this->request->method('getParams')->willReturn([
            'title' => 'Inception',
            'dateWatched' => '2025-03-20',
        ]);

        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch()]);

        $this->watchService->expects($this->once())
            ->method('update')
            ->with(10, self::LIBRARY_ID, $this->callback(fn($d) => ($d['watchedAt'] ?? null) === '2025-03-20'));

        $this->controller->update(1);
    }

    public function testUpdateSkipsWatchUpdateWhenNoWatchFields(): void {
        $this->request->method('getParams')->willReturn([
            'title' => 'Inception Remastered',
        ]);

        $this->movieService->method('update')->willReturn($this->makeMovie());

        // watchService::update must NOT be called when no watch fields present
        $this->watchService->expects($this->never())->method('update');

        $response = $this->controller->update(1);
        $this->assertEquals(Http::STATUS_OK, $response->getStatus());
    }

    public function testUpdateCreatesWatchWhenNoWatchesExist(): void {
        $this->request->method('getParams')->willReturn([
            'title' => 'Inception',
            'rating' => 9,
        ]);

        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([]);

        $this->watchService->expects($this->never())->method('update');
        $this->watchService->expects($this->once())
            ->method('create')
            ->with(1, 'testuser', self::LIBRARY_ID, $this->callback(fn($d) => ($d['rating'] ?? null) === 9));

        $response = $this->controller->update(1);
        $this->assertEquals(Http::STATUS_OK, $response->getStatus());
    }

    public function testUpdateUpdatesLatestWatchNotOlderOnes(): void {
        $this->request->method('getParams')->willReturn([
            'rating' => 7,
        ]);

        $latest = $this->makeWatch(20);  // most recent — id 20
        $older  = $this->makeWatch(10);  // older — id 10

        $this->movieService->method('update')->willReturn($this->makeMovie());
        // findByMovie returns DESC order (latest first)
        $this->watchService->method('findRawByMovie')->willReturn([$latest, $older]);

        $this->watchService->expects($this->once())
            ->method('update')
            ->with(20, self::LIBRARY_ID, $this->anything()); // must use id=20, not 10

        $this->controller->update(1);
    }

    public function testUpdateChangesTheViewingTheFormShowed(): void {
        $this->request->method('getParams')->willReturn(['rating' => 7, 'latestWatchId' => 10]);
        $this->movieService->method('update')->willReturn($this->makeMovie());
        // Meanwhile a later viewing was logged
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch(20), $this->makeWatch(10)]);

        $this->watchService->expects($this->once())
            ->method('update')
            ->with(10, self::LIBRARY_ID, $this->anything());

        $this->assertEquals(Http::STATUS_OK, $this->controller->update(1)->getStatus());
    }

    public function testUpdateChangesNothingWhenTheShownViewingIsGone(): void {
        $this->request->method('getParams')->willReturn(['title' => 'Inception', 'rating' => 7, 'latestWatchId' => 10]);
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch(20)]);

        // Saving the movie fields would turn the answer into a 400
        $this->movieService->method('update')->willThrowException(new \LogicException('must not be saved'));
        $this->watchService->expects($this->never())->method('update');
        $this->watchService->expects($this->never())->method('create');

        $this->assertEquals(Http::STATUS_CONFLICT, $this->controller->update(1)->getStatus());
    }

    public function testUpdateChangesNothingWhenTheFirstViewingWasLoggedMeanwhile(): void {
        $this->request->method('getParams')->willReturn(['title' => 'Inception', 'rating' => 7, 'latestWatchId' => null]);
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch(20)]);

        $this->movieService->method('update')->willThrowException(new \LogicException('must not be saved'));
        $this->watchService->expects($this->never())->method('update');
        $this->watchService->expects($this->never())->method('create');

        $this->assertEquals(Http::STATUS_CONFLICT, $this->controller->update(1)->getStatus());
    }

    public function testUpdateCreatesTheFirstViewingWhenTheFormShowedNone(): void {
        $this->request->method('getParams')->willReturn(['rating' => 7, 'latestWatchId' => null]);
        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([]);

        $this->watchService->expects($this->once())->method('create');

        $this->assertEquals(Http::STATUS_OK, $this->controller->update(1)->getStatus());
    }

    public function testNewViewingIsAddedNextToTheOthers(): void {
        $this->request->method('getParams')->willReturn(['rating' => 7, 'latestWatchId' => 10, 'newViewing' => true]);
        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch(20)]);

        $this->watchService->expects($this->never())->method('update');
        $this->watchService->expects($this->once())
            ->method('create')
            ->with(1, 'testuser', self::LIBRARY_ID, ['rating' => 7]);

        $this->assertEquals(Http::STATUS_OK, $this->controller->update(1)->getStatus());
    }

    public function testNewViewingWithOnlyALanguageIsLogged(): void {
        $this->request->method('getParams')->willReturn([
            'rating' => null, 'review' => null, 'dateWatched' => null,
            'platformId' => null, 'languageWatched' => 'de', 'latestWatchId' => null, 'newViewing' => true,
        ]);
        $this->movieService->method('update')->willReturn($this->makeMovie());
        $this->watchService->method('findRawByMovie')->willReturn([$this->makeWatch(20)]);

        $this->watchService->expects($this->never())->method('update');
        $this->watchService->expects($this->once())
            ->method('create')
            ->with(1, 'testuser', self::LIBRARY_ID, $this->callback(fn($d) => $d['languageWatched'] === 'de'));

        $this->assertEquals(Http::STATUS_OK, $this->controller->update(1)->getStatus());
    }

    public function testShowNamesThePlatformOfTheLatestViewing(): void {
        // It can be another member's own platform, which the edit form does not know
        $this->libraryService->method('resolveReadLibraryId')->willReturn(self::LIBRARY_ID);
        $this->movieService->method('findWithLatestWatch')->willReturn(['id' => 1, 'platformId' => 42]);
        $this->watchService->expects($this->once())->method('platformName')->with(42)->willReturn('Arthouse');

        $this->assertSame('Arthouse', $this->controller->show(1)->getData()['movie']['platformName']);
    }
}
