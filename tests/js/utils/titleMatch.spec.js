import { describe, expect, it } from 'vitest'
import { matchRow, normalizeTitle, resultYear } from '@/utils/titleMatch.js'

const movie = (id, title, date, extra = {}) => ({ mediaType: 'movie', item: { id, title, release_date: date, ...extra } })
const show = (id, name, date, extra = {}) => ({ mediaType: 'series', item: { id, name, first_air_date: date, ...extra } })

describe('normalizeTitle', () => {
	it('ignores case, accents, punctuation and spacing', () => {
		expect(normalizeTitle('  Amélie:  The  Movie! ')).toBe('amelie the movie')
		expect(normalizeTitle('Tom & Jerry')).toBe('tom and jerry')
		expect(normalizeTitle(undefined)).toBe('')
	})
})

describe('resultYear', () => {
	it('reads the movie or the show date', () => {
		expect(resultYear({ release_date: '1999-03-31' })).toBe(1999)
		expect(resultYear({ first_air_date: '2019-05-06' })).toBe(2019)
		expect(resultYear({})).toBeNull()
	})
})

describe('matchRow', () => {
	it('is confident about the same title with the same year', () => {
		const m = matchRow({ title: 'the matrix', year: 1999 }, [movie(1, 'Matrix Reloaded', '2003-05-15'), movie(603, 'The Matrix', '1999-03-30')])
		expect(m.best.item.id).toBe(603)
		expect(m.confident).toBe(true)
		expect(m.alternatives).toHaveLength(2)
	})

	it('allows a year off by one', () => {
		expect(matchRow({ title: 'Dark', year: 2018 }, [show(1, 'Dark', '2017-12-01')]).confident).toBe(true)
		expect(matchRow({ title: 'Dark', year: 2010 }, [show(1, 'Dark', '2017-12-01')]).confident).toBe(false)
	})

	it('matches the original title as well', () => {
		const m = matchRow({ title: 'Das Boot', year: null }, [movie(1, 'Das Boot - Director\'s Cut', '1981-09-17', { original_title: 'Das Boot' })])
		expect(m.confident).toBe(true)
	})

	it('is not confident when a movie and a show both fit', () => {
		const m = matchRow({ title: 'Dark', year: null }, [movie(1, 'Dark', '2013-01-01'), show(2, 'Dark', '2017-12-01')])
		expect(m.best.item.id).toBe(1)
		expect(m.confident).toBe(false)
	})

	it('is not confident about a different title, but still offers it', () => {
		const m = matchRow({ title: 'Matrx', year: null }, [movie(603, 'The Matrix', '1999-03-30')])
		expect(m.best.item.id).toBe(603)
		expect(m.confident).toBe(false)
	})

	it('has no match without candidates and keeps at most five alternatives', () => {
		expect(matchRow({ title: 'x', year: null }, [])).toEqual({ best: null, alternatives: [], confident: false })
		const many = Array.from({ length: 9 }, (_, i) => movie(i, `Other ${i}`, '2000-01-01'))
		expect(matchRow({ title: 'x', year: null }, many).alternatives).toHaveLength(5)
	})

	it('is confident about exact titles in other scripts', () => {
		expect(matchRow({ title: 'Паразиты', year: 2019 }, [movie(1, 'Паразиты', '2019-05-30')]).confident).toBe(true)
		expect(matchRow({ title: '寄生虫', year: null }, [movie(2, '寄生虫', '2019-05-30')]).confident).toBe(true)
		expect(matchRow({ title: 'طفيلي', year: null }, [movie(3, 'طفيلي', '2019-05-30')]).confident).toBe(true)
	})

	it('still ignores Latin accents but tells apart kana that differ by a mark', () => {
		expect(matchRow({ title: 'Amelie', year: null }, [movie(1, 'Amélie', '2001-04-25')]).confident).toBe(true)
		expect(matchRow({ title: 'か', year: null }, [movie(2, 'が', '2001-04-25')]).confident).toBe(false)
	})
})
