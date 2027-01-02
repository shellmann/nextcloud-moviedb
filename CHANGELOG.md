# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.17.1] - 2027-01-02

### Added
- **Edit any viewing**: every entry in a movie's watch history has an edit button for its date, rating and review.
  Until now only the latest one could be changed, on the edit page.
- **A "Clear" button on every date field that may stay empty**, next to "Today": add and edit movies and shows, mark a
  watchlist entry as watched and log another viewing. Some phones have no way to empty a date in their own date
  picker. (Discussion 151, thanks @drp4positive)

### Fixed
- **Two covers side by side on phones**: the search results for adding a movie or TV show, or adding to the watchlist,
  showed one cover per row on many phones. (Discussion 151, thanks @drp4positive)
- Viewings without a date come last in the watch history on every database; on PostgreSQL they came first and
  decided the rating shown on the movie's tile.
- The edit page only ever changes the viewing it showed. When that one was removed meanwhile, or the first one logged,
  nothing is saved: a note explains it, and saving again keeps your entries as a new viewing.
- The edit pages only save the fields you changed, and no longer add English to a viewing without a language.
- Another library member's platform shows on the edit pages and stays on a movie or TV show unless you clear it.
- Unticking *Mark as Favorite* on the edit page of a movie or TV show was not saved.
- *Log watch* keeps your entries when saving fails, and a double click no longer logs a viewing twice.
- A failed save no longer changes the favourite, and the edit page can be saved again without losing your entries.
- Accessibility: the year below a search result has enough contrast, and the rating stars in the *Log watch* dialog
  are large enough to tap.

### Changed
- API: `PUT /api/series/{id}` no longer fills in today when it saves the first details of a show without `watchedAt`.
- Updates of build and test tools (webpack, typescript-eslint, minimatch, glob, ws). They resolve the open security
  alerts for these packages, whose affected code the app itself never runs.

## [1.17.0] - 2026-12-28

### Added
- **Actions for the title the wheel picks** (#202): play its trailer, open it on TMDB or jump to its entry in the
  watchlist.

### Changed
- Dependency updates, among them @nextcloud/l10n 4, Vue 3.5.48 and Vue Router 5.7.7.

### Security
- axios 1.23.0 fixes two vulnerabilities in the bundled HTTP library (GHSA-6746-99mh-37fc, GHSA-26pv-57r2-4g6r).

## [1.16.0] - 2026-12-22

### Added
- **Your titles in Nextcloud's search**: the search at the top of every Nextcloud page finds movies, TV shows and
  watchlist entries of all libraries you can access, also by their original title (movies and TV shows), and opens
  them in MovieDB. Titles with a TMDB poster show it; your browser then loads it from TMDB, as inside the app.
- **What you watched on a day, for other apps**: `GET /apps/moviedb/api/watched/{date}` returns the movies you
  logged on that day and the episodes marked as watched on it in the TV shows you added, from all libraries you can
  access. A shared library does not record who ticked an episode off.

### Fixed
- **Searching for umlauts and accents on SQLite**: the search in the movie, TV show and watchlist lists ignores the
  case of these letters too, so "mäd" finds "MÄDCHEN".

## [1.15.0] - 2026-12-20

### Added
- **A "Today" button on every date field** (#195): add and edit movies and shows, mark a watchlist
  entry as watched and log another viewing all have a button that sets the date to today.
- **Watched dates for episodes** (#194): an episode you tick off gets today's date. *Mark season watched* and
  *Mark series watched* ask for the date (today by default) and give it to the episodes that were not watched yet.
  The pencil next to a watched episode changes its date, so you can build up an older viewing history. "Recently
  Watched" on the dashboard follows these dates. They are part of the export and import. Episodes watched before
  this version have no date until you set one.
- **Choose your country** (#183): *Settings → Country* sets whose streaming offers ("Where to watch") are shown and,
  for the films you add to the watchlist, which release date they get: the cinema release in that country, else its
  digital, disc or TV release (checked once a day; shows keep their first air date). In a shared library each film
  follows the country of the member who added it, the owner's once that member has left or only views. Until now the country was taken from the TMDB language, so every English-language user got the United
  States. "Automatic" keeps that behaviour.

### Dependencies
- Updated Nextcloud Vue, Vue Router, Vite, ESLint, typescript-eslint, Playwright and jsdom.

### Upgrade notes
- Two database migrations: watched dates for episodes and the country check of watchlist films.

## [1.14.0] - 2026-12-12

### Added
- **Import a list of titles** (#123, thanks @NYR10146 and @drp4positive): under *Settings → Import / Export* (and from the add pages) choose a CSV file
  (columns `title`, `year`, `type`, `watched`) or a text file with one title per line. Every title is looked up on
  TMDB, sure matches are ticked, doubtful ones are marked and can be switched to another result, and titles TMDB
  does not know are listed so you can copy them. Add the ticked titles to your watched list (with the date from
  the file, or none) or to the watchlist. The file is read in the browser; up to 500 titles.

### Changed
- TMDB searches and the genre list are kept for an hour, like the details, so a long list calls TMDB less often.

## [1.13.0] - 2026-12-12

### Added
- **Add several titles at once** (#138, thanks @drp4positive): on *Add Movie*, *Add TV Show*
  and *Add to Watchlist*, click the covers of several search results and add them with
  *Add selected*. A selected cover is greyed with a big tick; clicking a title still opens the
  single form. The selection stays when you search again or come back from a title's details,
  and movies can be added without a watch date. Titles that are already in the library are
  listed and skipped, the others are added, at most three at a time.

### Changed
- Movie and TV show details and seasons from TMDB are kept for an hour, so picking a title
  twice or adding several at once calls TMDB less often. *Update from TMDB* and the background
  jobs still fetch fresh data.

### Dependencies
- Updated ESLint, Vitest, webpack, Vue, typescript-eslint and the Vite plugin; PHP tests run on
  PHPUnit 12.5 or 13.5.

## [1.12.3] - 2026-12-06

### Fixed
- **Edit pages in other libraries**: opening or reloading the edit page of a movie or TV show
  directly (bookmark, reload) in a library other than *Personal* showed an empty form and
  "Failed to load movie details." The page now waits for the libraries before it loads.
- **Screen readers**: the *Title*, *Original Title* and *Date Watched* fields of the movie form,
  the *Edit TV Show* and *Add TV Show* forms and the *Mark as Watched* dialog are now named by
  their labels.
- **"No poster" placeholder**: the text is readable in light and dark mode (it failed the
  colour contrast check).

### Tests
- The new Playwright browser tests (Nextcloud 33, 34 and 35) found these bugs; they now run
  without known exceptions.

## [1.12.2] - 2026-12-05

### Added
- **Where to watch on the watchlist**: every watchlist entry has a *Where to watch* button that
  shows the streaming services for your country, as on the movie and TV show pages. The offers
  are loaded only when you open them.

### Fixed
- **Heart on the Dashboard**: the heart on the *Recently Watched* and *Top Rated* tiles now
  switches the favourite on and off, as in the lists. A click shows on every tile of the title
  and in the lists. Only with edit rights in the library. (#136)
- Movie and TV show tiles: no grey square behind the heart and no box behind the title when
  you point at them. (#136, thanks @drp4positive)

### Security
- Dependency updates: all open Dependabot updates (vue-router, jsdom, eslint, typescript-eslint,
  test tooling) and `npm audit fix` (dompurify 3.5.1, which ships in the app, and minimatch).

## [1.12.1] - 2026-11-27

### Added
- **Leave the watch date empty**: a new setting, *Settings → Adding titles → Fill in today's
  date as the watch date*. When it is off, the date field starts empty when you add a movie
  or TV show, mark a watchlist movie as watched or log a viewing, so titles you watched long
  ago don't get today's date. A movie saved with an empty date still counts as watched, with
  a viewing without date. On by default. (#137)
- **Favourite from the overview**: the heart on a movie or TV show tile in the lists now
  switches the favourite on and off without opening the title. An empty heart shows when you
  point at a tile (always on touch screens). Only with edit rights in the library. (#136)

### Changed
- Movie and TV show tiles: the title is now the button that opens the title, and the heart is
  a separate button next to it, so keyboard and screen reader users reach both. A click
  anywhere else on the tile still opens it. (#136)

### Fixed
- Clearing the watch date of a TV show now removes it; before, the old date stayed (and a
  show saved without a date got today's). (#137)
- **A TV show could be added twice**: moving a show from the watchlist to your TV shows
  imported it again when it was already there. It now opens the show you already have and
  says so; clicking twice (or adding the same show in two tabs at once) also gives one show.
  Adding a show you already track to the watchlist shows a hint. Shows that were added twice
  before stay until you delete the extra copy. (#147)
- A TMDB answer "not found" for the trailer and streaming offers of an obscure or removed title is
  no longer logged as an error in the Nextcloud log; the page behaves as before.

### Upgrade note
- Adds a small table, `moviedb_import_locks` (short-lived locks that keep a TV show from being imported
  twice at once). The migration runs with the normal app update (`occ upgrade`); nothing else to do.

## [1.12.0] - 2026-11-14

### Added
- **Play trailer**: movie and TV show pages link to the trailer on YouTube (or Vimeo),
  in your TMDB language if there is one, else in English. The link is hidden when TMDB
  has no trailer. (#107)
- **Where to watch**: movie and TV show pages list the streaming services that offer the
  title in your country, with their logos, and link to the title's page on TMDB. The
  country comes from your TMDB language in Settings (for example `de-DE` is Germany, `en-US`
  the United States); the page names it. The data comes from JustWatch via TMDB. TMDB gives no direct links
  into the services. Trailer and offers are fetched when you open a page and kept on
  the server for 12 hours, so they need a TMDB key but no refresh and no migration. (#107)
- **Network logos** on the TV show page instead of the network names. (#107)

### Changed
- The TV show page says **"Last synced with TMDB"** at the bottom of the page instead of
  "Episodes last updated from TMDB" under the details, because the sync also updates type,
  network, score and cast. (#107)
- **New app icon**: three colourful rings with a play button, in the style of the
  Nextcloud logo (used with the kind permission of Nextcloud GmbH). The navigation
  icon is a monochrome version of the same shape; the README shows the colour logo.
- **Requires PHP 8.3 or later.** Nextcloud 33 and 34 already mark PHP 8.2 as deprecated,
  and Nextcloud 35 no longer supports it. The App Store now offers MovieDB only to
  servers with PHP 8.3 or later.

## [1.11.1] - 2026-11-08

### Fixed
- **"Recently Watched" on the dashboard now follows the episodes you watch.** Ticking off
  an episode never moved its show, and shows added without a watch date were missing
  altogether. A show now counts as watched on the day of its latest watched episode. (#122)

## [1.11.0] - 2026-11-06

### Added
- **More from TMDB on the TV show page**: the type of show (scripted, miniseries, …),
  its network, the TMDB user score with the number of votes, and the cast. Existing
  shows are filled in by the daily TMDB refresh or with "Update from TMDB"; the new
  values are part of export and import. The status and type are translated. (#107)
- **A read-only calendar "MovieDB – Upcoming"** with the episodes of your shows and the
  release dates of your watchlist titles, across all libraries you can access. It shows
  up in the Calendar app and on every device that syncs your calendars (CalDAV), and can
  be switched off in Settings. Needs no extra app: it works through Nextcloud's calendar
  provider interface on Nextcloud 33, 34 and 35. (#108)
- **Notifications for releases**: when an episode airs or a watchlist title comes out,
  every member of the library (the owner included) gets a Nextcloud notification (the
  bell, and a browser notification when you allow them). Several episodes
  of one show on one day arrive as one notification. A show you added after an episode
  aired does not notify about it. On by default; each user can opt out in Settings. A
  notification that could not be delivered is retried every hour for two days, and one
  is sent again when TMDB moves the date of an episode or title. Notifications go away
  when the show or watchlist entry is deleted, or (within an hour) when you leave the
  library. (#114)
- Links in notifications and calendar events open the show or the watchlist entry
  (scrolled to and highlighted) in the right library, and announce a library switch.
- Settings → "Notifications and calendar" with a switch for each.
- The upgrade check in CI now also runs on Nextcloud 33, and on every database it
  runs the notification job, reads the new calendar and calls the upcoming-events API.

### Changed
- A TV show or movie page opened from another one (for example from a notification
  while a show page is open) now loads the new title instead of keeping the old one.
- When you switch libraries or pages quickly, lists and detail pages show the answer to
  the last request, not a slower earlier one. Settings switches toggled in quick
  succession are saved in order.
- The daily watchlist release date check goes through all titles in turns instead of
  asking TMDB about the same first 500 every day, and keeps correcting a date for a
  week after the release.

### Fixed
- Accessibility: icon buttons (show/hide API key, delete platform) and the select boxes
  now have names for screen readers; the Settings switches keep keyboard focus while
  saving; hint texts and links in Settings meet the contrast requirement; Settings and
  the TV show page fit a 320 px wide screen without horizontal scrolling.

## [1.10.2] - 2026-11-05

### Fixed
- The "Watches by Year" chart on the dashboard failed on PostgreSQL ("function
  substr(date, integer, integer) does not exist" in the Nextcloud log) since 1.5.2.
  The year is now read with `EXTRACT(YEAR FROM …)`; SQLite keeps `SUBSTR`. (#104)
- With a dark theme and a dark theme colour, the dashboard numbers and other
  highlighted text were nearly invisible. MovieDB now uses Nextcloud's
  contrast-adjusted primary colour (`--color-primary-element`) everywhere,
  including the rating badges on movie and TV show cards. (#105)

## [1.10.1] - 2026-10-31

### Added
- The quiz history shows the first and last date under the chart ("12 Oct – 24 Oct",
  or one date when all rounds are on the same day) instead of dates per day that
  were left out when they did not fit. (#102)
- A line in the "What's new" dialog of this release and in Settings → About that
  invites you to rate MovieDB in the Nextcloud App Store.

### Fixed
- Movies without an original title or a watch date lost those fields in the edit
  form and logged a console error (NcTextField cannot show `null`). The fields are
  back and empty values are saved as before. (#101)
- The add forms for movies and TV shows no longer run past the card in narrow
  windows (the select fields had a fixed minimum width). (#101)
- The "Owner" and "Active" badges on the Libraries page are readable in dark mode. (#101)

### Security
- Dependencies: @nextcloud/vue 9.14, webpack, eslint, vitest, jsdom and the
  typescript-eslint packages updated; `npm audit` findings with a fix are cleared
  (body-parser and follow-redirects, both high; `minimatch` and `glob` pinned to
  patched versions). Six low findings remain (elliptic and the crypto polyfills
  behind @nextcloud/webpack-vue-config); they have no patched release and are not
  part of the built bundle. Almost all of this is build and test tooling, not
  code that runs for users. (#101)

## [1.10.0] - 2026-10-29

### Added
- Release dates on the watchlist stay up to date. Once a day MovieDB asks TMDB
  for every watchlist title that has no release date yet or one that is still
  ahead, and fills in or moves the date. A "New date" badge on the poster shows
  for 30 days after a change; the cross on it, or editing the item, dismisses it
  (for everyone who shares the library).
- A CI job that installs an old release (v1.5.2 and the latest tag) on
  Nextcloud 35, upgrades it to the branch code and fails on any `moviedb`
  finding of `occ db:schema:check`, or when seeded rows are lost.

### Fixed
- Titles without a release date (not released yet, e.g. "Heat 2") can be added
  to the watchlist and as watched movies again on MySQL/MariaDB and PostgreSQL;
  they failed with "Incorrect date value: ''". Clearing the "date watched"
  field of a movie failed the same way and is fixed too. (#90)
- Release dates saved as an empty string (possible on SQLite installs only) are
  set to NULL by a migration, so they are checked like any other undated title.
- Nextcloud 35's database check (`occ db:schema:check`, also shown after
  `occ upgrade`) no longer reports `moviedb_episodes.watched`,
  `moviedb_libraries.is_personal` and `moviedb_library_members.permission_edit`
  as "differs in: nullable" on installs from before 1.5.3. A new migration
  makes these columns nullable, as on fresh installs. Data is not changed.

## [1.9.2] - 2026-10-20

### Added
- TV shows stay up to date: a background job compares the episodes of every
  show with TMDB once a day and adds new seasons and episodes and updates air
  dates and names. Watched episodes are never touched, and episodes TMDB no
  longer lists are kept. Ongoing shows are checked daily; ended or canceled
  shows monthly, in Nextcloud's maintenance window if the admin set one. It uses the TMDB key of the library owner (or the
  instance-wide key) and slows down when TMDB asks it to. Until now episodes
  were only loaded once, when a show was added, so a new season never showed up.
- "Update from TMDB" button on the TV show page (for editors, rate-limited to
  10 updates a minute; an editor without a TMDB key of their own uses the
  library owner's key, like the background job). It says what changed ("A new season was added.") and
  when the episodes were last updated.
- "Coming up" on the dashboard: TV shows you are up to date on whose next
  episode airs in the next 30 days, soonest first, with a relative date ("Tomorrow"),
  "New season" or "Premiere", and a range for a whole season released at once.
  It can be switched off in the settings, like "Continue watching".
- Show details are updated in the database (new column `tmdb_refreshed_at`).

### Changed
- The "What's new" dialog also covers patch releases that fix something you
  notice, starting with the language flag from 1.9.1.
- The "Continue watching" and "Coming up" rows are lists for screen readers
  ("list, 3 items"), and the show titles in the cards are level 4 headings
  under the section heading.

### Fixed
- A finished show comes back into "Continue watching" when a new season airs
  (this needed the episodes of the new season, which were never loaded).
- Season headers on the TV show page are real buttons: reachable by keyboard
  and they announce whether the season is expanded. The checkbox of an episode
  is named after it ("S01E02 Pilot watched") instead of just "Watched".

## [1.9.1] - 2026-10-18

### Fixed
- The language you watched in is shown again: as a flag on movie cards
  (lost in 1.2.0, when rewatches moved the language to each watch) and,
  new, on TV show cards; with flag and name for each entry in a movie's
  watch history and next to the language of a TV show. Screen readers get
  the language name instead of the flag.

## [1.9.0] - 2026-10-16

### Added
- "Continue watching" on the dashboard: the TV shows you are in the middle
  of, with their progress and the next episode, which you can mark as
  watched right there. Shows you have not started yet follow after the
  others. A finished show comes back on its own when a new season airs.
  The row can be switched off in the settings (#74).
- "Stop watching" for TV shows you gave up on: they leave "Continue
  watching" but keep their episodes, ratings and history, and you can
  resume them at any time. In a shared library this applies to all
  members, like the watched episodes (#74).
- TV show cards show the episode progress, and the TV show list can be
  filtered by in progress, finished and stopped. The filter is remembered
  (#74).
- "What's new in MovieDB": after an update, users see the highlights of
  the new version once, when they first open the app. New users are not
  shown it.

### Changed
- A TV show without aired episodes says so on its page, instead of showing
  "0 / 0" and buttons that have nothing to mark.

### Fixed
- Marking a whole season or show as watched now counts as recent activity,
  like marking a single episode.

## [1.8.0] - 2026-10-11

### Added
- Quiz: test your memory with questions about your own library, for example
  when you first watched a title, when it was released or first aired, who
  directed it or which actor is in it, and which of two titles you watched
  first. You choose how many questions to answer, up to the number of
  titles in the library. Your finished rounds are saved, with a chart of
  your scores, accuracy per question type and a personal best. The history
  can be reset at any time.
- The watchlist's random picker now chooses from the whole watchlist, not
  just the page on screen. Filter by movie or TV show, genre and high
  priority, and spin again for another suggestion.

### Changed
- New App Store screenshots of the quiz, its results and history, and the watchlist prize wheel.

### Fixed
- When a Nextcloud user is deleted, their MovieDB data is now removed as
  well. A shared library of the deleted user passes to one of its members
  (editors first); a library without members is deleted.

## [1.7.0] - 2026-10-09

### Added
- Administrators can set one TMDB API key for all users under
  Administration settings → MovieDB. A personal key still takes
  precedence (#24).
- MovieDB checks a new TMDB API key with TMDB before saving it, and
  explains when TMDB rejects it, for example when the short API key was
  entered instead of the API Read Access Token.
- When no TMDB API key is set, the message now mentions that an
  administrator can set one up for everyone; administrators get a link
  to the setting. In the settings, administrators see their own wording
  and a link to manage the key for all users.

### Changed
- New App Store screenshots with real TMDB covers, now including
  sharing a library, import / export and the key for all users.
- Requires Nextcloud 33 or later and PHP 8.2 or later. Nextcloud 32
  reached end of life in September 2026; servers still on it keep
  MovieDB 1.6.1.

### Fixed
- Saving settings no longer stores the TMDB API key when another
  setting in the same request is invalid.
- The "TMDB API Key Required" message no longer flashes briefly while
  the app loads.
- An API key with a trailing line break is no longer accepted.
- The API key status label in the settings is readable in dark theme.
- Movie cards and sorting by rating use the rating of the latest watch,
  like the movie's page. Before, a rewatched movie showed its best
  rating on the card.
- The "Mark as Favorite" checkbox in the add and edit forms is now
  Nextcloud's own checkbox; hovering it no longer shows a tall outline
  around the box.

## [1.6.1] - 2026-10-07

### Changed
- The App Store description now lists the library import / export
  feature from 1.6.0.

### Fixed
- On wide screens, the backdrop of a movie or TV show page no longer
  covers the navigation (#69).
- In the add and edit forms, selects now line up with the date field
  next to them, and the "Mark as Favorite" checkbox lines up with its
  label (#70).

## [1.6.0] - 2026-10-06

### Added
- Export and import of a library as a single JSON file (Settings →
  Import / Export), for backups and for moving a collection to another
  Nextcloud instance (#62). It covers movies, TV shows with episode
  progress, rewatches, ratings, reviews, the watchlist and custom
  platforms, but not the TMDB API key. Import needs edit permission,
  skips titles that are already in the library, runs in one transaction
  and needs no TMDB requests. The uploaded file is validated field by
  field, and a confirmation dialog shows what will be imported, including
  the library and time the file was exported from. Export files are named
  `moviedb-<library>-<YYYY-MM-DD_HH-mm>.json`.
- Settings "About" section now shows the app version and links to the source
  code, issue tracker, App Store page and license. `info.xml` gained a
  `<website>` entry.

### Fixed
- Saving settings showed the "Settings saved" message twice, and removing
  the API key showed both "Settings saved" and "API key removed". A failed
  save could also show an error followed by a success message. Each action
  now shows exactly one message matching the outcome.
- Importing a file made of a huge number of tiny entries could exhaust the
  server's memory while the file was being read, even though it was below
  the 25 MB size limit. Such files are now rejected up front.
- Control characters (such as a NUL byte) in an imported file are removed
  from text fields. PostgreSQL silently cut the text at a NUL byte, so a
  title could end up shortened.

### Maintenance
- Tests for the export (including an export → import round trip) and for the
  remaining import limits. The import and export were also tested on
  PostgreSQL.

## [1.6.0-beta.1] - 2026-09-29

Pre-release of 1.6.0 for testing the new export/import; its changes are listed
under 1.6.0. It was only offered to servers that allow pre-releases.

## [1.5.5] - 2026-09-28

### Added
- An "About" section in Settings with the TMDB logo and the attribution
  notice required by TMDB's API terms, translated into all five locales.
  The same notice is now in the App Store description and the README.

### Maintenance
- Upgraded `vitest` and `@vitest/coverage-v8` 4 → 5 together, plus patch
  and minor bumps of `webpack`, `eslint`, `jsdom` and `@typescript-eslint/*`.
  No functional changes.

## [1.5.4] - 2026-09-21

### Fixed
- Several UI strings (search placeholders, "Enter movie/TV show title...",
  "Importing episodes...", "Write your thoughts...") had their trailing
  `...` normalized to a proper ellipsis character (`…`) in an earlier
  change, but the translation files still keyed on the old three-dot
  strings. Non-English users were seeing raw English fallbacks for these.
  All five locales (`de`, `es`, `fr`, `it`, `nl`) are now back in sync.
- Added the missing translation for "Failed to leave library. Please try
  again." across all locales.
- Fixed a typo in the Spanish translation of that message
  ("abandonador" → "abandonar").

Thanks to @ba3r for reporting and fixing the translation drift (#47).

## [1.5.3] - 2026-09-20

### Fixed
- Fresh installs on Nextcloud 32 no longer fail during `occ app:enable`.
  Three boolean columns (`episodes.watched`, `libraries.is_personal`,
  `library_members.permission_edit`) were declared `NOT NULL` in a way NC
  32's migration validator rejects, and the `moviedb_library_members` table
  name hit NC's identifier-length limit for an auto-generated primary key
  name. Existing installs (including upgrades) are unaffected.

## [1.5.2] - 2026-09-20

### Fixed
- "Watches by Year" on the Dashboard now groups by the year you actually
  watched a movie/show, not its release/air year. Matches the "year in
  review" convention used by Trakt/Letterboxd.
- The "Watches by Year" chart no longer stretches to fill most of the screen
  when there are only a few bars (e.g. a small watch history).

## [1.5.1] - 2026-09-20

### Fixed
- The v1.5.0 release tarball contained stray macOS AppleDouble (`._*`) files
  and extended-attribute metadata (from `com.apple.provenance`, newly applied
  to files by macOS 26/27), which broke the Nextcloud App Store installer's
  "exactly one top-level folder" check on some upgrades
  (`Extracted app moviedb has more than 1 folder`). This release is
  content-identical to 1.5.0, repackaged with `COPYFILE_DISABLE=1` and
  explicit xattr/AppleDouble stripping.

## [1.5.0] - 2026-09-20

### Added
- Dashboard now includes "Watches by Year" and "Watches by Platform" charts,
  including TV show watches (previously excluded from these stats). Both
  charts share a new "Show" filter to view All / Movies / TV Shows only.
- Watchlist pagination (`page`/`limit` params, matching Movie/Series), fixing
  the previously unbounded `/api/watchlist` response.

### Changed
- Visual polish pass: consistent card hover/shadow treatment across
  MovieCard/SeriesCard/Dashboard stat cards (shared radius/shadow/transition
  values), a subtle poster gradient scrim for badge legibility, per-stat
  accent colors on the Dashboard, and richer chart styling — gradient-filled
  bars with a grow-in animation on Watches by Year, gradient fills and a
  smoother track on Watches by Platform.

### Fixed
- Recently Watched and Top Rated cards on the Dashboard no longer collapse
  into unreadable narrow strips on mobile viewports.
- The Dashboard chart filter control no longer overflows the screen on narrow
  viewports.
- `/api/watchlist`, `/api/movies`, and `/api/series` no longer throw a
  division-by-zero error on `limit=0`, or accept a negative `page`/`limit`
  that produced a negative offset — all three now clamp to sane minimums.
  `totalPages` is now consistently returned as an integer.
- The watchlist's media-type filter no longer silently returns zero results
  on an unrecognized `mediaType` value — invalid values are now treated as
  "no filter", matching the stats endpoints' existing behavior.
- Changing sort order on the watchlist while on a later page no longer leaves
  the user on a now out-of-range page; sorting resets to page 1.
- The Dashboard's media-type "Show" filter is now visibly grouped with both
  charts it affects (under one "Watch Statistics" section) instead of
  appearing to apply only to "Watches by Year".
- Switching the active shared library no longer leaves stale watchlist
  pagination/filter state behind — a page number or type filter left over
  from a previous library (which may have far more or fewer items) could
  point past the end of the new library's results and show a false empty
  state. Movies/TV filters are reset the same way.
- The sidebar's watchlist counter badge now always reflects the library's
  true total, not a search/media-type-filtered count — previously applying a
  filter on the Watchlist page made the badge appear to shrink until the
  filter was cleared.
- Opening the Watchlist page no longer fires two competing API requests (one
  before the active library was known, one after) — the first could return
  data for the wrong library depending on response timing.
- Rapidly switching the Dashboard's "Show" chart filter no longer risks
  displaying stale data if an earlier request resolves after a later one.

### Changed
- Extracted the duplicated `mediaType` query-param validation from
  `StatsController`/`WatchlistController` into a shared helper on
  `AuthenticatedController`.
- Added a `resetFilters()` action to the watchlist store (mirroring
  Movies/Series) so sort/type-filter/pagination resets follow one consistent
  pattern across `Watchlist.vue` and the shared-library switcher.

## [1.4.2] - 2026-09-19

### Maintenance
- Upgraded `eslint` 8 → 10, `@nextcloud/eslint-config` 8 → 9 (flat config migration),
  `eslint-webpack-plugin` 4 → 6, and `@typescript-eslint/*` to latest. No functional
  changes; a handful of newly-flagged issues fixed along the way (deprecated
  `router-link` `exact` prop removed, unused `catch` bindings dropped, `NcButton`
  `type` prop renamed to `variant`).
- Upgraded `pinia` 2 → 4 and `vue-router` 4 → 5. No code changes required.
- Fixed `qs` and `fast-xml-parser` `npm audit` advisories (transitive dev
  dependencies, resolved by the eslint-config bump).

## [1.4.1] - 2026-09-13

### Fixed
- Translation placeholders now render correctly in paginated movie lists.

### Tests
- Added regression coverage for translated placeholders and plural arguments.

## [1.4.0] - 2026-08-31

### Added
- **Shared Libraries**: create named libraries and share your movie/TV collection
  with other Nextcloud users — assign viewer or editor roles, manage members,
  and switch between libraries from a single account. Everything about a title
  (catalog, watchlist, episode progress, ratings, platform, review) is shared
  across all library members; `user_id` on catalog rows becomes legacy attribution
  only — library membership is the sole access gate
- New DB tables `moviedb_libraries` and `moviedb_library_members`; all catalog
  tables gain a `library_id NOT NULL` column (Migrations V5 → V7)
- V5 backfills every user's existing data into an auto-created personal library;
  V6 enforces the NOT NULL constraint; V7 heals any duplicate-membership edge cases
  left by a check-then-insert race in V5
- **Self-leave**: members added to a shared library can leave it without needing
  the owner to remove them (Leave button + confirmation dialog in the Libraries view)
- `GET /api/libraries/sharees?search=...` — user-search endpoint backed by
  `OCP\Collaboration\Collaborators\ISearch`, respecting Nextcloud's
  `shareapi_restrict_user_enumeration` and group-restriction admin settings
- Viewer notice banners on Add Movie, Add TV Show, and Add to Watchlist pages
  when the active library is view-only

### Changed
- All catalog endpoints (`/api/movies`, `/api/series`, `/api/watchlist`, watches,
  stats) now accept an optional `libraryId` query/body param and scope reads/writes
  to that library; omitting it falls back to the user's personal library
- `LibraryService.resolveLibraryId` (writes) throws on a denied explicit ID
  instead of silently falling back to personal, preventing cross-library write
  confusion
- Member management restricted to owner only (editors can no longer add/remove
  members); viewers see the members list read-only
- Library delete cascade wrapped in a DB transaction (episodes → watches →
  watchlist → series → movies → members → library)
- Rename preserves the caller's owner role in the response (annotate() helper
  centralises role annotation for all library-returning endpoints)
- `GET /api/libraries/sharees` requires at least 1 character to prevent
  zero-query full user enumeration
- Dashboard "Recently Watched" now interleaves movies and TV shows sorted by
  watch date instead of showing movies-only followed by TV-only

### Fixed
- Library rename bug: editing the name field immediately after saving no longer
  reverts to the pre-save name due to a stale local binding

### Tests
- 121 PHP tests, 136 JS tests, 0 lint errors
- New: `LibraryServiceTest` (21 PHP tests covering create, rename, member CRUD,
  self-leave, canAccess/canEdit, annotate)
- New: `libraries.spec.js` (28 JS tests covering store state, getters, fetch,
  create/rename/remove, leaveLibrary, member actions)
- All pre-existing tests updated for v1.4 API signatures (`libraryId` param added
  to MovieService, WatchlistService, SeriesService, MovieWatchService, StatsService)

## [1.3.1] - 2026-08-29

### Fixed
- `PlatformService::findAllForUser` now checks `hasDefaults()` before calling
  `createDefaults()`, avoiding an unnecessary DB write on every PHP process start
- `SeriesServiceTest`: test mocks corrected from non-existent `findByTmdbId` to
  `findByTmdbIdAndSeries`; static `$defaultsSeeded` flag reset between test cases
  so platform-seeding tests run in isolation

### Changed
- App Store description updated to reflect TV show tracking and rewatch support
  added in 1.2.0 and 1.3.0

## [1.3.0] - 2026-08-28

### Added
- **Episode-level TV show support** (#15): track series, seasons, and
  individual episodes. Series get their own `/tv` section, list view,
  and detail page separate from movies
- New `moviedb_series` and `moviedb_episodes` tables; series metadata and
  every episode (including specials) are imported from TMDB on add, one
  API call per season
- **Derived progress**: season and series completion are computed from each
  episode's watched flag — never stored as a season/series-level percentage.
  Unaired episodes (air date in the future or unknown) are excluded from the
  denominator; specials (season 0) are stored and shown but excluded from progress
- **"Up next"** card surfaces the first aired, unwatched episode
- **Mark whole season / whole series watched** fan-out — idempotent, so
  re-clicking never re-flips; only aired, non-special episodes are affected
- **Series-owned watch metadata**: a TV show carries its own rating, platform,
  language watched, and watch date — set on the Add TV Show and Edit TV Show
  forms, exactly like a movie — stored as a single series-level row in
  `moviedb_movie_watches` (nullable `series_id`/`episode_id`). Individual
  episodes are a plain watched/unwatched checkbox with no per-episode metadata
- TMDB Movies/TV toggle in the search UI; localized TV genre list
- **Watchlist now supports TV shows** as well as movies: a unified
  watchlist with a Movies/TV type toggle when adding, a Movie/TV badge on
  each entry, and an All/Movies/TV Shows type filter. Marking a show as
  watched imports the whole series (all seasons/episodes) and routes to
  its `/tv` detail page; marking a movie behaves as before
- Dashboard tiles for TV shows watched and episodes watched; total
  runtime now includes episode runtime
- Translations for all new strings (de, es, fr, it, nl)

### Changed
- Migration `Version000003Date20260828` adds the series/episode tables
  (including a `watched` boolean on `moviedb_episodes`), relaxes
  `moviedb_movie_watches.movie_id` to nullable, and adds a
  `media_type` column to `moviedb_watchlist` (default `movie`; existing
  rows backfill to `movie`) — all add-only or NOT-NULL relaxation, safe
  for the SQLite fresh-install batch; no columns dropped
- `media_type` is now populated on movies (default `movie`) for
  forward-compatibility
- Year and platform charts remain movies-only in this release
- Dashboard **Avg Rating** and **Top Rated** now include TV shows alongside
  movies — a show's rating lives on its single series-level watch row, so it
  counts toward the average and can appear in the Top Rated row. Movie and
  series cards now carry a small Movie/TV type badge

### Fixed
- Default streaming platforms are now seeded lazily on first read
  (`PlatformService::findAllForUser`) instead of relying solely on the
  migration's `postSchemaChange` hook, which Nextcloud does not reliably fire
  during `occ app:enable`. Fresh installs no longer show an empty platform
  picker; the seed is idempotent so it never duplicates existing defaults
- **Recently watched TV shows** now appear on the dashboard alongside movies
  (the `recent` stats endpoint returns series with at least one watched
  episode, most-recently-watched first)
- **Episode watched state** is stored as a boolean `watched` column on
  `moviedb_episodes` (toggled by the per-episode checkbox and the season/series
  "mark all watched" actions), and total runtime counts each watched episode's
  runtime. This replaces the earlier per-episode "log watch" dialog: episodes no
  longer carry their own date/platform/language/rating — that metadata belongs to
  the show as a whole (see Added)
- Series import no longer fails when a show has a specials season:
  `moviedb_episodes.season_number`/`episode_number` now carry a DB default of
  `0` so episodes in season 0 (which match the entity's default and are thus
  omitted from the QBMapper INSERT) persist instead of hitting a NOT NULL
  constraint. Affected both direct series add and "mark watched" on a series
  watchlist item

## [1.2.0] - 2026-08-25

### Added
- **Rewatch support**: new `moviedb_movie_watches` table stores one row
  per viewing (date, rating, review, platform, language). Each movie
  can now have a full watch history (#19)
- **Log again** button on the movie detail page with a star-rating
  selector for quick rewatch logging
- **Watch history** section on movie detail listing all watches with
  per-entry delete (hidden when only one entry exists)
- Watchlist "mark as watched" on an already-watched movie now appends
  a new watch entry instead of creating a duplicate movie record

### Changed
- Migration `Version000002Date20260824` backfills all existing
  per-movie watch data into the new watches table with a
  verify-before-drop guard; legacy columns are retained in 1.2.0 for
  safe downgrade and will be dropped in a future release
- Star-rating selector replaces free-text number input in the log-watch
  dialog
- Removed redundant date/language summary box from the movie detail
  header

### Fixed
- Edit form: rating/review/date changes now persist correctly even for
  movies without a prior watch row (previously silently dropped)

### Tests
- 73 JS tests, 69 PHP tests, 0 lint errors

## [1.1.2] - 2026-08-24

### Fixed
- Prevent adding the same movie twice: `POST /api/movies` now returns
  `409 Conflict` with the existing movie's id when a duplicate `tmdbId`
  is submitted, matching the existing watchlist behavior (#17)
- Watchlist store now shows a specific "already in your watchlist"
  message on 409 instead of the generic "failed to add" toast

### Added
- Friendly duplicate-movie dialog in the Add Movie view offering
  "View existing entry" (routes to the existing movie's detail page)
  or "Cancel", instead of a plain error toast
- New i18n strings for the duplicate-movie dialog in all 5 locales
  (de, es, fr, it, nl)

## [1.1.1] - 2026-07-31

### Fixed
- Favorites filter not sending param to API
- Watchlist "Date Added" sort sending wrong column
  (`created_at` → `added_at`)
- Stale filter/sort state persisting across navigation
- `PlatformMapper::find()` authorization bypass (fixed in earlier
  1.1.0-era work, hardened here)

### Added
- Accessibility: proper heading hierarchy, aria-labels on icon-only
  Edit/Delete/sort buttons, `aria-labelledby` on MovieCard
- Mobile: 2-column movie grid on small screens, compact filters
  (platform + genre side-by-side), responsive movie-detail layout
- UX: movie count in "My Movies" heading, contextual empty state for
  the favorites filter, longer "Pick Random" highlight (2s → 4s),
  theme-aware priority badge colors
- App version shown in Settings (injected at build time via webpack
  DefinePlugin)
- Watchlist store test suite (23 new tests) and favorites filter
  tests (4 new)
- Translations for the new strings across all 5 locales

## [1.1.0] - 2026-07-30

### Added
- Genre filter dropdown and sort-direction toggle on the movie list
- Favorites toggle on the movie list
- Watchlist sorting (Priority / Date Added / Title) and a "Pick Random" button
- Genre tags on movie cards and watchlist items
- Clickable dashboard stat cards
- Full TMDB detail fetch (runtime, director, cast, backdrop) when marking a
  watchlist item as watched
- `GENRE_OPTIONS` constant with the 18 TMDB genres
- `TRANSLATIONS.md` documenting the l10n workflow and a missing-key audit script
- CI workflows now run on Node 26 (`.nvmrc`, `engines.node >=26`)
- `terser-webpack-plugin` as an explicit build dependency

### Changed
- Committed `package-lock.json` (pinned to the public npm registry) for
  reproducible `npm ci` builds in CI
- Bumped CI Node version from 20 to 26 to match the dev/deploy runtime
- Declared Nextcloud compatibility as 32–34 (tested on Nextcloud 34)
- Migrated configuration access from the deprecated `IConfig` to `IUserConfig`
  and `IAppConfig`; the TMDB API key is now stored as a sensitive value

### Fixed
- Nextcloud 34 compatibility: replaced removed `\OC::$server->getURLGenerator()`
  and nonce-manager legacy calls in the page template with dependency injection
  and `\OCP\Server::get()`
- SSRF vulnerability in the TMDB image proxy (auth, path validation, no redirects)
- Genre filter false positives caused by naive `LIKE '%N%'` matching
- Redundant per-request database query removed from app boot
- Duplicate toast notifications across several views
- `PlatformMapper::find()` authorization bypass
- Added missing translations for 12 strings across all 5 locales
- `xmllint` availability in the info.xml lint workflow

## [1.0.0] - 2026-03-13

### Added
- Movie tracking with TMDB integration
- Personal ratings (1-10) and review functionality
- Watchlist for movies to watch later
- Multi-language support (German, Spanish, French, Italian, Dutch)
- Statistics and filtering by genre, platform, year
- Custom platform management
- TMDB API integration with automatic metadata fetching
- Modern Vue 3 + Pinia architecture
- Comprehensive test coverage with Vitest
- CI/CD workflows for code quality validation

### Features
- Track watched movies with platform, language, and date
- Automatic movie posters, cast, and plot information from TMDB
- Personal notes and reviews for each movie
- Filter and sort by multiple criteria
- Dashboard with viewing statistics
- Support for Nextcloud 32+
- PHP 8.0+ compatibility
- Responsive design for mobile and desktop
- Dark mode support via Nextcloud theming

### Technical
- Vue 3 with Composition API
- Pinia for state management
- Nextcloud Vue 9 components
- ESLint and code quality checks
- Automated testing with 37 test cases
- Full internationalization infrastructure
