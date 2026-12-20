<?php

declare(strict_types=1);

namespace OCA\MovieDB\Util;

/**
 * The country whose streaming offers and cinema release dates are used.
 * The user can pick it in the settings (#183); without a choice it follows the
 * user's TMDB language ("de-DE" -> DE), then the Nextcloud locale ("de_DE" -> DE),
 * and falls back to US.
 */
final class WatchRegion {
    public const FALLBACK = 'US';

    /**
     * A country code as TMDB writes it (ISO 3166-1 alpha-2, upper case), or null
     * for anything else, "" ("automatic") included.
     */
    public static function normalize(mixed $value): ?string {
        return is_string($value) && preg_match('/^[A-Z]{2}$/', $value) === 1 ? $value : null;
    }

    /**
     * @param string|null $preferred the country chosen in the settings; wins when valid
     */
    public static function resolve(string $language, ?string $locale, ?string $preferred = null): string {
        $chosen = self::normalize($preferred);
        if ($chosen !== null) {
            return $chosen;
        }

        foreach ([$language, $locale] as $candidate) {
            if ($candidate !== null && preg_match('/^[a-z]{2,3}[-_]([A-Za-z]{2})$/', $candidate, $m) === 1) {
                return strtoupper($m[1]);
            }
        }

        return self::FALLBACK;
    }
}
