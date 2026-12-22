import { createRouter, createWebHashHistory } from 'vue-router'
import AddMovie from './views/AddMovie.vue'
import AddSeries from './views/AddSeries.vue'
import AddToWatchlist from './views/AddToWatchlist.vue'
import Dashboard from './views/Dashboard.vue'
import EditMovie from './views/EditMovie.vue'
import EditSeries from './views/EditSeries.vue'
import ImportList from './views/ImportList.vue'
import Libraries from './views/Libraries.vue'
import MovieDetail from './views/MovieDetail.vue'
import MovieList from './views/MovieList.vue'
import Quiz from './views/Quiz.vue'
import SeriesDetail from './views/SeriesDetail.vue'
import SeriesList from './views/SeriesList.vue'
import Settings from './views/Settings.vue'
import Watchlist from './views/Watchlist.vue'
import { resolveLibraryQuery } from './utils/libraryLink.js'
import { removeSearchMarker } from './utils/searchLink.js'

const routes = [
	{
		path: '/',
		name: 'dashboard',
		component: Dashboard,
	},
	{
		path: '/movies',
		name: 'movies',
		component: MovieList,
	},
	{
		path: '/movies/add',
		name: 'add-movie',
		component: AddMovie,
	},
	{
		path: '/movies/:id',
		name: 'movie-detail',
		component: MovieDetail,
		props: true,
	},
	{
		path: '/movies/:id/edit',
		name: 'edit-movie',
		component: EditMovie,
		props: true,
	},
	{
		path: '/tv',
		name: 'series',
		component: SeriesList,
	},
	{
		path: '/tv/add',
		name: 'add-series',
		component: AddSeries,
	},
	{
		path: '/tv/:id',
		name: 'series-detail',
		component: SeriesDetail,
		props: true,
	},
	{
		path: '/tv/:id/edit',
		name: 'edit-series',
		component: EditSeries,
		props: true,
	},
	{
		path: '/watchlist',
		name: 'watchlist',
		component: Watchlist,
	},
	{
		path: '/watchlist/add',
		name: 'add-to-watchlist',
		component: AddToWatchlist,
	},
	{
		path: '/import',
		name: 'import-list',
		component: ImportList,
	},
	{
		path: '/quiz',
		name: 'quiz',
		component: Quiz,
	},
	{
		path: '/settings',
		name: 'settings',
		component: Settings,
	},
	{
		path: '/libraries',
		name: 'libraries',
		component: Libraries,
	},
]

// Links from Nextcloud's search carry a marker that must not stay in the address.
removeSearchMarker()

const router = createRouter({
	history: createWebHashHistory('/apps/moviedb/'),
	routes,
})

router.beforeEach(resolveLibraryQuery)

export default router
