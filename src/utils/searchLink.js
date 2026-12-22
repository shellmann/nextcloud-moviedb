/**
 * Nextcloud's search links to `?found=<kind>-<id>#/…`, so that the browser loads
 * the page: a change of the #part alone leaves the search open on top of MovieDB.
 * The marker is removed once the page is loaded. If it stayed, choosing the same
 * result again would change the #part only.
 * Call it before the router starts: its navigation keeps the query.
 *
 * @param {Window} win - The window whose address is cleaned up
 */
export function removeSearchMarker(win = window) {
	const url = new URL(win.location.href)
	if (!url.searchParams.has('found')) {
		return
	}
	url.searchParams.delete('found')
	win.history.replaceState(win.history.state, '', url.pathname + url.search + url.hash)
}
