<?php

declare(strict_types=1);

namespace OCA\MovieDB\Tests\Unit\Service;

use OCA\MovieDB\Service\TmdbService;
use OCA\MovieDB\Tests\Unit\TestCase;
use OCP\Config\IUserConfig;
use OCP\Http\Client\IClient;
use OCP\Http\Client\IClientService;
use OCP\Http\Client\IResponse;
use OCP\IAppConfig;
use OCP\ICache;
use OCP\ICacheFactory;

/**
 * Details and seasons are cached for an hour (#138); the background refreshes
 * ask for fresh data, and a user without a TMDB key never gets a cached answer.
 */
class TmdbServiceCacheTest extends TestCase {
    private IClient $client;
    private IUserConfig $userConfig;
    private IAppConfig $appConfig;
    private ICacheFactory $cacheFactory;
    /** @var array<string, mixed> */
    private array $store = [];
    private ?TmdbService $service = null;

    protected function setUp(): void {
        parent::setUp();

        $this->client = $this->createStub(IClient::class);
        $clientService = $this->createStub(IClientService::class);
        $clientService->method('newClient')->willReturnCallback(fn () => $this->client);
        $this->userConfig = $this->createStub(IUserConfig::class);
        $this->appConfig = $this->createStub(IAppConfig::class);

        $cache = $this->createStub(ICache::class);
        $cache->method('get')->willReturnCallback(fn ($key) => $this->store[$key] ?? null);
        $cache->method('set')->willReturnCallback(function ($key, $value) {
            $this->store[$key] = $value;
            return true;
        });
        $this->cacheFactory = $this->createStub(ICacheFactory::class);
        $this->cacheFactory->method('createDistributed')->willReturn($cache);

        $this->service = new TmdbService($clientService, $this->userConfig, $this->appConfig, $this->cacheFactory);
    }

    private function givenKey(string $key): void {
        $this->userConfig->method('getValueString')->willReturn($key);
    }

    private function response(string $body): IResponse {
        $response = $this->createStub(IResponse::class);
        $response->method('getBody')->willReturn($body);
        return $response;
    }

    private function expectCalls(int $times, string $body): void {
        $this->client = $this->createMock(IClient::class);
        $this->client->expects($this->exactly($times))->method('get')->willReturn($this->response($body));
    }

    public function testMovieDetailsAreFetchedOnceForTheSameLanguage(): void {
        $this->givenKey('key');
        $this->expectCalls(1, '{"id":603,"title":"The Matrix"}');

        $first = $this->service->getMovieDetails(603, 'alice', 'en-US');
        $second = $this->service->getMovieDetails(603, 'bob', 'en-US');

        $this->assertSame('The Matrix', $second['title']);
        $this->assertSame($first, $second);
    }

    public function testAnotherLanguageIsAnotherEntry(): void {
        $this->givenKey('key');
        $this->expectCalls(2, '{"id":603,"title":"x"}');

        $this->service->getMovieDetails(603, 'alice', 'en-US');
        $this->service->getMovieDetails(603, 'alice', 'de-DE');
    }

    public function testACountryAsksForReleaseDatesAndKeepsOnlyTheDateOfThatCountry(): void {
        $this->givenKey('key');
        $this->client = $this->createMock(IClient::class);
        $this->client->expects($this->once())->method('get')
            ->with($this->anything(), $this->callback(fn (array $o) => $o['query']['append_to_response'] === 'credits,release_dates'))
            ->willReturn($this->response(json_encode([
                'id' => 603, 'release_date' => '2027-03-12',
                'release_dates' => ['results' => [
                    ['iso_3166_1' => 'GB', 'release_dates' => [['type' => 3, 'release_date' => '2027-03-19T00:00:00.000Z']]],
                ]],
            ])));

        $details = $this->service->getMovieDetails(603, 'alice', 'en-US', false, 'GB');

        $this->assertSame('2027-03-19', $details['regional_release_date']);
        $this->assertArrayNotHasKey('release_dates', $details);
    }

    public function testWithoutACountryTheDetailsStayAsTheyWere(): void {
        $this->givenKey('key');
        $this->client = $this->createMock(IClient::class);
        $this->client->expects($this->once())->method('get')
            ->with($this->anything(), $this->callback(fn (array $o) => $o['query']['append_to_response'] === 'credits'))
            ->willReturn($this->response('{"id":603,"release_date":"2027-03-12"}'));

        $this->assertArrayNotHasKey('regional_release_date', $this->service->getMovieDetails(603, 'alice', 'en-US'));
    }

    public function testACountryIsAnotherCacheEntry(): void {
        $this->givenKey('key');
        $this->expectCalls(2, '{"id":603,"title":"x"}');

        $this->service->getMovieDetails(603, 'alice', 'en-US');
        $this->service->getMovieDetails(603, 'alice', 'en-US', false, 'GB');
        $this->service->getMovieDetails(603, 'alice', 'en-US', false, 'GB');
    }

    public function testSeriesAndSeasonsAreCached(): void {
        $this->givenKey('key');
        $this->expectCalls(2, '{"id":1,"name":"x","episodes":[]}');

        $this->service->getSeriesDetails(1, 'alice', 'en-US');
        $this->service->getSeriesDetails(1, 'alice', 'en-US');
        $this->service->getSeasonDetails(1, 2, 'alice', 'en-US');
        $this->service->getSeasonDetails(1, 2, 'alice', 'en-US');
    }

    public function testFreshBypassesTheCacheAndRefillsIt(): void {
        $this->givenKey('key');
        $this->client = $this->createMock(IClient::class);
        $this->client->expects($this->exactly(2))->method('get')->willReturnOnConsecutiveCalls(
            $this->response('{"id":1,"name":"old"}'),
            $this->response('{"id":1,"name":"new"}'),
        );

        $this->assertSame('old', $this->service->getSeriesDetails(1, 'alice', 'en-US')['name']);
        $this->assertSame('new', $this->service->getSeriesDetails(1, 'alice', 'en-US', true)['name']);
        $this->assertSame('new', $this->service->getSeriesDetails(1, 'alice', 'en-US')['name']);
    }

    public function testUserWithoutKeyDoesNotGetACachedAnswer(): void {
        $this->givenKey('');
        $this->store['movie:603:en-US'] = ['id' => 603];

        $this->expectException(\Exception::class);
        $this->service->getMovieDetails(603, 'alice', 'en-US');
    }

    public function testFailuresAreNotCached(): void {
        $this->givenKey('key');
        $this->client = $this->createMock(IClient::class);
        $this->client->expects($this->exactly(2))->method('get')->willReturnCallback(function () {
            static $calls = 0;
            if (++$calls === 1) {
                throw new \RuntimeException('429');
            }
            return $this->response('{"id":603,"title":"ok"}');
        });

        try {
            $this->service->getMovieDetails(603, 'alice', 'en-US');
            $this->fail('expected the first call to throw');
        } catch (\RuntimeException) {
        }
        $this->assertSame('ok', $this->service->getMovieDetails(603, 'alice', 'en-US')['title']);
    }

    public function testTheSameSearchIsAskedOnce(): void {
        $this->givenKey('key');
        $this->expectCalls(1, '{"results":[{"id":603}]}');

        $this->service->searchMovies('The Matrix', 1999, 1, 'alice', 'en-US');
        // Case and surrounding spaces make no difference to TMDB, nor to the cache
        $again = $this->service->searchMovies(' the matrix ', 1999, 1, 'bob', 'en-US');

        $this->assertSame(603, $again['results'][0]['id']);
    }

    public function testAnotherYearTypeOrLanguageIsAnotherSearch(): void {
        $this->givenKey('key');
        $this->expectCalls(4, '{"results":[]}');

        $this->service->searchMovies('Matrix', 1999, 1, 'alice', 'en-US');
        $this->service->searchMovies('Matrix', 2003, 1, 'alice', 'en-US');
        $this->service->searchMovies('Matrix', 1999, 1, 'alice', 'de-DE');
        $this->service->searchSeries('Matrix', 1999, 1, 'alice', 'en-US');
    }

    public function testUserWithoutKeyGetsNoCachedSearch(): void {
        $this->givenKey('');
        $this->store['search-movie:' . md5('matrix|||1|en-US')] = ['results' => []];

        $this->expectException(\Exception::class);
        $this->service->searchMovies('Matrix', null, 1, 'alice', 'en-US');
    }

    public function testGenresAreCached(): void {
        $this->givenKey('key');
        $this->expectCalls(1, '{"genres":[]}');

        $this->service->getGenres('alice', 'en-US');
        $this->service->getGenres('bob', 'en-US');
    }
}
