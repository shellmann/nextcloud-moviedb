<?php

declare(strict_types=1);

namespace OCA\MovieDB\Controller;

use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Service\WatchedDayService;
use OCA\MovieDB\Util\DateValue;
use OCP\AppFramework\Http;
use OCP\AppFramework\Http\Attribute\NoAdminRequired;
use OCP\AppFramework\Http\JSONResponse;
use OCP\IRequest;
use OCP\IUserSession;
use Psr\Log\LoggerInterface;

class WatchedController extends AuthenticatedController {
    public function __construct(
        IRequest $request,
        private WatchedDayService $service,
        IUserSession $userSession,
        private LoggerInterface $logger,
    ) {
        parent::__construct(Application::APP_ID, $request, $userSession);
    }

    /**
     * Movies and episodes the user watched on a day (Y-m-d).
     *
     * Like the whole API, a logged-in call needs Nextcloud's request token or
     * the header `OCS-APIRequest: true` (CSRF protection).
     */
    #[NoAdminRequired]
    public function show(string $date): JSONResponse {
        if ($error = $this->requireAuth()) {
            return $error;
        }

        if (DateValue::normalize($date) === null) {
            return new JSONResponse(['error' => 'Invalid date'], Http::STATUS_BAD_REQUEST);
        }

        try {
            return new JSONResponse(['watched' => $this->service->watchedOn($this->userId, $date)]);
        } catch (\Exception $e) {
            $this->logger->error('Failed to list what was watched on a day', [
                'exception' => $e,
                'userId' => $this->userId,
            ]);
            return new JSONResponse(
                ['error' => 'Failed to load what was watched.'],
                Http::STATUS_INTERNAL_SERVER_ERROR
            );
        }
    }
}
