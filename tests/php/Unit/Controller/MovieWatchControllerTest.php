<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Controller;

use OCA\MovieDB\Controller\MovieWatchController;
use OCA\MovieDB\Db\Movie;
use OCA\MovieDB\Db\MovieWatch;
use OCA\MovieDB\Service\LibraryService;
use OCA\MovieDB\Service\MovieService;
use OCA\MovieDB\Service\MovieWatchService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

/**
 * The history replaces a row with the answer of create/update, so that must carry the
 * platform's name like the list does: another member's platform is unknown to the client.
 */
class MovieWatchControllerTest extends TestCase {
    private MovieWatchController $controller;

    protected function setUp(): void {
        parent::setUp();

        $user = $this->createStub(IUser::class);
        $user->method('getUID')->willReturn('testuser');
        $session = $this->createStub(IUserSession::class);
        $session->method('getUser')->willReturn($user);
        $request = $this->createStub(IRequest::class);
        $request->method('getParams')->willReturn(['rating' => 7]);
        $libraries = $this->createStub(LibraryService::class);
        $libraries->method('resolveLibraryId')->willReturn(1);
        $libraries->method('canEdit')->willReturn(true);
        $movies = $this->createStub(MovieService::class);
        $movies->method('find')->willReturn(new Movie());
        $watches = $this->createStub(MovieWatchService::class);
        $watches->method('create')->willReturn(new MovieWatch());
        $watches->method('update')->willReturn(new MovieWatch());
        $watches->method('withPlatformName')->willReturn(['id' => 10, 'platformName' => 'Arthouse']);

        $this->controller = new MovieWatchController(
            $request, $movies, $watches, $libraries, $session, $this->createStub(LoggerInterface::class)
        );
    }

    public function testUpdateAndCreateAnswerWithThePlatformName(): void {
        $this->assertSame('Arthouse', $this->controller->update(1, 10)->getData()['watch']['platformName']);
        $this->assertSame('Arthouse', $this->controller->create(1)->getData()['watch']['platformName']);
    }
}
