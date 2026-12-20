import { describe, expect, it } from 'vitest'
import { getRegionOptions, REGION_CODES } from '@/constants.js'

describe('getRegionOptions', () => {
	it('puts automatic first, with an empty id', () => {
		const options = getRegionOptions()

		expect(options[0]).toEqual({ id: '', label: 'Automatic (follows the language)' })
	})

	it('offers every country once, with a name instead of the code', () => {
		const options = getRegionOptions().slice(1)

		expect(options).toHaveLength(REGION_CODES.length)
		expect(new Set(options.map((o) => o.id)).size).toBe(options.length)
		const gb = options.find((o) => o.id === 'GB')
		expect(gb.label).not.toBe('GB')
		expect(gb.label).toMatch(/United Kingdom/)
	})

	it('only lists codes written the way TMDB writes them', () => {
		for (const code of REGION_CODES) {
			expect(code).toMatch(/^[A-Z]{2}$/)
		}
	})

	it('sorts the countries by name', () => {
		const labels = getRegionOptions().slice(1).map((o) => o.label)

		expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b, 'en')))
	})
})
