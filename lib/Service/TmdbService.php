<?php

declare(strict_types=1);

namespace OCA\MovieDB\Service;

use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Util\TmdbExtras;
use OCP\Config\IUserConfig;
use OCP\Http\Client\IClientService;
use OCP\ICache;
use OCP\ICacheFactory;
use OCP\IAppConfig;

class TmdbService {
    private const BASE_URL = 'https://api.themoviedb.org/3';
    public const IMAGE_BASE_URL = 'https://image.tmdb.org/t/p';

    private IClientService $clientService;
    private IUserConfig $userConfig;
    private IAppConfig $appConfig;
    private ICacheFactory $cacheFactory;
    private ?ICache $cache = null;

    /**
     * Details and seasons are cached for an hour, so picking the same title twice
     * (or adding many titles at once, #138) does not repeat the TMDB calls. The
     * background refreshes pass $fresh = true: they exist to see new data.
     */
    public const DETAILS_TTL = 3600;

    public function __construct(
        IClientService $clientService,
        IUserConfig $userConfig,
        IAppConfig $appConfig,
        ICacheFactory $cacheFactory
    ) {
        $this->clientService = $clientService;
        $this->userConfig = $userConfig;
        $this->appConfig = $appConfig;
        $this->cacheFactory = $cacheFactory;
    }

    private function cache(): ICache {
        return $this->cache ??= $this->cacheFactory->createDistributed('moviedb-tmdb-details');
    }

    /**
     * @param callable(): array $load
     */
    private function remember(string $key, bool $fresh, callable $load): array {
        if (!$fresh) {
            $cached = $this->cache()->get($key);
            if (is_array($cached)) {
                return $cached;
            }
        }
        $data = $load();
        $this->cache()->set($key, $data, self::DETAILS_TTL);
        return $data;
    }

    /**
     * A cached answer must not let a user without a key through.
     *
     * @throws \Exception
     */
    private function assertApiKey(?string $userId): void {
        if (empty($this->getApiKey($userId))) {
            throw new \Exception('TMDB API key not configured. Please set your API key in settings.');
        }
    }

    private function getApiKey(?string $userId = null): string {
        // Check user-level API key first
        if ($userId !== null) {
            $userKey = $this->userConfig->getValueString($userId, Application::APP_ID, 'tmdb_api_key', '');
            if (!empty($userKey)) {
                return $userKey;
            }
        }
        // Fall back to app-level API key
        return $this->appConfig->getValueString(Application::APP_ID, 'tmdb_api_key', '');
    }

    public function hasApiKey(?string $userId = null): bool {
        return !empty($this->getApiKey($userId));
    }

    public function hasInstanceApiKey(): bool {
        return $this->appConfig->getValueString(Application::APP_ID, 'tmdb_api_key', '') !== '';
    }

    public function setInstanceApiKey(string $apiKey): void {
        // Sensitive values are encrypted at rest and hidden from config listings
        $this->appConfig->setValueString(Application::APP_ID, 'tmdb_api_key', $apiKey, lazy: false, sensitive: true);
    }

    public function deleteInstanceApiKey(): void {
        $this->appConfig->deleteKey(Application::APP_ID, 'tmdb_api_key');
    }

    /**
     * Ask TMDB whether it accepts a key before it is saved.
     *
     * @return bool true if TMDB accepts the key, false if it rejects it
     * @throws \RuntimeException if TMDB can't be reached or gives any other answer
     */
    public function verifyApiKey(string $apiKey): bool {
        $client = $this->clientService->newClient();

        try {
            $response = $client->get(self::BASE_URL . '/authentication', [
                'headers' => [
                    'Authorization' => 'Bearer ' . $apiKey,
                    'Accept' => 'application/json',
                ],
                'timeout' => 10,
                'http_errors' => false,
            ]);
        } catch (\Exception $e) {
            throw new \RuntimeException('Could not reach TMDB', 0, $e);
        }

        $status = $response->getStatusCode();
        if ($status === 200) {
            return true;
        }
        if ($status === 401) {
            return false;
        }
        throw new \RuntimeException('Unexpected TMDB response: HTTP ' . $status);
    }

    /**
     * @throws \Exception
     */
    public function searchMovies(string $query, ?int $year = null, int $page = 1, ?string $userId = null, string $language = 'en-US'): array {
        $this->assertApiKey($userId);
        $key = 'search-movie:' . md5(mb_strtolower(trim($query)) . '|' . ($year ?? '') . '|' . $page . '|' . $language);

        // A list import searches many titles in a row; the same title twice must not cost two calls.
        return $this->remember($key, false, function () use ($query, $year, $page, $userId, $language) {
            $params = [
                'query' => $query,
                'page' => $page,
                'language' => $language,
                'include_adult' => 'false',
            ];
            if ($year !== null) {
                $params['year'] = $year;
            }

            $response = $this->clientService->newClient()->get(self::BASE_URL . '/search/movie', [
                'headers' => [
                    'Authorization' => 'Bearer ' . $this->getApiKey($userId),
                    'Accept' => 'application/json',
                ],
                'query' => $params,
            ]);

            return json_decode($response->getBody(), true);
        });
    }

    /**
     * Trailer and streaming offers of a movie or show, from one TMDB call.
     * Nothing is stored; TmdbExtrasService caches the result.
     *
     * @param string $type "movie" or "tv"
     * @return array{trailer:?array,watch:array}
     * @throws \Exception
     */
    public function getExtras(string $type, int $tmdbId, ?string $userId, string $language, string $region): array {
        if (!in_array($type, ['movie', 'tv'], true)) {
            throw new \InvalidArgumentException('Unsupported media type');
        }
        $apiKey = $this->getApiKey($userId);
        if (empty($apiKey)) {
            throw new \Exception('TMDB API key not configured. Please set your API key in settings.');
        }

        $response = $this->clientService->newClient()->get(self::BASE_URL . '/' . $type . '/' . $tmdbId, [
            'headers' => [
                'Authorization' => 'Bearer ' . $apiKey,
                'Accept' => 'application/json',
            ],
            'query' => [
                'append_to_response' => 'videos,watch/providers',
                'include_video_language' => strtolower(substr($language, 0, 2)) . ',en,null',
                'language' => $language,
            ],
        ]);

        $data = json_decode($response->getBody(), true);
        if (!is_array($data)) {
            throw new \RuntimeException('Unexpected TMDB response');
        }
        $videos = $data['videos']['results'] ?? [];
        $providers = $data['watch/providers']['results'] ?? [];

        return [
            'trailer' => TmdbExtras::pickTrailer(is_array($videos) ? $videos : [], $language),
            'watch' => TmdbExtras::mapProviders(is_array($providers) ? $providers : [], $region),
        ];
    }

    /**
     * @throws \Exception
     */
    public function getMovieDetails(int $tmdbId, ?string $userId = null, string $language = 'en-US', bool $fresh = false, ?string $region = null): array {
        $this->assertApiKey($userId);

        // With a country, the answer also carries `regional_release_date`: the day the film
        // comes out there (#183). The cache key tells the two shapes apart.
        $cacheKey = 'movie:' . $tmdbId . ':' . $language . ($region !== null ? ':' . $region : '');

        return $this->remember($cacheKey, $fresh, function () use ($tmdbId, $userId, $language, $region) {
            $apiKey = $this->getApiKey($userId);
            if (empty($apiKey)) {
                throw new \Exception('TMDB API key not configured. Please set your API key in settings.');
            }

            $client = $this->clientService->newClient();

            $response = $client->get(self::BASE_URL . '/movie/' . $tmdbId, [
                'headers' => [
                    'Authorization' => 'Bearer ' . $apiKey,
                    'Accept' => 'application/json',
                ],
                'query' => [
                    'append_to_response' => $region !== null ? 'credits,release_dates' : 'credits',
                    'language' => $language,
                ],
            ]);

            $data = json_decode($response->getBody(), true);

            // Extract director and main cast
            $data['director'] = $this->extractDirector($data['credits']['crew'] ?? []);
            $data['cast'] = $this->extractMainCast($data['credits']['cast'] ?? [], 10);

            if ($region !== null) {
                $data['regional_release_date'] = TmdbExtras::regionalReleaseDate($data['release_dates']['results'] ?? null, $region);
            }

            // Clean up credits and the per-country list to reduce response size
            unset($data['credits'], $data['release_dates']);

            return $data;
        });
    }

    /**
     * @throws \Exception
     */
    public function getGenres(?string $userId = null, string $language = 'en-US'): array {
        $this->assertApiKey($userId);

        return $this->remember('genres:' . $language, false, function () use ($userId, $language) {
            $response = $this->clientService->newClient()->get(self::BASE_URL . '/genre/movie/list', [
                'headers' => [
                    'Authorization' => 'Bearer ' . $this->getApiKey($userId),
                    'Accept' => 'application/json',
                ],
                'query' => [
                    'language' => $language,
                ],
            ]);

            return json_decode($response->getBody(), true);
        });
    }

    /**
     * @throws \Exception
     */
    public function searchSeries(string $query, ?int $year = null, int $page = 1, ?string $userId = null, string $language = 'en-US'): array {
        $this->assertApiKey($userId);
        $key = 'search-tv:' . md5(mb_strtolower(trim($query)) . '|' . ($year ?? '') . '|' . $page . '|' . $language);

        return $this->remember($key, false, function () use ($query, $year, $page, $userId, $language) {
            $params = [
                'query' => $query,
                'page' => $page,
                'language' => $language,
                'include_adult' => 'false',
            ];
            if ($year !== null) {
                $params['first_air_date_year'] = $year;
            }

            $response = $this->clientService->newClient()->get(self::BASE_URL . '/search/tv', [
                'headers' => [
                    'Authorization' => 'Bearer ' . $this->getApiKey($userId),
                    'Accept' => 'application/json',
                ],
                'query' => $params,
            ]);

            return json_decode($response->getBody(), true);
        });
    }

    /**
     * @throws \Exception
     */
    public function getSeriesDetails(int $tmdbId, ?string $userId = null, string $language = 'en-US', bool $fresh = false): array {
        $this->assertApiKey($userId);

        return $this->remember('series:' . $tmdbId . ':' . $language, $fresh, function () use ($tmdbId, $userId, $language) {
            $apiKey = $this->getApiKey($userId);
            if (empty($apiKey)) {
                throw new \Exception('TMDB API key not configured. Please set your API key in settings.');
            }

            $client = $this->clientService->newClient();

            $response = $client->get(self::BASE_URL . '/tv/' . $tmdbId, [
                'headers' => [
                    'Authorization' => 'Bearer ' . $apiKey,
                    'Accept' => 'application/json',
                ],
                'query' => [
                    'append_to_response' => 'credits',
                    'language' => $language,
                ],
            ]);

            $data = json_decode($response->getBody(), true);

            // Extract creators and main cast (reuses extractMainCast, mirrors movie path)
            $creators = array_map(function ($creator) {
                return $creator['name'];
            }, $data['created_by'] ?? []);
            $data['creators'] = array_values(array_filter($creators));
            $data['cast'] = $this->extractMainCast($data['credits']['cast'] ?? [], 10);
            $data['director'] = implode(', ', $data['creators']);

            // Clean up credits to reduce response size
            unset($data['credits']);

            return $data;
        });
    }

    /**
     * @throws \Exception
     */
    public function getSeriesGenres(?string $userId = null, string $language = 'en-US'): array {
        $apiKey = $this->getApiKey($userId);
        if (empty($apiKey)) {
            throw new \Exception('TMDB API key not configured. Please set your API key in settings.');
        }

        $client = $this->clientService->newClient();

        $response = $client->get(self::BASE_URL . '/genre/tv/list', [
            'headers' => [
                'Authorization' => 'Bearer ' . $apiKey,
                'Accept' => 'application/json',
            ],
            'query' => [
                'language' => $language,
            ],
        ]);

        return json_decode($response->getBody(), true);
    }

    /**
     * Fetch a single season with its episode list.
     *
     * @throws \Exception
     */
    public function getSeasonDetails(int $tmdbId, int $seasonNumber, ?string $userId = null, string $language = 'en-US', bool $fresh = false): array {
        $this->assertApiKey($userId);

        return $this->remember('season:' . $tmdbId . ':' . $seasonNumber . ':' . $language, $fresh, function () use ($tmdbId, $userId, $language, $seasonNumber) {
            $apiKey = $this->getApiKey($userId);
            if (empty($apiKey)) {
                throw new \Exception('TMDB API key not configured. Please set your API key in settings.');
            }

            $client = $this->clientService->newClient();

            $response = $client->get(self::BASE_URL . '/tv/' . $tmdbId . '/season/' . $seasonNumber, [
                'headers' => [
                    'Authorization' => 'Bearer ' . $apiKey,
                    'Accept' => 'application/json',
                ],
                'query' => [
                    'language' => $language,
                ],
            ]);

            return json_decode($response->getBody(), true);
        });
    }

    public static function getPosterUrl(?string $posterPath, string $size = 'w500'): ?string {
        if ($posterPath === null) {
            return null;
        }
        return self::IMAGE_BASE_URL . '/' . $size . $posterPath;
    }

    public static function getBackdropUrl(?string $backdropPath, string $size = 'w1280'): ?string {
        if ($backdropPath === null) {
            return null;
        }
        return self::IMAGE_BASE_URL . '/' . $size . $backdropPath;
    }

    private function extractDirector(array $crew): string {
        $directors = [];
        foreach ($crew as $member) {
            if ($member['job'] === 'Director') {
                $directors[] = $member['name'];
            }
        }
        return implode(', ', $directors);
    }

    private function extractMainCast(array $cast, int $limit): array {
        return array_slice(array_map(function ($actor) {
            return [
                'name' => $actor['name'],
                'character' => $actor['character'],
                'profilePath' => $actor['profile_path'] ?? null,
            ];
        }, $cast), 0, $limit);
    }
}
