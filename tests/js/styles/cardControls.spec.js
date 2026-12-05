import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const scss = readFileSync(resolve(__dirname, '../../../src/assets/_card-controls.scss'), 'utf8')

/**
 * @param {string} name - Mixin name
 * @return {string} The mixin's source, up to the next mixin
 */
function mixin(name) {
	const start = scss.indexOf(`@mixin ${name}`)
	const next = scss.indexOf('@mixin', start + 1)
	return scss.slice(start, next === -1 ? undefined : next)
}

// Nextcloud core paints every plain button on hover/focus/press with a selector that beats
// `all: unset`; without the reset a grey square shows behind the tile heart (#136 feedback).
describe('tile button styles', () => {
	it.each(['card-link', 'favorite-toggle'])('%s resets core button styles on hover, focus and press', (name) => {
		const source = mixin(name)
		expect(source).toMatch(/&:hover,\s*&:focus,\s*&:focus-visible,\s*&:active\s*{/)
		expect(source).toContain('background: none !important')
		expect(source).toContain('border: 0 !important')
		expect(source).toContain('box-shadow: none !important')
	})
})
