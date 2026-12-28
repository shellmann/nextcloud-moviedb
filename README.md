<p align="center">
  <img src="img/logo.svg" alt="MovieDB logo" width="128">
</p>

<p align="center">
  <img src="screenshots/dashboard.png" alt="MovieDB dashboard screenshot" width="800">
</p>

<h1 align="center">MovieDB: Movie &amp; TV Tracking for Nextcloud</h1>

<p align="center">
  <a href="https://apps.nextcloud.com/apps/moviedb"><img src="https://img.shields.io/badge/Nextcloud%20Store-MovieDB-blue" alt="Nextcloud App Store"></a>
  <a href="https://github.com/shellmann/nextcloud-moviedb/blob/main/LICENSE"><img src="https://img.shields.io/github/license/shellmann/nextcloud-moviedb" alt="License"></a>
  <a href="https://github.com/shellmann/nextcloud-moviedb/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/shellmann/nextcloud-moviedb/ci.yml?branch=main&label=ci" alt="CI status"></a>
  <a href="https://github.com/shellmann/nextcloud-moviedb/issues"><img src="https://img.shields.io/github/issues/shellmann/nextcloud-moviedb" alt="Open issues"></a>
  <a href="https://github.com/shellmann/nextcloud-moviedb/stargazers"><img src="https://img.shields.io/github/stars/shellmann/nextcloud-moviedb" alt="GitHub stars"></a>
</p>

Track all the movies and TV shows you've watched with rich metadata from TMDB.

## Features

- **Movie Tracking**: Log movies with platform (Netflix, Disney+, etc.), language, and date watched
- **TV Show Tracking**: Track series at the episode level — season progress, "up next" card, and bulk-mark seasons as watched, with the day you watched each episode (editable with the pencil next to it)
- **Add several at once**: Click the covers of several search results and add them together, on the movie, TV show and watchlist pages
- **Import a list of titles**: Turn a CSV or text file of titles into watched movies and shows or watchlist entries; every title is matched on TMDB and you pick which ones to add
- **Continue Watching**: The dashboard lists the shows you are in the middle of with the next episode; stop watching a show you gave up on, and filter the TV list by in progress, finished and stopped
- **Release dates stay current**: Watchlist titles without a release date (or with one still ahead) get it from TMDB by themselves, films with the release date of the country chosen by the member who added them, and a "New date" badge shows when a date was set or moved
- **Coming up & always up to date**: The dashboard lists the shows you are up to date on whose next episode airs soon; new seasons and episodes come in from TMDB by themselves, or with "Update from TMDB" on the show page
- **Never miss an episode**: Nextcloud notifications when an episode airs or a watchlist title comes out, and a read-only "MovieDB – Upcoming" calendar in the Calendar app and on synced devices; both can be switched off per user
- **More show details**: Type, network (with its logo), TMDB score and cast on the TV show page, and when it was last synced with TMDB
- **Nextcloud search**: Find your movies, TV shows and watchlist titles with the search at the top of every Nextcloud page
- **Trailer and where to watch**: A "Play trailer" link and the streaming services that offer the title in your country (chosen under **Settings → Country**; "Automatic" uses the country of your TMDB language, e.g. `de-DE` → Germany) on the movie and TV show pages and behind a button on every watchlist entry; fetched from TMDB when you open a page or the button and kept for 12 hours
- **Rewatch Support**: Log multiple viewings with separate ratings, platforms, and dates
- **TMDB Integration**: Automatically fetch movie and TV posters, cast, plot, and episode data
- **Personal Ratings**: Rate movies and shows 1–10 and write your own reviews
- **Shared Libraries**: Create named libraries and share your collection with other Nextcloud users — assign viewer or editor roles, manage members, and switch between libraries
- **Watchlist**: Mixed movie + TV watchlist with priorities and a random picker that chooses from the whole list (filter by type, genre, high priority) and leads to the trailer, the TMDB page and the watchlist entry of its pick
- **Quiz**: Play a quiz about your own library — when you watched a title, when it was released, who directed it — with a question count of your choice, a score history chart and a personal best
- **Statistics**: Dashboard with viewing stats by genre, platform, episodes watched, and total runtime, plus year and platform charts with a movies/TV filter
- **Import / Export**: Back up a library or move it to another Nextcloud instance as a single JSON file — ratings, reviews, rewatches, episode progress and watchlist included
- **Multilingual**: English, German, Spanish, French, Italian and Dutch

## Requirements

- Nextcloud 33-35
- PHP 8.3 or higher
- A free TMDB API key ([Get one here](https://www.themoviedb.org/settings/api)), either per user or one for the whole instance

## Installation

### From App Store (Recommended)
1. Go to your Nextcloud Admin settings
2. Navigate to Apps
3. Search for "MovieDB"
4. Click Install

### Manual Installation
1. Clone this repository into your Nextcloud apps directory (`custom_apps` on most installations):
   ```bash
   cd /path/to/nextcloud/custom_apps
   git clone https://github.com/shellmann/nextcloud-moviedb.git moviedb
   ```

2. Install the JavaScript dependencies and build:
   ```bash
   cd moviedb
   npm ci
   npm run build
   ```

3. Enable the app in Nextcloud:
   ```bash
   occ app:enable moviedb
   ```

### Docker Installation (Pre-built)

If you've built the app locally and want to deploy to a Docker-based Nextcloud:

1. Create the deployment tarball (on your development machine):
   ```bash
   cd /path/to/parent-of-repo
   tar -czvf moviedb.tar.gz \
     --exclude='node_modules' \
     --exclude='vendor' \
     --exclude='.git' \
     --exclude='package-lock.json' \
     --exclude='*.map' \
     nextcloud-moviedb
   ```

2. Transfer to your server:
   ```bash
   scp moviedb.tar.gz user@your-server:/tmp/
   ```

3. Install on the server (adjust paths for your setup):
   ```bash
   # Find your Nextcloud container
   docker ps | grep nextcloud

   # Copy tarball into container
   docker cp /tmp/moviedb.tar.gz CONTAINER_ID:/tmp/

   # Extract to custom_apps (adjust path as needed)
   docker exec -it CONTAINER_ID bash -c "cd /var/www/html/custom_apps && tar -xzvf /tmp/moviedb.tar.gz && mv nextcloud-moviedb moviedb && chown -R www-data:www-data moviedb"

   # Enable the app
   docker exec -u www-data CONTAINER_ID php /var/www/html/occ app:enable moviedb
   ```

   **Alternative:** If your Nextcloud data is mounted from the host:
   ```bash
   # Extract directly on host
   cd /opt/containers/nextcloud/app/custom_apps  # adjust path
   sudo tar -xzvf /tmp/moviedb.tar.gz
   sudo mv nextcloud-moviedb moviedb
   sudo chown -R www-data:www-data moviedb

   # Enable via Docker
   docker exec -u www-data CONTAINER_ID php /var/www/html/occ app:enable moviedb
   ```

## Development

```bash
npm ci && composer install
npm run watch          # rebuild on changes
npm test               # JavaScript/Vue tests
composer test          # PHP unit tests, no Nextcloud needed
npm run lint           # ESLint (npm run lint:fix to fix)
npm run build          # production build
```

[TESTING.md](TESTING.md) covers all tests, including the upgrade check that CI runs on SQLite, MariaDB and PostgreSQL, and how to try the app in a Nextcloud container. [CONTRIBUTING.md](CONTRIBUTING.md) has the PR workflow.

## Configuration

1. Open the MovieDB app in Nextcloud
2. Go to Settings
3. Enter your TMDB API key (Read Access Token). MovieDB checks the key with TMDB before saving it.
4. Select your preferred language for movie metadata

### One TMDB API key for all users

Administrators can set one key for the whole instance under **Administration settings → MovieDB**, so users don't need their own. A user's personal key always takes precedence over it. All TMDB requests from users without a personal key are sent with this key, so make sure this use is covered by the [TMDB API terms of use](https://www.themoviedb.org/api-terms-of-use).

The key can also be set with occ. This skips the check with TMDB:

```bash
php occ config:app:set moviedb tmdb_api_key --value="<Read Access Token>" --sensitive
```

### Keeping TV shows up to date

A background job brings the episodes of all TV shows up to date with TMDB once a day (ongoing shows daily, ended ones monthly), using the TMDB key of the library owner or the instance-wide key. It slows down when TMDB asks it to. Nextcloud runs it at a quiet moment, inside the maintenance window if you set `maintenance_window_start` in `config.php`; there is no separate setting for it. Nextcloud should run its background jobs with **Cron** (Administration settings → Basic settings), as it recommends: in "AJAX" mode the job only runs while someone uses Nextcloud. Users can always update one show right away with **Update from TMDB** on its page.

### Keeping watchlist release dates up to date

A second background job runs once a day and asks TMDB for every watchlist title that has no release date yet or one that is still ahead. It fills in or moves the date and shows a "New date" badge on the poster for 30 days; the cross on the badge or editing the item dismisses it. Titles that have been out for more than a week are not asked again. The job uses the same TMDB key and the same Cron advice as the TV show job above.

### Notifications and the "MovieDB – Upcoming" calendar

An hourly background job (`ReleaseNotificationJob`) sends a Nextcloud notification when an episode of a show airs or a watchlist title is released, to the owner and every member of the library. It looks back two days, sends one notification per show and day, and never notifies about episodes that aired before the show was added or about stopped shows. Each user can turn it off under **Settings → Notifications and calendar**. Delivery (the bell, browser notifications, email, push to the Nextcloud apps) is up to the Nextcloud **Notifications** app, which must be enabled; use **Cron** for background jobs, as above. Notifications disappear when the show or watchlist entry is deleted or the user leaves the library.

The same page lets users switch the read-only **MovieDB – Upcoming** calendar on or off. It lists the episodes of the last 30 and next 180 days and the release dates of watchlist titles across every library the user can access, and appears in the Calendar app (no separate app is needed besides Calendar itself) and on every device that syncs the user's calendars over CalDAV. It cannot be edited from there; use MovieDB for that.

### Importing a list of titles

To start a library from a list you already have, choose **Settings → Import / Export → Import a list of titles** (or the link on the add pages). Pick a CSV file with the columns `title`, `year`, `type` (`movie` or `tv`) and `watched` (a date), or a text file with one title per line, such as `Matrix (1999)`. The page has an example file to download.

Every title is looked up on TMDB. Sure matches are ticked, doubtful ones are marked and can be switched to another search result, and titles TMDB doesn't know are listed so you can copy them. Then add the ticked titles to your watched movies and shows (with the date from the file, or none) or to the watchlist. The file is read in the browser and never uploaded; up to 500 titles at a time. Titles already in the library are skipped. You need a TMDB API key and edit permission for the library.

### Moving a library to another instance

1. On the old instance, select the library and choose **Settings → Import / Export → Export library**. This downloads a JSON file with your movies, TV shows (including episode progress), rewatches, ratings, reviews, watchlist and custom platforms. Your TMDB API key is not included.
2. On the new instance, select the target library and choose **Import library**, then pick the file. You need edit permission for the library.
3. Titles that are already in the library are skipped, so importing the same file twice is safe.

Only import files you exported yourself. An export of a shared library contains everything its members' watches, ratings and reviews show, so treat the file like the library itself and don't pass it on carelessly. Import never touches other users' data or sharing settings, and it needs no TMDB API key.

## API

The web interface talks to a JSON API under `/apps/moviedb/api/`. Every request runs as the logged-in Nextcloud user, on their active library. The main endpoints:

| Area | Endpoints |
|------|-----------|
| Movies | `GET/POST /api/movies`, `GET/PUT/DELETE /api/movies/{id}`, `PUT/DELETE /api/movies/{movieId}/watches/{watchId}` |
| TV shows | `GET/POST /api/series`, `GET/PUT/DELETE /api/series/{id}`, `GET /api/series/{id}/episodes`, `GET /api/series/continue`, `GET /api/series/upcoming`, `POST /api/series/{id}/refresh` |
| Watched on a day | `GET /api/watched/{date}` (`YYYY-MM-DD`, across your libraries; other apps may rely on it) |
| Watchlist | `GET/POST /api/watchlist`, `GET /api/watchlist/random`, `POST /api/watchlist/{id}/watched` |
| Platforms | `GET/POST /api/platforms`, `PUT/DELETE /api/platforms/{id}` |
| Statistics | `GET /api/stats`, `GET /api/stats/years`, `/platforms`, `/genres`, `/recent`, `/top-rated` |
| Libraries | `GET/POST /api/libraries`, `GET/POST /api/libraries/{id}/members` |
| Quiz | `GET /api/quiz`, `GET /api/quiz/meta`, `GET/POST/DELETE /api/quiz/results` |
| TMDB proxy | `GET /api/tmdb/search`, `GET /api/tmdb/series/search`, `GET /api/tmdb/movie/{tmdbId}`, `GET /api/tmdb/{movie|tv}/{tmdbId}/extras` |
| Settings | `GET/PUT /api/settings` (per user), `PUT /api/admin/settings` (admin) |
| Import / export | `GET /api/export`, `POST /api/import` (multipart field `file`) |

Calls from outside the web interface log in with a session or an app password and send the header `OCS-APIRequest: true`. Without it (and without Nextcloud's request token) they are refused with status 412:

```bash
curl -u "USER:APP_PASSWORD" -H "OCS-APIRequest: true" https://cloud.example.com/apps/moviedb/api/watched/2026-12-22
```

[appinfo/routes.php](appinfo/routes.php) lists every route.

## Contributing

Contributions are welcome! See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, code style, and PR guidelines. For testing (including PHP unit tests), see [TESTING.md](TESTING.md). For translation workflow, see [TRANSLATIONS.md](TRANSLATIONS.md).

Questions and ideas are welcome in [Discussions](https://github.com/shellmann/nextcloud-moviedb/discussions). Everyone taking part is expected to follow the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Found a vulnerability? Please see [SECURITY.md](SECURITY.md) for the reporting process — do not open a public issue.

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for release history.

## License

AGPL-3.0-or-later

## Credits

- Movie and TV show data provided by [The Movie Database (TMDB)](https://www.themoviedb.org/).
  This product uses TMDB and the TMDB APIs but is not endorsed, certified, or otherwise approved by TMDB.
- Streaming availability ("Where to watch") is provided by [JustWatch](https://www.justwatch.com/), via TMDB.
- The app icon is based on the Nextcloud logo, a trademark of Nextcloud GmbH, and is used with their permission (see [NOTICE](NOTICE)).
- Built with [Vue 3](https://vuejs.org/), [Pinia](https://pinia.vuejs.org/), and [Nextcloud Vue](https://github.com/nextcloud/nextcloud-vue)
