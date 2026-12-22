<?php

declare(strict_types=1);

namespace OCA\MovieDB\Search;

use OCA\MovieDB\AppInfo\Application;
use OCA\MovieDB\Db\Library;
use OCA\MovieDB\Db\LibraryMapper;
use OCA\MovieDB\Db\MovieMapper;
use OCA\MovieDB\Db\SeriesMapper;
use OCA\MovieDB\Db\WatchlistMapper;
use OCP\IL10N;
use OCP\IURLGenerator;
use OCP\IUser;
use OCP\Search\IProvider;
use OCP\Search\ISearchQuery;
use OCP\Search\SearchResult;
use OCP\Search\SearchResultEntry;

/**
 * The user's titles in Nextcloud's search, from every library the user can
 * access: a movie, a TV show and a watchlist entry in turns.
 *
 * In turns because Nextcloud 33 and 34 ignore the cursor and never show more
 * than 25 results of a provider: listed one kind after the other, 25 matching
 * movies would hide every show and watchlist entry.
 */
class LibrarySearchProvider implements IProvider {
    /** Allowed as an image source on every page by CspListener */
    private const POSTER_BASE_URL = 'https://image.tmdb.org/t/p/w92';

    public function __construct(
        private IL10N $l,
        private IURLGenerator $urlGenerator,
        private LibraryMapper $libraryMapper,
        private MovieMapper $movieMapper,
        private SeriesMapper $seriesMapper,
        private WatchlistMapper $watchlistMapper,
    ) {
    }

    public function getId(): string {
        return Application::APP_ID;
    }

    public function getName(): string {
        return 'MovieDB';
    }

    public function getOrder(string $route, array $routeParameters): int {
        // First while the user is in MovieDB
        return str_starts_with($route, Application::APP_ID . '.') ? -1 : 50;
    }

    public function search(IUser $user, ISearchQuery $query): SearchResult {
        $term = trim($query->getTerm());
        if ($term === '') {
            return SearchResult::complete($this->getName(), []);
        }

        $libraries = [];
        foreach ($this->libraryMapper->findAccessible($user->getUID()) as $library) {
            $libraries[$library->getId()] = $library;
        }

        $offset = max(0, (int)$query->getCursor());
        $limit = max(1, $query->getLimit());
        // One more than the page shows, to know whether another page follows.
        // Each kind has to deliver up to the end of the page, as one of them may
        // fill it alone.
        $entries = $this->entries($libraries, $term, $offset + $limit + 1);
        $page = array_slice($entries, $offset, $limit);

        return count($entries) > $offset + $limit
            ? SearchResult::paginated($this->getName(), $page, $offset + $limit)
            : SearchResult::complete($this->getName(), $page);
    }

    /**
     * @param array<int, Library> $libraries by id
     * @return list<SearchResultEntry>
     */
    private function entries(array $libraries, string $term, int $max): array {
        $ids = array_keys($libraries);
        $base = $this->urlGenerator->linkToRouteAbsolute('moviedb.page.index');
        $icon = $this->urlGenerator->imagePath(Application::APP_ID, 'app-dark.svg');

        $entry = function (array $row, array $subline, string $kind, string $path) use ($libraries, $base, $icon): SearchResultEntry {
            $libraryId = (int)$row['library_id'];
            // The library only needs a name when there is more than one
            if (count($libraries) > 1) {
                $subline[] = $libraries[$libraryId]->getName();
            }
            // Only TMDB paths: the browser would block any other address.
            // Without a poster the app icon stands in.
            $poster = (string)($row['poster_path'] ?? '');
            return new SearchResultEntry(
                str_starts_with($poster, '/') ? self::POSTER_BASE_URL . $poster : '',
                (string)$row['title'],
                implode(' · ', array_filter($subline)),
                // The query makes the browser load the page: a change of the
                // #part alone would leave Nextcloud's search open on top of
                // MovieDB. The app removes it once loaded (searchLink.js).
                $base . '?found=' . $kind . '-' . (int)$row['id'] . '#' . $path,
                $icon,
            );
        };

        $movies = $shows = $wishes = [];
        foreach ($this->movieMapper->searchByTitle($ids, $term, $max) as $row) {
            $movies[] = $entry(
                $row,
                [$this->l->t('Movie'), (string)$row['release_year']],
                'movie',
                '/movies/' . (int)$row['id'] . '?library=' . (int)$row['library_id'],
            );
        }
        foreach ($this->seriesMapper->searchByTitle($ids, $term, $max) as $row) {
            $shows[] = $entry(
                $row,
                [$this->l->t('TV show'), (string)$row['first_air_year']],
                'tv',
                '/tv/' . (int)$row['id'] . '?library=' . (int)$row['library_id'],
            );
        }
        foreach ($this->watchlistMapper->searchByTitle($ids, $term, $max) as $row) {
            $wishes[] = $entry(
                $row,
                [
                    $this->l->t('Watchlist'),
                    $row['media_type'] === 'series' ? $this->l->t('TV show') : $this->l->t('Movie'),
                    substr((string)$row['release_date'], 0, 4),
                ],
                'watchlist',
                '/watchlist?library=' . (int)$row['library_id'] . '&item=' . (int)$row['id'],
            );
        }

        return $this->inTurns($movies, $shows, $wishes);
    }

    /**
     * The first of each list, then the second of each, and so on.
     *
     * @param list<SearchResultEntry> ...$lists
     * @return list<SearchResultEntry>
     */
    private function inTurns(array ...$lists): array {
        $entries = [];
        for ($i = 0, $longest = max(array_map('count', $lists)); $i < $longest; $i++) {
            foreach ($lists as $list) {
                if (isset($list[$i])) {
                    $entries[] = $list[$i];
                }
            }
        }
        return $entries;
    }
}
