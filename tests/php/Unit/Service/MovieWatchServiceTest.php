<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Db\MovieWatch;
use OCA\MovieDB\Db\MovieWatchMapper;
use OCA\MovieDB\Db\Platform;
use OCA\MovieDB\Db\PlatformMapper;
use OCA\MovieDB\Service\MovieWatchService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\AppFramework\Db\DoesNotExistException;

/**
 * Unit tests for MovieWatchService — the per-viewing (rewatch) layer.
 */
class MovieWatchServiceTest extends TestCase {
    private MovieWatchMapper $mapper;
    private PlatformMapper $platformMapper;
    private ?MovieWatchService $service = null;

    private const LIBRARY_ID = 1;

    protected function setUp(): void {
        parent::setUp();

        $this->mapper = $this->createStub(MovieWatchMapper::class);
        $this->platformMapper = $this->createStub(PlatformMapper::class);
    }

    private function service(): MovieWatchService {
        return $this->service ??= new MovieWatchService($this->mapper, $this->platformMapper);
    }

    public function testFindByMovie(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $movieId = 7;
        $watches = [
            $this->createWatch(1, $movieId),
            $this->createWatch(2, $movieId),
        ];

        $this->mapper->expects($this->once())
            ->method('findByMovie')
            ->with($movieId, self::LIBRARY_ID)
            ->willReturn($watches);

        $this->platformMapper
            ->method('find')
            ->willThrowException(new DoesNotExistException('not found'));

        $result = $this->service()->findByMovie($movieId, self::LIBRARY_ID);

        $this->assertCount(2, $result);
        $this->assertIsArray($result[0]);
        $this->assertArrayHasKey('platformName', $result[0]);
    }

    public function testWithPlatformNameNamesAnotherMembersPlatform(): void {
        $platform = new Platform();
        $platform->setName('Arthouse');
        $this->platformMapper->method('find')->willReturn($platform); // looked up by id, not per user
        $watch = $this->createWatch(1, 7);
        $watch->setPlatformId(42);

        $row = $this->service()->withPlatformName($watch);

        $this->assertSame('Arthouse', $row['platformName']);
        $this->assertSame(42, $row['platformId']);
    }

    public function testCreatePopulatesWatch(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $movieId = 7;
        $userId = 'testuser';
        $data = [
            'watchedAt' => '2026-08-24',
            'rating' => 8,
            'review' => 'Even better the second time',
            'platformId' => 3,
            'languageWatched' => 'de',
        ];

        $this->mapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(function (MovieWatch $watch) use ($movieId, $userId) {
                return $watch->getMovieId() === $movieId
                    && $watch->getUserId() === $userId
                    && $watch->getWatchedAt() === '2026-08-24'
                    && $watch->getRating() === 8
                    && $watch->getReview() === 'Even better the second time'
                    && $watch->getPlatformId() === 3
                    && $watch->getLanguageWatched() === 'de'
                    && $watch->getCreatedAt() !== '';
            }))
            ->willReturnArgument(0);

        $result = $this->service()->create($movieId, $userId, self::LIBRARY_ID, $data);

        $this->assertInstanceOf(MovieWatch::class, $result);
        $this->assertEquals(8, $result->getRating());
    }

    public function testCreateWithMinimalData(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $this->mapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(function (MovieWatch $watch) {
                return $watch->getMovieId() === 5
                    && $watch->getRating() === null
                    && $watch->getWatchedAt() === null;
            }))
            ->willReturnArgument(0);

        $result = $this->service()->create(5, 'testuser', self::LIBRARY_ID, []);

        $this->assertInstanceOf(MovieWatch::class, $result);
    }

    public function testCreateRejectsRatingBelowRange(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $this->mapper->expects($this->never())->method('insert');
        $this->expectException(\InvalidArgumentException::class);
        $this->service()->create(1, 'testuser', self::LIBRARY_ID, ['rating' => 0]);
    }

    public function testCreateRejectsRatingAboveRange(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $this->mapper->expects($this->never())->method('insert');
        $this->expectException(\InvalidArgumentException::class);
        $this->service()->create(1, 'testuser', self::LIBRARY_ID, ['rating' => 11]);
    }

    public function testCreateStoresNullForAnEmptyWatchedDate(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        // A cleared date field sends ""; a DATE column rejects it on MySQL/PostgreSQL.
        $this->mapper->expects($this->once())
            ->method('insert')
            ->with($this->callback(fn (MovieWatch $w) => $w->getWatchedAt() === null))
            ->willReturnArgument(0);

        $this->service()->create(5, 'testuser', self::LIBRARY_ID, ['watchedAt' => '']);
    }

    public function testUpdateStoresNullForAnEmptyWatchedDate(): void {
        $watch = $this->createWatch(1, 7);
        $watch->setWatchedAt('2026-08-24');
        $this->mapper->method('find')->willReturn($watch);
        $this->mapper->method('update')->willReturnArgument(0);

        $result = $this->service()->update(1, self::LIBRARY_ID, ['watchedAt' => '']);

        $this->assertNull($result->getWatchedAt());
    }

    public function testUpdateAppliesOnlyProvidedFields(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $watch = $this->createWatch(1, 7);
        $watch->setRating(5);
        $watch->setReview('old');

        $this->mapper->expects($this->once())
            ->method('find')
            ->with(1, self::LIBRARY_ID)
            ->willReturn($watch);

        $this->mapper->expects($this->once())
            ->method('update')
            ->with($this->callback(function (MovieWatch $w) {
                // rating updated, review left untouched
                return $w->getRating() === 9
                    && $w->getReview() === 'old'
                    && $w->getUpdatedAt() !== null;
            }))
            ->willReturnArgument(0);

        $result = $this->service()->update(1, self::LIBRARY_ID, ['rating' => 9]);

        $this->assertEquals(9, $result->getRating());
    }

    public function testUpdateCanNullField(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $watch = $this->createWatch(1, 7);
        $watch->setRating(5);

        $this->mapper->expects($this->once())
            ->method('find')
            ->willReturn($watch);
        $this->mapper->expects($this->once())
            ->method('update')
            ->with($this->callback(function (MovieWatch $w) {
                return $w->getRating() === null;
            }))
            ->willReturnArgument(0);

        $result = $this->service()->update(1, self::LIBRARY_ID, ['rating' => null]);

        $this->assertNull($result->getRating());
    }

    public function testUpdateRejectsInvalidRating(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $watch = $this->createWatch(1, 7);

        $this->mapper->expects($this->once())
            ->method('find')
            ->willReturn($watch);
        $this->mapper->expects($this->never())
            ->method('update');

        $this->expectException(\InvalidArgumentException::class);
        $this->service()->update(1, self::LIBRARY_ID, ['rating' => 99]);
    }

    public function testUpdateThrowsWhenNotFound(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $this->mapper->expects($this->once())
            ->method('find')
            ->willThrowException(new DoesNotExistException('nope'));

        $this->expectException(DoesNotExistException::class);
        $this->service()->update(999, self::LIBRARY_ID, ['rating' => 5]);
    }

    public function testDelete(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $watch = $this->createWatch(1, 7);

        $this->mapper->expects($this->once())
            ->method('find')
            ->with(1, self::LIBRARY_ID)
            ->willReturn($watch);
        $this->mapper->expects($this->once())
            ->method('delete')
            ->with($watch);

        $this->service()->delete(1, self::LIBRARY_ID);
    }

    public function testDeleteThrowsWhenNotFound(): void {
        $this->mapper = $this->createMock(MovieWatchMapper::class);
        $this->mapper->expects($this->once())
            ->method('find')
            ->willThrowException(new DoesNotExistException('nope'));

        $this->expectException(DoesNotExistException::class);
        $this->service()->delete(999, self::LIBRARY_ID);
    }

    private function createWatch(int $id, int $movieId): MovieWatch {
        $watch = new MovieWatch();
        $watch->setId($id);
        $watch->setMovieId($movieId);
        $watch->setUserId('testuser');
        $watch->setCreatedAt('2026-01-01 12:00:00');
        return $watch;
    }
}
