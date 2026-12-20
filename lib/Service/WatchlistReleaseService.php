<?php

declare(strict_types=1);

namespace OCA\MovieDB\Service;

use DateTime;
use OCA\MovieDB\Db\WatchlistItem;
use OCA\MovieDB\Db\WatchlistMapper;
use OCA\MovieDB\Util\DateValue;

/**
 * Brings the release date of a watchlist item up to date with TMDB. Titles
 * are often added before they have a date; TMDB fills it in later or moves it.
 *
 * Only a date TMDB actually states is taken over: if TMDB has none (or takes
 * it back), the stored one stays. A new or moved date also sets
 * release_date_changed_at, which shows the "New date" badge.
 */
class WatchlistReleaseService {
    public function __construct(
        private WatchlistMapper $mapper,
        private TmdbService $tmdbService,
    ) {
    }

    /**
     * @param string|null $keyUserId whose TMDB key to use (falls back to the instance key)
     * @param string|null $region country chosen in the settings: a film then takes the day it comes
     *                            out there, when TMDB has one (shows keep their first air date)
     * @param int|null $regionGen country generation the lookup was started for; the date is only
     *                            written while it is still current (see WatchlistMapper::updateReleaseDate)
     * @return bool whether the release date changed
     * @throws \Exception TMDB errors; the item is left unchanged then
     */
    public function refresh(WatchlistItem $item, ?string $keyUserId, string $language, ?string $region = null, ?int $regionGen = null): bool {
        $tmdbId = $item->getTmdbId();
        if ($tmdbId === null) {
            return false;
        }

        if ($item->getMediaType() === 'series') {
            $details = $this->tmdbService->getSeriesDetails($tmdbId, $keyUserId, $language, true);
            $raw = $details['first_air_date'] ?? null;
        } else {
            $details = $this->tmdbService->getMovieDetails($tmdbId, $keyUserId, $language, true, $region);
            $raw = ($region !== null ? ($details['regional_release_date'] ?? null) : null) ?? $details['release_date'] ?? null;
        }

        $date = DateValue::normalize($raw);
        if ($date === null || $date === $item->getReleaseDate()) {
            return false;
        }

        $now = (new DateTime())->format('Y-m-d H:i:s');
        // One statement: new date, "new date" marker and - a postponed title that was already
        // announced is announced again on the new date - the forgotten announcement stamp.
        if (!$this->mapper->updateReleaseDate((int)$item->getId(), $date, $now, $regionGen)) {
            return false; // the country changed meanwhile: the entry is looked up again for the new one
        }
        $item->setReleaseDate($date);
        $item->setReleaseDateChangedAt($now);
        $item->setReleaseNotifiedAt(null);

        return true;
    }
}
