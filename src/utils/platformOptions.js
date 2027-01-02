import { translate as t } from '@nextcloud/l10n'

/**
 * Options of a platform select. A platform stored on the item but missing from the user's
 * list (another member's own, or deleted since) is added, so it shows and can be cleared.
 *
 * @param {Array<{ id: number, name: string }>} platforms - Platforms the user can choose
 * @param {{ platformId?: number|null, platformName?: string|null }|null|undefined} item - Movie or show being edited
 * @return {Array<{ id: number, label: string }>}
 */
export function getPlatformOptions(platforms, item) {
	const options = platforms.map((p) => ({ id: p.id, label: p.name }))
	if (item?.platformId && !options.some((o) => o.id === item.platformId)) {
		options.push({ id: item.platformId, label: item.platformName || t('moviedb', 'Unknown platform') })
	}
	return options
}
