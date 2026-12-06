// The open axe findings from KNOWN_BUGS.md, each limited to the elements it is about.
// Remove an entry together with its bug: the counts make the test fail once it is fixed.
import type { KnownViolation } from './fixtures'

/** #2 MovieForm.vue: Title, Original Title and Date Watched labels are not tied to their fields. */
export const MOVIE_FORM_LABELS: KnownViolation = { bug: 2, rule: 'label', selector: '.movie-form .form-group input', count: 3 }

/** #3 Watchlist: the placeholder of an entry without a poster fails contrast. */
export const noPosterContrast = (count: number): KnownViolation => ({ bug: 3, rule: 'color-contrast', selector: '.no-poster', count })

/** #4 Watchlist.vue, "Mark as watched" dialog: the date field has no label. */
export const MARK_WATCHED_DATE_LABEL: KnownViolation = { bug: 4, rule: 'label', selector: '[role="dialog"] .form-group input[type="date"]', count: 1 }
