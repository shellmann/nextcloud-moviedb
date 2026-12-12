import { describe, expect, it } from 'vitest'
import { MAX_IMPORT_ROWS, parseTitleList } from '@/utils/titleListParser.js'

describe('parseTitleList', () => {
	it('reads a text list with optional years in brackets', () => {
		const { rows } = parseTitleList('Matrix (1999)\n\n# a comment\nInception\r\nDark  (2017) ')
		expect(rows.map((r) => [r.title, r.year, r.type, r.watched])).toEqual([
			['Matrix', 1999, null, null],
			['Inception', null, null, null],
			['Dark', 2017, null, null],
		])
		expect(rows[2].line).toBe(5)
	})

	it('keeps a comma in a text title (no header, so no CSV)', () => {
		const { rows } = parseTitleList('Matrix, The (1999)\nLock, Stock and Two Smoking Barrels')
		expect(rows.map((r) => r.title)).toEqual(['Matrix, The', 'Lock, Stock and Two Smoking Barrels'])
	})

	it('reads a CSV by its header, with any column order and case', () => {
		const { rows } = parseTitleList('Type,Title,Year,Watched\nmovie,The Matrix,1999,2023-05-17\ntv,Chernobyl,2019,\n,Inception,,')
		expect(rows.map((r) => [r.title, r.year, r.type, r.watched])).toEqual([
			['The Matrix', 1999, 'movie', '2023-05-17'],
			['Chernobyl', 2019, 'series', null],
			['Inception', null, null, null],
		])
	})

	it('detects semicolons and tabs and quoted cells', () => {
		expect(parseTitleList('titel;jahr\nDark;2017').rows[0]).toMatchObject({ title: 'Dark', year: 2017 })
		expect(parseTitleList('title\tyear\nDark\t2017').rows[0]).toMatchObject({ title: 'Dark', year: 2017 })
		expect(parseTitleList('title,year\n"Matrix, The",1999\n"Say ""hi""",').rows.map((r) => r.title)).toEqual(['Matrix, The', 'Say "hi"'])
	})

	it('accepts several date formats and drops invalid ones', () => {
		const { rows } = parseTitleList('title,watched\na,2024-05-17T20:15:00Z\nb,17.05.2024\nc,31.02.2024\nd,yesterday')
		expect(rows.map((r) => r.watched)).toEqual(['2024-05-17', '2024-05-17', null, null])
	})

	it('ignores a BOM and rows without a title, and joins duplicates', () => {
		const { rows, total } = parseTitleList('\uFEFFtitle,year\nDark,2017\ndark,2017\n,1999\nDark,2020')
		expect(rows.map((r) => [r.title, r.year])).toEqual([['Dark', 2017], ['Dark', 2020]])
		expect(total).toBe(2)
	})

	it('stops at the row limit and says so', () => {
		const text = Array.from({ length: MAX_IMPORT_ROWS + 20 }, (_, i) => `Title ${i}`).join('\n')
		const result = parseTitleList(text)
		expect(result.rows).toHaveLength(MAX_IMPORT_ROWS)
		expect(result.total).toBe(MAX_IMPORT_ROWS + 20)
		expect(result.truncated).toBe(true)
	})

	it('returns nothing for an empty file', () => {
		expect(parseTitleList('  \n\n').rows).toEqual([])
	})

	it('reads a quoted cell that spans several lines as one record', () => {
		const { rows } = parseTitleList('title,year\n"Line one\nline two",2001\nSecond,2002')
		expect(rows.map((r) => [r.title, r.year, r.line])).toEqual([
			['Line one\nline two', 2001, 2],
			['Second', 2002, 4],
		])
	})

	it('does not let a stray quote in plain text swallow the next lines', () => {
		expect(parseTitleList('12" Singles\nHeat').rows.map((r) => r.title)).toEqual(['12" Singles', 'Heat'])
	})
})
