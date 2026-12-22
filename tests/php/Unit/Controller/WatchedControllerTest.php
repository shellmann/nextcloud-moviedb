<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Controller;

use OCA\MovieDB\Controller\WatchedController;
use OCA\MovieDB\Service\WatchedDayService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Http;
use OCP\IRequest;
use OCP\IUser;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

class WatchedControllerTest extends TestCase {
    private function controller(?string $userId, WatchedDayService $service): WatchedController {
        $session = $this->createStub(IUserSession::class);
        if ($userId !== null) {
            $user = $this->createStub(IUser::class);
            $user->method('getUID')->willReturn($userId);
            $session->method('getUser')->willReturn($user);
        }
        return new WatchedController(
            $this->createStub(IRequest::class),
            $service,
            $session,
            $this->createStub(LoggerInterface::class),
        );
    }

    public function testAnswersWithTheUsersDay(): void {
        $service = $this->createMock(WatchedDayService::class);
        $service->expects($this->once())->method('watchedOn')->with('alice', '2026-12-21')->willReturn([]);

        $response = $this->controller('alice', $service)->show('2026-12-21');

        $this->assertSame(Http::STATUS_OK, $response->getStatus());
        $this->assertSame(['watched' => []], $response->getData());
    }

    public function testRefusesADayThatDoesNotExist(): void {
        $response = $this->controller('alice', $this->createStub(WatchedDayService::class))->show('2026-02-30');

        $this->assertSame(Http::STATUS_BAD_REQUEST, $response->getStatus());
    }

    public function testNeedsALogin(): void {
        $response = $this->controller(null, $this->createStub(WatchedDayService::class))->show('2026-12-21');

        $this->assertSame(Http::STATUS_UNAUTHORIZED, $response->getStatus());
    }
}
