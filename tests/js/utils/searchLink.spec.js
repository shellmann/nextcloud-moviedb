import { describe, expect, it, vi } from 'vitest'
import { removeSearchMarker } from '../../../src/utils/searchLink.js'

const windowAt = (href) => ({
	location: { href },
	history: { state: { position: 1 }, replaceState: vi.fn() },
})

describe('removeSearchMarker', () => {
	it('drops the marker and keeps the path and the route', () => {
		const win = windowAt('https://cloud.example/apps/moviedb/?found=movie-7#/movies/7?library=1')

		removeSearchMarker(win)

		expect(win.history.replaceState).toHaveBeenCalledWith({ position: 1 }, '', '/apps/moviedb/#/movies/7?library=1')
	})

	it('keeps other query parameters', () => {
		const win = windowAt('https://cloud.example/index.php/apps/moviedb/?a=1&found=tv-3#/tv/3')

		removeSearchMarker(win)

		expect(win.history.replaceState).toHaveBeenCalledWith({ position: 1 }, '', '/index.php/apps/moviedb/?a=1#/tv/3')
	})

	it('leaves an address without the marker alone', () => {
		const win = windowAt('https://cloud.example/apps/moviedb/#/movies')

		removeSearchMarker(win)

		expect(win.history.replaceState).not.toHaveBeenCalled()
	})
})
