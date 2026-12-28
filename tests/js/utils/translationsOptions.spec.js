import { describe, expect, it, vi } from 'vitest'
import { translateText } from '@/utils/translations.js'

// The real library: the argument order differs between its major versions.
vi.unmock('@nextcloud/l10n')

describe('translateText', () => {
	it('escapes placeholder values by default', () => {
		expect(translateText('moviedb', 'Add {title}', { title: 'A & B' })).toBe('Add A &amp; B')
	})

	it('passes the options on to the library', () => {
		expect(translateText('moviedb', 'Add {title}', { title: 'A & B' }, { escape: false })).toBe('Add A & B')
	})
})
