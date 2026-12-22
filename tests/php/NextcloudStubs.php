<?php

declare(strict_types=1);

/**
 * Mock/stub classes for Nextcloud OCP interfaces
 *
 * This file provides minimal implementations of Nextcloud classes
 * to allow running unit tests in standalone mode without a full
 * Nextcloud installation.
 */

namespace OCP {
    interface IRequest {
        public function getParam(string $key, $default = null);
        public function getParams(): array;
        public function getUploadedFile(string $key);
    }
    interface IDateTimeZone {
        public function getTimeZone($timestamp = false, ?string $userId = null): \DateTimeZone;
    }
    interface IUser {
        public function getUID(): ?string;
        public function getDisplayName(): string;
    }
    interface IUserManager {
        public function get(string $uid): ?IUser;
        public function userExists(string $uid): bool;
    }
    interface IUserSession {
        public function getUser(): ?IUser;
    }
    interface IConfig {}
    interface IAppConfig {
        public function getValueString(string $app, string $key, string $default = '', bool $lazy = false): string;
        public function setValueString(string $app, string $key, string $value, bool $lazy = false, bool $sensitive = false): bool;
        public function deleteKey(string $app, string $key): void;
    }
    interface IGroupManager {
        public function isAdmin(string $userId): bool;
    }
    interface IURLGenerator {
        public function imagePath(string $appName, string $file): string;
        public function linkToRouteAbsolute(string $routeName, array $arguments = []): string;
        public function getAbsoluteURL(string $url): string;
    }
    interface IL10N {
        public function t(string $text, $parameters = []): string;
        public function n(string $text_singular, string $text_plural, int $count, array $parameters = []): string;
    }
    class Constants {
        public const PERMISSION_READ = 1;
    }
}

namespace OCP\L10N {
    interface IFactory {
        public function get(string $app, ?string $lang = null): \OCP\IL10N;
        public function findLocale(?string $lang = null): string;
    }
}

namespace OCP {
    interface ICache {
        public function get($key);
        public function set($key, $value, $ttl = 0);
    }
    interface ICacheFactory {
        public function createDistributed(string $prefix = ''): ICache;
    }
}

namespace OCP\Calendar {
    interface ICalendar {
        public function getKey(): string;
        public function getUri(): string;
        public function getDisplayName(): ?string;
        public function getDisplayColor(): ?string;
        public function search(string $pattern, array $searchProperties = [], array $options = [], ?int $limit = null, ?int $offset = null): array;
        public function getPermissions(): int;
        public function isDeleted(): bool;
    }
    interface ICalendarProvider {
        public function getCalendars(string $principalUri, array $calendarUris = []): array;
    }
}

namespace OCP\Notification {
    class UnknownNotificationException extends \InvalidArgumentException {}
    interface INotification {
        public function setApp(string $app): INotification;
        public function setUser(string $user): INotification;
        public function setDateTime(\DateTime $dateTime): INotification;
        public function setObject(string $type, string $id): INotification;
        public function setSubject(string $subject, array $parameters = []): INotification;
        public function setParsedSubject(string $subject): INotification;
        public function setLink(string $link): INotification;
        public function setIcon(string $icon): INotification;
        public function getApp(): string;
        public function getUser(): string;
        public function getObjectType(): string;
        public function getObjectId(): string;
        public function getSubject(): string;
        public function getSubjectParameters(): array;
    }
    interface IManager {
        public function createNotification(): INotification;
        public function notify(INotification $notification): void;
        public function markProcessed(INotification $notification): void;
    }
    interface INotifier {
        public function getID(): string;
        public function getName(): string;
        public function prepare(INotification $notification, string $languageCode): INotification;
    }
}

namespace OCP\Config {
    interface IUserConfig {
        public const FLAG_SENSITIVE = 1;
        public function getValueString(string $userId, string $app, string $key, string $default = '', bool $lazy = false): string;
        public function setValueString(string $userId, string $app, string $key, string $value, bool $lazy = false, int $flags = 0): bool;
        public function deleteUserConfig(string $userId, string $app, string $key): void;
        public function clearCache(string $userId, bool $reload = false): void;
    }
}

namespace OCP\Http\Client {
    interface IResponse {
        public function getBody();
        public function getStatusCode(): int;
    }
    interface IClient {
        public function get(string $uri, array $options = []): IResponse;
    }
    interface IClientService {
        public function newClient(): IClient;
    }
}

namespace OCP\AppFramework\Services {
    interface IInitialState {
        public function provideInitialState(string $key, $data): void;
    }
}

namespace OCP\Settings {
    interface ISettings {
        public function getForm();
        public function getSection();
        public function getPriority();
    }
    interface IIconSection {
        public function getID();
        public function getName();
        public function getPriority();
        public function getIcon();
    }
}

namespace OCP\AppFramework {
    class App {
        public function __construct(string $appName, array $urlParams = []) {}
    }

    class Controller {
        protected $request;
        protected $appName;

        public function __construct(string $appName, $request) {
            $this->appName = $appName;
            $this->request = $request;
        }
    }

    class Http {
        public const STATUS_OK = 200;
        public const STATUS_CREATED = 201;
        public const STATUS_BAD_REQUEST = 400;
        public const STATUS_UNAUTHORIZED = 401;
        public const STATUS_FORBIDDEN = 403;
        public const STATUS_NOT_FOUND = 404;
        public const STATUS_CONFLICT = 409;
        public const STATUS_REQUEST_ENTITY_TOO_LARGE = 413;
        public const STATUS_UNPROCESSABLE_ENTITY = 422;
        public const STATUS_INTERNAL_SERVER_ERROR = 500;
        public const STATUS_BAD_GATEWAY = 502;
    }
}

namespace OCP\AppFramework\Http {
    class Response {
        private $status = 200;

        public function getStatus(): int {
            return $this->status;
        }

        public function setStatus(int $status): void {
            $this->status = $status;
        }

        public function setContentSecurityPolicy($csp): void {}
    }

    class JSONResponse extends Response {
        private $data;

        public function __construct($data = [], int $statusCode = 200) {
            $this->data = $data;
            $this->setStatus($statusCode);
        }

        public function getData() {
            return $this->data;
        }
    }

    class DataDownloadResponse extends Response {}

    class ContentSecurityPolicy {
        public function addAllowedImageDomain(string $domain): void {}
    }

    class TemplateResponse extends Response {
        public const RENDER_AS_BLANK = '';
        public const RENDER_AS_USER = 'user';

        public function __construct(
            private string $appName = '',
            private string $templateName = '',
            private array $params = [],
            private string $renderAs = self::RENDER_AS_USER,
        ) {}

        public function getTemplateName(): string {
            return $this->templateName;
        }

        public function getParams(): array {
            return $this->params;
        }

        public function getRenderAs(): string {
            return $this->renderAs;
        }
    }

    class Http {
        public const STATUS_OK = 200;
        public const STATUS_CREATED = 201;
        public const STATUS_BAD_REQUEST = 400;
        public const STATUS_UNAUTHORIZED = 401;
        public const STATUS_FORBIDDEN = 403;
        public const STATUS_NOT_FOUND = 404;
        public const STATUS_CONFLICT = 409;
        public const STATUS_INTERNAL_SERVER_ERROR = 500;
    }
}

namespace OCP\AppFramework\Http\Attribute {
    #[\Attribute(\Attribute::TARGET_METHOD)]
    class NoAdminRequired {}

    #[\Attribute(\Attribute::TARGET_METHOD)]
    class NoCSRFRequired {}

    #[\Attribute(\Attribute::TARGET_METHOD | \Attribute::IS_REPEATABLE)]
    class UserRateLimit {
        public function __construct(private int $limit = 0, private int $period = 0) {}
    }
}

namespace OCP {
    interface IDBConnection {
        public const PLATFORM_MYSQL = 'mysql';
        public const PLATFORM_ORACLE = 'oracle';
        public const PLATFORM_POSTGRES = 'postgres';
        public const PLATFORM_SQLITE = 'sqlite';

        public function getQueryBuilder(): mixed;
        public function getDatabaseProvider(bool $strict = false): string;
        public function escapeLikeParameter(string $param): string;
        public function beginTransaction(): void;
        public function commit(): void;
        public function rollBack(): void;
        public function insertIgnoreConflict(string $table, array $values): int;
    }
}

namespace OCP\DB\QueryBuilder {
    interface IQueryBuilder {
        public const PARAM_STR = 2;
        public const PARAM_INT = 1;
        public const PARAM_BOOL = 5;
        public const PARAM_NULL = 0;
        public const PARAM_STR_ARRAY = 102;
        public const PARAM_INT_ARRAY = 101;
        public function select(...$selects): static;
        public function addSelect(...$selects): static;
        public function from(string $table, ?string $alias = null): static;
        public function where(string $condition): static;
        public function andWhere(string $condition): static;
        public function orWhere(string $condition): static;
        public function orderBy(string $sort, ?string $order = null): static;
        public function setMaxResults(?int $maxResults): static;
        public function setFirstResult(int $firstResult): static;
        public function leftJoin(string $fromAlias, string $join, string $alias, ?string $condition = null): static;
        public function innerJoin(string $fromAlias, string $join, string $alias, ?string $condition = null): static;
        public function groupBy(...$groupBys): static;
        public function selectAlias(mixed $select, string $alias): static;
        public function selectDistinct(string $select): static;
        public function createNamedParameter(mixed $value, int $type = 2, ?string $placeHolder = null): string;
        public function createFunction(string $call): string;
        public function executeQuery(): mixed;
        public function getSQL(): string;
        public function func(): mixed;
        public function expr(): mixed;
    }
}

namespace OCP\AppFramework\Db {
    class DoesNotExistException extends \Exception {}

    class Entity {
        protected $id;
        private $_fieldTypes = [];
        private $_updatedFields = [];

        /**
         * Like Nextcloud: only fields changed from their current value are
         * written on insert/update, plus those marked explicitly.
         */
        public function getUpdatedFields(): array {
            return $this->_updatedFields;
        }

        protected function markFieldUpdated(string $attribute): void {
            $this->_updatedFields[$attribute] = true;
        }

        public function getId(): ?int {
            return $this->id;
        }

        public function setId(int $id): void {
            $this->id = $id;
        }

        protected function addType(string $name, string $type): void {
            $this->_fieldTypes[$name] = $type;
        }

        // Magic getter/setter support
        public function __call($methodName, $args) {
            if (strpos($methodName, 'set') === 0) {
                $property = lcfirst(substr($methodName, 3));
                $value = $args[0] ?? null;

                if (property_exists($this, $property) && $this->$property === $value) {
                    return;
                }
                $this->_updatedFields[$property] = true;

                // Handle JSON type conversion
                if (isset($this->_fieldTypes[$property]) && $this->_fieldTypes[$property] === 'json') {
                    // If it's a string, decode it; if it's an array, keep it as is
                    if (is_string($value)) {
                        $this->$property = json_decode($value, true);
                    } else {
                        $this->$property = $value;
                    }
                } else {
                    $this->$property = $value;
                }
                return;
            }

            if (strpos($methodName, 'get') === 0) {
                $property = lcfirst(substr($methodName, 3));
                return $this->$property ?? null;
            }

            throw new \BadMethodCallException("Method $methodName does not exist");
        }
    }

    abstract class QBMapper {
        protected $db;
        protected $tableName;
        protected $entityClass;

        public function __construct($db, string $tableName, ?string $entityClass = null) {
            $this->db = $db;
            $this->tableName = $tableName;
            $this->entityClass = $entityClass;
        }

        public function getTableName(): string {
            return $this->tableName;
        }

        public function insert(Entity $entity): Entity {
            return $entity;
        }

        public function update(Entity $entity): Entity {
            return $entity;
        }

        public function delete(Entity $entity): Entity {
            return $entity;
        }

        protected function findEntity($qb): Entity {
            throw new DoesNotExistException('stub: findEntity not implemented');
        }

        protected function findEntities($qb): array {
            return [];
        }
    }
}

namespace Psr\Log {
    interface LoggerInterface {
        public function emergency($message, array $context = []);
        public function alert($message, array $context = []);
        public function critical($message, array $context = []);
        public function error($message, array $context = []);
        public function warning($message, array $context = []);
        public function notice($message, array $context = []);
        public function info($message, array $context = []);
        public function debug($message, array $context = []);
        public function log($level, $message, array $context = []);
    }
}

namespace OCP {
    class Util {
        public static function addScript(string $app, string $script): void {}
        public static function addStyle(string $app, string $style): void {}
    }
}

namespace OCP\App {
    interface IAppManager {
        public function getAppVersion(string $appId, bool $useCache = true): string;
    }
}

namespace OCP\AppFramework\Bootstrap {
    interface IBootstrap {
        public function register(IRegistrationContext $context): void;
        public function boot(IBootContext $context): void;
    }
    interface IRegistrationContext {
        public function registerCalendarProvider(string $class): void;
        public function registerNotifierService(string $notifierClass): void;
        public function registerSearchProvider(string $class): void;
    }
    interface IBootContext {}
}

namespace OCP\EventDispatcher {
    class Event {}
    interface IEventListener {
        public function handle(Event $event): void;
    }
}

namespace OCP\User\Events {
    class UserDeletedEvent extends \OCP\EventDispatcher\Event {
        public function __construct(private \OCP\IUser $user) {}
        public function getUser(): \OCP\IUser {
            return $this->user;
        }
    }
}

namespace OCP\AppFramework\Utility {
    interface ITimeFactory {
        public function getTime(): int;
    }
}

namespace OCP\BackgroundJob {
    interface IJob {
        public const TIME_INSENSITIVE = 0;
        public const TIME_SENSITIVE = 1;
    }

    interface IJobList {
        public function add($job, $argument = null): void;
        public function remove($job, $argument = null): void;
    }

    abstract class QueuedJob implements IJob {
        public function __construct(\OCP\AppFramework\Utility\ITimeFactory $time) {}

        /** Run the job body directly. */
        public function runNow($argument = null): void {
            $this->run($argument);
        }

        abstract protected function run($argument);
    }

    abstract class TimedJob implements IJob {
        protected int $interval = 0;
        protected int $timeSensitivity = self::TIME_SENSITIVE;

        public function __construct(\OCP\AppFramework\Utility\ITimeFactory $time) {}

        public function setInterval(int $seconds): void {
            $this->interval = $seconds;
        }

        public function setTimeSensitivity(int $sensitivity): void {
            $this->timeSensitivity = $sensitivity;
        }

        public function getInterval(): int {
            return $this->interval;
        }

        public function getTimeSensitivity(): int {
            return $this->timeSensitivity;
        }

        /** Run the job body directly (what the job list does after its checks). */
        public function runNow($argument = null): void {
            $this->run($argument);
        }

        abstract protected function run($argument);
    }
}

namespace OCP\Search {
    interface ISearchQuery {
        public function getTerm(): string;
        public function getLimit(): int;
        public function getCursor();
    }
    interface IProvider {
        public function getId(): string;
        public function getName(): string;
        public function getOrder(string $route, array $routeParameters): int;
        public function search(\OCP\IUser $user, ISearchQuery $query): SearchResult;
    }
    class SearchResultEntry implements \JsonSerializable {
        public function __construct(
            private string $thumbnailUrl,
            private string $title,
            private string $subline,
            private string $resourceUrl,
            private string $icon = '',
            private bool $rounded = false,
        ) {
        }
        public function jsonSerialize(): array {
            return get_object_vars($this);
        }
    }
    final class SearchResult implements \JsonSerializable {
        private function __construct(
            private string $name,
            private bool $isPaginated,
            private array $entries,
            private mixed $cursor,
        ) {
        }
        public static function complete(string $name, array $entries): self {
            return new self($name, false, $entries, null);
        }
        public static function paginated(string $name, array $entries, $cursor): self {
            return new self($name, true, $entries, $cursor);
        }
        public function jsonSerialize(): array {
            return get_object_vars($this);
        }
    }
}
