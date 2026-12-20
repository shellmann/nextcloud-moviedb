import { flushPromises, mount } from '@vue/test-utils'
import { createPinia, setActivePinia } from 'pinia'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import api from '@/services/api.js'
import SeriesDetail from '@/views/SeriesDetail.vue'
import { expectNoAxeViolations } from '../a11y.js'
import { useLibrariesStore } from '@/stores/libraries.js'
import { useSeriesStore } from '@/stores/series.js'
import { todayLocal } from '@/utils/formatters.js'

vi.mock('@nextcloud/vue', () => ({
	NcButton: { emits: ['click'], template: '<button class="nc-button" @click="$emit(\'click\')"><slot /></button>' },
	NcLoadingIcon: { template: '<span />' },
	NcEmptyContent: { template: '<div><slot /></div>' },
	NcDialog: { props: ['open', 'name'], emits: ['update:open'], template: '<div v-if="open" class="nc-dialog"><h2>{{ name }}</h2><slot /><div class="nc-dialog-actions"><slot name="actions" /></div></div>' },
	NcTextField: { props: ['modelValue'], emits: ['update:modelValue'], template: '<input type="date" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />' },
	NcProgressBar: { template: '<div class="nc-progress" />' },
	NcCheckboxRadioSwitch: { props: ['ariaLabel'], template: '<label class="nc-switch" :data-aria-label="ariaLabel"><slot /></label>' },
}))

const IconStub = { template: '<span />' }

function show(extra = {}) {
	return {
		id: 3,
		title: 'Fleabag',
		seasons: [],
		watchedEpisodeCount: 0,
		airedEpisodeCount: 0,
		progress: 0,
		caughtUp: false,
		nextEpisode: null,
		watchStatus: 'in_progress',
		...extra,
	}
}

async function mountDetail(series, extras = { trailer: null, watch: null }) {
	vi.spyOn(api, 'getTmdbExtras').mockResolvedValue({ data: extras })
	const store = useSeriesStore()
	store.fetchOne = vi.fn(async () => { store.currentSeries = series })
	store.setStopped = vi.fn().mockResolvedValue(series)
	store.refresh = vi.fn().mockResolvedValue({ series, result: {} })
	const wrapper = mount(SeriesDetail, {
		props: { id: '3' },
		global: {
			stubs: {
				ArrowLeft: IconStub,
				Check: IconStub,
				CheckAll: IconStub,
				ChevronDown: IconStub,
				ChevronRight: IconStub,
				Delete: IconStub,
				EyeOff: IconStub,
				Pencil: IconStub,
				Play: IconStub,
				PlayCircleOutline: IconStub,
				Refresh: IconStub,
				Television: IconStub,
			},
			mocks: { t: (app, text, vars) => (vars ? text.replace(/\{(\w+)\}/g, (_, k) => vars[k]) : text), $router: { push: vi.fn() } },
		},
	})
	await flushPromises()
	return { wrapper, store }
}

const buttons = (wrapper) => wrapper.findAll('.progress-actions .nc-button').map((b) => b.text())

describe('SeriesDetail progress block', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('explains a show without episode data instead of showing 0 / 0 and useless buttons', async () => {
		const { wrapper } = await mountDetail(show())

		expect(wrapper.find('.no-episodes').text()).toBe('No episodes are known for this show yet.')
		expect(wrapper.find('.nc-progress').exists()).toBe(false)
		expect(wrapper.find('.progress-actions').exists()).toBe(false)
	})

	it('says when episodes are known but none has aired', async () => {
		const { wrapper } = await mountDetail(show({ seasons: [{ seasonNumber: 1, episodes: [{ id: 1 }] }] }))

		expect(wrapper.find('.no-episodes').text()).toBe('No episodes have aired yet.')
	})

	it('still offers to resume a stopped show without aired episodes', async () => {
		const { wrapper } = await mountDetail(show({ watchStatus: 'stopped' }))

		expect(buttons(wrapper)).toEqual(['Resume watching'])
	})

	it('shows progress and all actions once episodes have aired', async () => {
		const { wrapper, store } = await mountDetail(show({ watchedEpisodeCount: 2, airedEpisodeCount: 5, progress: 40 }))

		expect(wrapper.find('.no-episodes').exists()).toBe(false)
		expect(wrapper.find('.nc-progress').exists()).toBe(true)
		expect(buttons(wrapper)).toEqual(['Mark series watched', 'Mark series unwatched', 'Stop watching'])

		await wrapper.findAll('.progress-actions .nc-button')[2].trigger('click')
		expect(store.setStopped).toHaveBeenCalledWith(3, true)
	})
})

describe('SeriesDetail watch summary', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('shows the language watched with its flag', async () => {
		const { wrapper } = await mountDetail(show({ languageWatched: 'de' }))

		expect(wrapper.find('.series-watch-summary').text()).toContain('Language: 🇩🇪 Deutsch (German)')
	})
})

function withSeasons(extra = {}) {
	return show({
		tmdbId: 1399,
		createdAt: '2026-10-01 10:00:00',
		watchedEpisodeCount: 1,
		airedEpisodeCount: 2,
		progress: 50,
		seasons: [
			{ seasonNumber: 1, watchedCount: 1, airedCount: 2, progress: 50, episodes: [
				{ id: 11, seasonNumber: 1, episodeNumber: 1, name: 'Pilot', watched: true, aired: true },
				{ id: 12, seasonNumber: 1, episodeNumber: 2, name: '', watched: false, aired: true },
			] },
			{ seasonNumber: 2, watchedCount: 0, airedCount: 0, progress: 0, episodes: [
				{ id: 21, seasonNumber: 2, episodeNumber: 1, name: 'Return', watched: false, aired: false },
			] },
		],
		...extra,
	})
}

describe('SeriesDetail update from TMDB', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('offers the button to editors of a show that has a TMDB id', async () => {
		const { wrapper } = await mountDetail(withSeasons())

		expect(wrapper.find('.refresh-button').text()).toBe('Update from TMDB')
	})

	it('has no button for a show without TMDB id', async () => {
		const { wrapper } = await mountDetail(withSeasons({ tmdbId: null }))

		expect(wrapper.find('.refresh-button').exists()).toBe(false)
	})

	it('has no button for viewers', async () => {
		const { wrapper } = await mountDetail(withSeasons())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Shared', isPersonal: false, role: 'viewer', permissionEdit: false }]
		await flushPromises()

		expect(wrapper.find('.refresh-button').exists()).toBe(false)
	})

	it('updates the show in the language of the user', async () => {
		const { wrapper, store } = await mountDetail(withSeasons())
		const { useSettingsStore } = await import('@/stores/settings.js')
		useSettingsStore().defaultLanguage = 'de-DE'

		await wrapper.find('.refresh-button').trigger('click')
		await flushPromises()

		expect(store.refresh).toHaveBeenCalledWith(3, 'de-DE')
	})

	it('shows it is busy without taking the button away from keyboard users', async () => {
		const { wrapper, store } = await mountDetail(withSeasons())
		let finish
		store.refresh = vi.fn(() => new Promise((resolve) => { finish = resolve }))

		await wrapper.find('.refresh-button').trigger('click')
		const button = wrapper.find('.refresh-button')
		expect(button.attributes('aria-busy')).toBe('true')
		expect(button.attributes('aria-disabled')).toBe('true')
		expect(button.attributes('disabled')).toBeUndefined()

		finish({})
		await flushPromises()
		expect(wrapper.find('.refresh-button').attributes('aria-busy')).toBe('false')
		expect(wrapper.find('.refresh-button').attributes('aria-disabled')).toBeUndefined()
	})

	it('ignores a second click while an update runs', async () => {
		const { wrapper, store } = await mountDetail(withSeasons())
		store.refresh = vi.fn(() => new Promise(() => {}))

		await wrapper.find('.refresh-button').trigger('click')
		await wrapper.find('.refresh-button').trigger('click')

		expect(store.refresh).toHaveBeenCalledTimes(1)
	})

	it('says when the show was last synced with TMDB, falling back to when it was added', async () => {
		const { wrapper } = await mountDetail(withSeasons({ tmdbRefreshedAt: '2026-10-19 08:00:00' }))
		expect(wrapper.find('.refreshed-note').text()).toMatch(/^Last synced with TMDB: .*19.*2026/)

		const { wrapper: added } = await mountDetail(withSeasons())
		expect(added.find('.refreshed-note').text()).toMatch(/^Last synced with TMDB: .*1.*2026/)
	})

	it('puts the sync date at the bottom of the page, after the seasons', async () => {
		const { wrapper } = await mountDetail(withSeasons({ tmdbRefreshedAt: '2026-10-19 08:00:00' }))
		const info = wrapper.find('.series-info')

		expect(info.element.lastElementChild.classList.contains('refreshed-note')).toBe(true)
	})
})

describe('SeriesDetail seasons and episodes for assistive technology', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('makes the season title a real button inside the heading, with its state', async () => {
		const { wrapper } = await mountDetail(withSeasons())
		const toggles = wrapper.findAll('h3 button.season-toggle')

		expect(toggles).toHaveLength(2)
		expect(toggles[0].attributes('type')).toBe('button')
		// The first season starts expanded, the others collapsed.
		expect(toggles[0].attributes('aria-expanded')).toBe('true')
		expect(toggles[1].attributes('aria-expanded')).toBe('false')
		expect(toggles[0].attributes('aria-controls')).toBe('season-episodes-1')
		expect(wrapper.find('#season-episodes-1').exists()).toBe(true)
	})

	it('expands and collapses a season with the button', async () => {
		const { wrapper } = await mountDetail(withSeasons())
		const second = wrapper.findAll('.season-toggle')[1]

		await second.trigger('click')
		expect(second.attributes('aria-expanded')).toBe('true')
		await second.trigger('click')
		expect(second.attributes('aria-expanded')).toBe('false')
	})

	it('does not nest the season button in another button', async () => {
		const { wrapper } = await mountDetail(withSeasons())

		expect(wrapper.findAll('.season-toggle button')).toHaveLength(0)
		expect(wrapper.find('.season-header').text()).toContain('Mark season watched')
	})

	it('names the episode in the label of its checkbox', async () => {
		const { wrapper } = await mountDetail(withSeasons())
		const labels = wrapper.findAll('.episode-check .nc-switch').map((l) => l.attributes('data-aria-label'))

		expect(labels).toEqual(['S01E01 Pilot watched', 'S01E02 Episode 2 watched', 'S02E01 Return watched'])
	})
})

describe('SeriesDetail TMDB details', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('shows type, network and score with readable labels, vote count included as text', async () => {
		const { wrapper } = await mountDetail(show({
			firstAirYear: 2019,
			status: 'Ended',
			seriesType: 'Miniseries',
			networks: [{ name: 'HBO', logoPath: null }, { name: 'Sky', logoPath: null }],
			tmdbRating: 84,
			tmdbVoteCount: 1234,
			director: 'Jane Doe',
		}))

		const meta = wrapper.find('dl.series-meta')
		expect(meta.exists()).toBe(true)
		expect(meta.text()).toContain('Miniseries')
		expect(meta.text()).toContain('HBO')
		expect(meta.text()).toContain('Sky')
		expect(meta.text()).toContain('TMDB user score')
		expect(meta.text()).toContain('84 % (1234 votes)')
		expect(meta.text()).toContain('Jane Doe')
	})

	it('shows network logos with the network name as alternative text', async () => {
		const { wrapper } = await mountDetail(show({
			networks: [{ name: 'HBO', logoPath: '/hbo.png' }, { name: 'Sky', logoPath: null }],
		}))

		const logo = wrapper.find('.series-meta .network-logo img')
		expect(logo.attributes('alt')).toBe('HBO')
		expect(logo.attributes('src')).toBe('https://image.tmdb.org/t/p/w92/hbo.png')
		// A network without a logo stays readable as text.
		expect(wrapper.find('.series-meta .networks').text()).toContain('Sky')
		expect(wrapper.findAll('.series-meta .network-logo')).toHaveLength(1)
	})

	it('hides the score when nobody voted and omits unknown fields', async () => {
		const { wrapper } = await mountDetail(show({ tmdbRating: null, tmdbVoteCount: 0, seriesType: '' }))

		expect(wrapper.find('.series-meta').text()).not.toContain('TMDB user score')
		expect(wrapper.find('.series-meta').text()).not.toContain('Type')
	})

	it('shows the cast between overview and seasons', async () => {
		const { wrapper } = await mountDetail(show({
			overview: 'Plot',
			castData: [{ name: 'Phoebe', character: 'Fleabag' }],
		}))

		expect(wrapper.find('.series-cast li').text()).toContain('Phoebe')
	})

	it('has no axe violations', async () => {
		const { wrapper } = await mountDetail(show({
			firstAirYear: 2019,
			status: 'Ended',
			seriesType: 'Scripted',
			networks: [{ name: 'BBC', logoPath: '/bbc.png' }],
			tmdbRating: 90,
			tmdbVoteCount: 10,
			castData: [{ name: 'A', character: 'B' }],
			tmdbId: 77,
			createdAt: '2026-10-01 10:00:00',
		}), EXTRAS)
		await expectNoAxeViolations(wrapper)
	})
})

const EXTRAS = {
	trailer: { site: 'YouTube', key: 'abc123', name: 'Trailer', url: 'https://www.youtube.com/watch?v=abc123' },
	watch: {
		region: 'DE',
		link: 'https://www.themoviedb.org/tv/77/watch?locale=DE',
		stream: [{ id: 8, name: 'Netflix', logoPath: '/n.jpg' }],
		free: [],
		rent: [],
		buy: [],
	},
}

describe('SeriesDetail trailer and where to watch', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'viewer', permissionEdit: false }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('offers the trailer as an external link, also to people who cannot edit', async () => {
		const { wrapper } = await mountDetail(show({ tmdbId: 77 }), EXTRAS)

		const trailer = wrapper.find('.trailer-button')
		expect(trailer.attributes('href')).toBe('https://www.youtube.com/watch?v=abc123')
		expect(trailer.attributes('target')).toBe('_blank')
		expect(trailer.text()).toContain('Play trailer')
		expect(trailer.text()).toContain('(opens YouTube in a new tab)')
		expect(api.getTmdbExtras).toHaveBeenCalledWith('tv', '77', 'de-DE')
	})

	it('shows where to watch above the cast', async () => {
		const { wrapper } = await mountDetail(show({ tmdbId: 77, castData: [{ name: 'Phoebe' }] }), EXTRAS)

		expect(wrapper.find('.where-to-watch img').attributes('alt')).toBe('Netflix')
		const html = wrapper.find('.series-info').html()
		expect(html.indexOf('where-to-watch')).toBeLessThan(html.indexOf('cast-section'))
	})

	it('shows neither without trailer or offers data', async () => {
		const { wrapper } = await mountDetail(show({ tmdbId: 77 }))

		expect(wrapper.find('.trailer-button').exists()).toBe(false)
		expect(wrapper.find('.where-to-watch').exists()).toBe(false)
	})

	it('asks TMDB nothing for a show without a TMDB id', async () => {
		const { wrapper } = await mountDetail(show({ tmdbId: null }), EXTRAS)

		expect(api.getTmdbExtras).not.toHaveBeenCalled()
		expect(wrapper.find('.trailer-button').exists()).toBe(false)
	})

	it('stays quiet when TMDB cannot be reached', async () => {
		vi.spyOn(api, 'getTmdbExtras').mockRejectedValue(new Error('offline'))
		const store = useSeriesStore()
		store.fetchOne = vi.fn(async () => { store.currentSeries = show({ tmdbId: 77 }) })
		const wrapper = mount(SeriesDetail, {
			props: { id: '3' },
			global: { stubs: { Play: IconStub, Refresh: IconStub, Television: IconStub }, mocks: { t: (app, text) => text, $router: { push: vi.fn() } } },
		})
		await flushPromises()

		expect(wrapper.find('.series-detail').exists()).toBe(true)
		expect(wrapper.find('.trailer-button').exists()).toBe(false)
		expect(wrapper.find('.where-to-watch').exists()).toBe(false)
	})
})

describe('SeriesDetail route changes', () => {
	it('does not show or act on the previous show while another id is loading', async () => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
		const { wrapper, store } = await mountDetail(show({ id: 3, title: 'Andor' }))
		expect(wrapper.find('h2').exists()).toBe(true)

		let finish
		store.fetchOne.mockImplementation(() => new Promise((resolve) => { finish = resolve }))
		await wrapper.setProps({ id: '6' })

		expect(wrapper.text()).not.toContain('Andor')
		expect(wrapper.find('.series-titles').exists()).toBe(false)
		finish()
	})

	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	it('loads the other show when only the id changes (notification to notification)', async () => {
		const { wrapper, store } = await mountDetail(show({ id: 3, title: 'Andor' }))
		expect(store.fetchOne).toHaveBeenLastCalledWith('3')

		store.fetchOne.mockImplementation(async () => { store.currentSeries = show({ id: 6, title: 'Severance' }) })
		await wrapper.setProps({ id: '6' })
		await flushPromises()

		expect(store.fetchOne).toHaveBeenLastCalledWith('6')
		expect(wrapper.find('h2').text()).toContain('Severance')
	})
})

describe('SeriesDetail watched dates (#194)', () => {
	beforeEach(() => {
		setActivePinia(createPinia())
		const libraries = useLibrariesStore()
		libraries.libraries = [{ id: 1, name: 'Personal', isPersonal: true, role: 'owner', permissionEdit: true }]
		libraries.activeLibraryId = 1
		libraries.whenReady = vi.fn().mockResolvedValue()
	})

	function datedShow() {
		const series = withSeasons()
		series.seasons[0].episodes[0].watchedAt = '2019-05-04'
		return series
	}

	const dialogButton = (wrapper, label) => wrapper.findAll('.nc-dialog-actions .nc-button').find((b) => b.text() === label)

	it('shows the day a watched episode was watched, and only for watched ones', async () => {
		const { wrapper } = await mountDetail(datedShow())

		const rows = wrapper.findAll('.episode-row')
		expect(rows[0].find('.episode-watched-at').exists()).toBe(true)
		expect(rows[0].find('.episode-watched-at').text()).toContain('Watched')
		expect(rows[1].find('.episode-watched-at').exists()).toBe(false)
	})

	it('offers to change the day of watched episodes only', async () => {
		const { wrapper } = await mountDetail(datedShow())

		const rows = wrapper.findAll('.episode-row')
		expect(rows[0].find('.episode-date-edit').exists()).toBe(true)
		expect(rows[1].find('.episode-date-edit').exists()).toBe(false)
	})

	it('changes the day of one episode through the dialog', async () => {
		const { wrapper, store } = await mountDetail(datedShow())
		store.setEpisodeWatchedDate = vi.fn().mockResolvedValue({})
		store.markEpisodeWatched = vi.fn()

		await wrapper.find('.episode-date-edit').trigger('click')
		expect(wrapper.find('.nc-dialog h2').text()).toBe('Change watched date')
		expect(wrapper.find('.nc-dialog input').element.value).toBe('2019-05-04')

		await wrapper.find('.nc-dialog input').setValue('2020-01-02')
		await dialogButton(wrapper, 'Save').trigger('click')
		await flushPromises()

		// Editing the day replaces it on purpose; a plain mark would keep the existing one.
		expect(store.setEpisodeWatchedDate).toHaveBeenCalledWith('3', 11, '2020-01-02')
		expect(store.markEpisodeWatched).not.toHaveBeenCalled()
		expect(wrapper.find('.nc-dialog').exists()).toBe(false)
	})

	it('keeps the dialog and the typed day when the save fails', async () => {
		const { wrapper, store } = await mountDetail(datedShow())
		store.setEpisodeWatchedDate = vi.fn().mockResolvedValue(null)

		await wrapper.find('.episode-date-edit').trigger('click')
		await wrapper.find('.nc-dialog input').setValue('2020-01-02')
		await dialogButton(wrapper, 'Save').trigger('click')
		await flushPromises()

		expect(wrapper.find('.nc-dialog').exists()).toBe(true)
		expect(wrapper.find('.nc-dialog input').element.value).toBe('2020-01-02')
	})

	it('closes the dialog when the route moves to another show', async () => {
		const { wrapper, store } = await mountDetail(datedShow())
		store.markSeasonWatched = vi.fn().mockResolvedValue({})

		await wrapper.find('.season-header > .nc-button').trigger('click')
		expect(wrapper.find('.nc-dialog').exists()).toBe(true)

		await wrapper.setProps({ id: '4' })
		await flushPromises()

		expect(wrapper.find('.nc-dialog').exists()).toBe(false)
		expect(store.markSeasonWatched).not.toHaveBeenCalled()
	})

	it('asks for the day when marking a season watched, today by default', async () => {
		const { wrapper, store } = await mountDetail(datedShow())
		store.markSeasonWatched = vi.fn().mockResolvedValue({})

		await wrapper.find('.season-header > .nc-button').trigger('click')
		expect(wrapper.find('.nc-dialog h2').text()).toBe('Mark season watched')
		expect(wrapper.find('.nc-dialog input').element.value).toBe(todayLocal())
		expect(wrapper.find('.watched-date-hint').exists()).toBe(true)

		await wrapper.find('.nc-dialog input').setValue('2018-03-02')
		await dialogButton(wrapper, 'Mark as watched').trigger('click')
		await flushPromises()

		expect(store.markSeasonWatched).toHaveBeenCalledWith('3', 1, true, '2018-03-02')
	})

	it('asks for the day when marking the whole series watched', async () => {
		const { wrapper, store } = await mountDetail(datedShow())
		store.markSeriesWatched = vi.fn().mockResolvedValue({})

		await wrapper.findAll('.progress-actions .nc-button')[0].trigger('click')
		expect(wrapper.find('.nc-dialog h2').text()).toBe('Mark series watched')
		await dialogButton(wrapper, 'Mark as watched').trigger('click')
		await flushPromises()

		expect(store.markSeriesWatched).toHaveBeenCalledWith('3', true, todayLocal())
	})

	it('marks nothing when the dialog is cancelled', async () => {
		const { wrapper, store } = await mountDetail(datedShow())
		store.markSeasonWatched = vi.fn()

		await wrapper.find('.season-header > .nc-button').trigger('click')
		await dialogButton(wrapper, 'Cancel').trigger('click')

		expect(store.markSeasonWatched).not.toHaveBeenCalled()
		expect(wrapper.find('.nc-dialog').exists()).toBe(false)
	})

	it('has no axe violations with the date dialog open', async () => {
		const { wrapper } = await mountDetail(datedShow())
		await wrapper.find('.season-header > .nc-button').trigger('click')

		await expectNoAxeViolations(wrapper)
	})
})
