# Known bugs found by the e2e tests

Open app bugs the tests found. Each test that hits one is marked with the number below:
`test.fail`, or an axe exception in `tests/e2e/helpers/known.ts` that names the rule, the
elements and how many of them. Fix the bug, remove the marker, delete the entry.

1. **Edit pages load before the libraries.** `EditMovie.vue` and `EditSeries.vue` call
   `fetchOne` in `created()` without `await librariesStore.whenReady()`. A direct load or
   reload of `#/movies/:id/edit` or `#/tv/:id/edit` in a non-personal library asks the
   personal library: "Failed to load movie details." and an empty form.
2. **Movie form fields without a label** (axe `label`, critical). `MovieForm.vue`: the
   `<label>` elements for Title, Original Title and Date Watched are not tied to their
   `NcTextField` (use the field's `label` prop or `for`/`id`).
3. **"No poster" placeholder fails the contrast check** (axe `color-contrast`, serious) on
   the watchlist (`.no-poster`). Check the text colour against its background.
4. **Mark-as-watched dialog: date field without a label** (axe `label`, critical).
   `Watchlist.vue` (~line 185): `<label>Date Watched</label>` is not tied to the
   `NcTextField`. Same pattern as #2.
