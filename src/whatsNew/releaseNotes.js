import { translate as t } from '@nextcloud/l10n'

/**
 * Highlights shown in the "What's new" dialog, newest first. Keep it to two
 * to four points a user notices, in plain words; the CHANGELOG has the rest.
 * Patch releases get an entry too when they fix something a user notices
 * (one to four points); purely internal fixes need none.
 * Every text must be a literal t() call (the translation audit scans for them).
 *
 * Every release entry sets `rateInAppStore`, which adds the "rate MovieDB in the
 * Nextcloud App Store" line under its dialog. This is a deliberate product
 * decision (2026-10-31): the line goes with every release's dialog, which a user
 * sees once per update, and Settings → About has it permanently.
 * releaseConsistency.spec.js checks it.
 *
 * @return {Array<{ version: string, items: string[], rateInAppStore?: boolean }>}
 */
export function releaseNotes() {
	return [
		{
			version: '1.17.1',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Every date field that may stay empty now has a “Clear” button, on your phone too.'),
				t('moviedb', 'You can now edit every entry in a movie’s watch history, not just the latest.'),
				t('moviedb', 'On phones, the search results for adding a title show two covers side by side.'),
			],
		},
		{
			version: '1.17.0',
			rateInAppStore: true,
			items: [
				t('moviedb', '“What should we watch tonight?” now leads on from its pick: play the trailer, open the title on TMDB or jump to it in your watchlist.'),
				t('moviedb', 'Includes security updates for a bundled library.'),
			],
		},
		{
			version: '1.16.0',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Search at the top of Nextcloud now finds your movies, TV shows and watchlist titles, in all your libraries.'),
				t('moviedb', 'Other apps, such as a diary app, can now ask MovieDB what you watched on a day.'),
			],
		},
		{
			version: '1.15.0',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Every date field has a Today button.'),
				t('moviedb', 'Episodes remember the day you watched them: choose it when you mark a season or a whole show, and change it with the pencil next to an episode.'),
				t('moviedb', 'Choose your country under Settings: it decides which streaming offers you see and which release date the films you add to the watchlist get.'),
			],
		},
		{
			version: '1.14.0',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Import a list of titles from a CSV or text file: MovieDB finds each one on TMDB and you choose which to add.'),
				t('moviedb', 'Find it under Settings → Import / Export, or follow the link on the add pages.'),
			],
		},
		{
			version: '1.13.0',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Add several movies or TV shows at once: click their covers in the search results, then “Add selected”.'),
				t('moviedb', 'The same works on the watchlist, for movies and TV shows together.'),
			],
		},
		{
			version: '1.12.3',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Opening or reloading the edit page of a movie or TV show now works in every library, not only in Personal.'),
				t('moviedb', 'Form fields are named correctly for screen readers, and “No poster” is easier to read.'),
			],
		},
		{
			version: '1.12.2',
			rateInAppStore: true,
			items: [
				t('moviedb', 'The heart on the Dashboard tiles now marks a favorite, too.'),
				t('moviedb', 'Each watchlist entry shows where you can stream it.'),
			],
		},
		{
			version: '1.12.1',
			rateInAppStore: true,
			items: [
				t('moviedb', 'You can mark a movie or TV show as a favorite right from the list with the heart on its tile.'),
				t('moviedb', 'A new setting lets you leave the watch date empty when you add a title you watched a while ago.'),
				t('moviedb', 'A TV show can no longer be added twice, not even by clicking twice.'),
			],
		},
		{
			version: '1.12.0',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Movie and TV show pages have a "Play trailer" link.'),
				t('moviedb', 'A new "Where to watch" section shows which streaming services offer a title in your country.'),
				t('moviedb', 'The TV show page shows network logos and when the show was last synced with TMDB.'),
				t('moviedb', 'MovieDB has a new app icon.'),
			],
		},
		{
			version: '1.11.1',
			rateInAppStore: true,
			items: [
				t('moviedb', '"Recently Watched" on the dashboard now follows the episodes you watch, and shows without a watch date show up too.'),
			],
		},
		{
			version: '1.11.0',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Never miss an episode: you get a notification when an episode airs or a watchlist title comes out. You can turn it off in Settings.'),
				t('moviedb', 'A new calendar "MovieDB – Upcoming" in the Calendar app and on your synced devices shows upcoming episodes and releases.'),
				t('moviedb', 'The TV show page shows more from TMDB: the type of show, the network, the TMDB score and the cast.'),
				t('moviedb', 'Better for screen readers and keyboard use, and Settings fits narrow screens.'),
			],
		},
		{
			version: '1.10.2',
			rateInAppStore: true,
			items: [
				t('moviedb', 'Numbers and highlighted text are easy to read with a dark theme again.'),
				t('moviedb', 'The "Watches by Year" chart on the dashboard now works with PostgreSQL databases.'),
			],
		},
		{
			version: '1.10.1',
			rateInAppStore: true,
			items: [
				t('moviedb', 'The quiz history shows the first and last date under the chart instead of dates that were left out.'),
				t('moviedb', 'Movies without an original title or a date can be edited with all fields again, and the add forms fit narrow windows.'),
			],
		},
		{
			version: '1.10.0',
			items: [
				t('moviedb', 'Titles without a release date can be added to your watchlist again.'),
				t('moviedb', 'Release dates on your watchlist stay up to date: once a day MovieDB asks TMDB and fills in or moves the date by itself.'),
				t('moviedb', 'A "New date" badge on the poster shows when a date was set or changed. Dismiss it with the cross.'),
			],
		},
		{
			version: '1.9.2',
			items: [
				t('moviedb', 'TV shows stay up to date: new seasons, new episodes and changed air dates now come in from TMDB by themselves, once a day.'),
				t('moviedb', 'A new "Update from TMDB" button on the show page brings a show up to date right away.'),
				t('moviedb', '"Coming up" on the dashboard lists the shows you are up to date on whose next episode airs soon, with the date.'),
			],
		},
		{
			version: '1.9.1',
			items: [
				t('moviedb', 'The language you watched in is back: as a flag on movie and TV show cards, and with its name in the watch history of a movie and on the TV show page.'),
			],
		},
		{
			version: '1.9.0',
			items: [
				t('moviedb', 'Continue watching: the dashboard shows the TV shows you are in the middle of, with the next episode, which you can mark as watched right there.'),
				t('moviedb', 'Stop watching a show you gave up on. It leaves "Continue watching" but keeps its episodes and history, and you can resume it at any time.'),
				t('moviedb', 'Every TV show card shows your episode progress, and the TV show list can be filtered by in progress, finished and stopped.'),
			],
		},
	]
}

/**
 * Compares two versions like "1.9.0" or "1.6.0-beta.1" by their numeric parts.
 * A pre-release counts as its release (good enough for release notes).
 *
 * @param {string} a - Version
 * @param {string} b - Version
 * @return {number} negative if a < b, 0 if equal, positive if a > b
 */
export function compareVersions(a, b) {
	const parts = (v) => String(v).split('-')[0].split('.').map((n) => parseInt(n, 10) || 0)
	const pa = parts(a)
	const pb = parts(b)
	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const diff = (pa[i] ?? 0) - (pb[i] ?? 0)
		if (diff !== 0) {
			return diff
		}
	}
	return 0
}

/**
 * Notes of the versions after `lastSeen` up to and including `current`,
 * newest first. Several versions when the user skipped some updates.
 *
 * @param {string} lastSeen - Version the user dismissed the dialog for
 * @param {string} current - Installed version
 * @param {Array} notes - Release notes (defaults to releaseNotes())
 * @return {Array<{ version: string, items: string[] }>}
 */
export function unseenNotes(lastSeen, current, notes = releaseNotes()) {
	if (!lastSeen || !current) {
		return []
	}
	return notes
		.filter((n) => compareVersions(n.version, lastSeen) > 0 && compareVersions(n.version, current) <= 0)
		.sort((a, b) => compareVersions(b.version, a.version))
}
