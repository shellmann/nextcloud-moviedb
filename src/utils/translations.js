import { translate, translatePlural } from '@nextcloud/l10n'

/**
 * `t()` of the templates. Options (e.g. `{ escape: false }`) are the fourth
 * argument, as in @nextcloud/l10n 4.
 *
 * @param {string} appName - App id
 * @param {string} text - English source string
 * @param {object|number} [vars] - Placeholder values, or a count
 * @param {object} [options] - Options of @nextcloud/l10n
 * @return {string}
 */
export function translateText(appName, text, vars, options) {
	return translate(appName, text, vars, options)
}

/**
 *
 * @param appName
 * @param singular
 * @param plural
 * @param count
 * @param vars
 * @param options
 */
export function translateTextPlural(appName, singular, plural, count, vars, options) {
	return translatePlural(appName, singular, plural, count, vars, options)
}
