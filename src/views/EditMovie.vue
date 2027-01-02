<template>
	<div class="edit-movie">
		<div class="page-header">
			<h2>{{ t('moviedb', 'Edit Movie') }}</h2>
		</div>

		<div v-if="loading" class="loading">
			<NcLoadingIcon :size="44" />
		</div>

		<div v-else-if="movie" class="movie-form-section">
			<MovieForm
				:movie="formData"
				:platforms="platforms"
				:saving="saving"
				editMode
				@submit="saveMovie"
				@cancel="$router.back()">
				<template #note>
					<div role="alert">
						<NcNoteCard v-if="conflict" type="warning">
							{{ t('moviedb', 'The viewings of this movie changed while you were editing, so nothing has been saved yet. Update again to save your rating, date and notes as a new viewing.') }}
						</NcNoteCard>
					</div>
				</template>
			</MovieForm>
		</div>
	</div>
</template>

<script>
import { NcLoadingIcon, NcNoteCard } from '@nextcloud/vue'
import MovieForm from '../components/MovieForm.vue'
import { useLibrariesStore } from '../stores/libraries.js'
import { useMoviesStore } from '../stores/movies.js'
import { usePlatformsStore } from '../stores/platforms.js'

/** Form fields that belong to a viewing, not to the movie */
const VIEWING_FIELDS = ['rating', 'review', 'dateWatched', 'platformId', 'languageWatched']

/** What is edited (the library, the viewing shown), and the favourite, which the store compares itself */
const ALWAYS_SENT = ['libraryId', 'latestWatchId', 'isFavorite']

export default {
	name: 'EditMovie',
	components: {
		NcLoadingIcon,
		NcNoteCard,
		MovieForm,
	},

	props: {
		id: {
			type: [String, Number],
			required: true,
		},
	},

	setup() {
		const moviesStore = useMoviesStore()
		const platformsStore = usePlatformsStore()
		const librariesStore = useLibrariesStore()
		return { moviesStore, platformsStore, librariesStore }
	},

	data() {
		return {
			formData: null,
			saving: false,
			/** The server refused to overwrite a viewing this form does not show */
			conflict: false,
		}
	},

	computed: {
		movie() {
			return this.moviesStore.currentMovie
		},

		loading() {
			return this.moviesStore.loading
		},

		platforms() {
			return this.platformsStore.platforms
		},
	},

	watch: {
		movie: {
			immediate: true,
			handler(movie) {
				if (movie) {
					this.formData = { ...movie }
				}
			},
		},
	},

	created() {
		this.loadMovie()
	},

	methods: {
		async loadMovie() {
			// The active library id is only known once the libraries are loaded; without it
			// a direct load of this page would ask the personal library.
			await this.librariesStore.whenReady()
			await this.moviesStore.fetchOne(this.id)
		},

		async saveMovie(movieData) {
			this.saving = true
			const data = { ...movieData }
			const edited = (field) => (data[field] || null) !== (this.formData[field] || null)
			// After a conflict all entries are logged as a new viewing, instead of changing one
			// the form does not show
			const newViewing = this.conflict && VIEWING_FIELDS.some(edited)
			// Only send what was edited: the rest may have changed elsewhere meanwhile
			Object.keys(data)
				.filter((field) => !ALWAYS_SENT.includes(field) && !(newViewing && VIEWING_FIELDS.includes(field)) && !edited(field))
				.forEach((field) => delete data[field])
			if (newViewing) { data.newViewing = true }
			const movie = await this.moviesStore.update(this.id, data, { onConflict: () => { this.conflict = true } })
			if (movie) {
				this.$router.push({ name: 'movie-detail', params: { id: this.id } })
			}
			this.saving = false
		},
	},
}
</script>

<style lang="scss" scoped>
.edit-movie {
    padding: 20px;
    max-width: 900px;
    margin: 0 auto;
}

.page-header {
    margin-bottom: 20px;

    h2 {
        margin: 0;
        font-size: 24px;
    }
}

.loading {
    display: flex;
    justify-content: center;
    padding: 40px;
}

.movie-form-section {
    background: var(--color-background-dark);
    border-radius: 8px;
    padding: 20px;
}
</style>
