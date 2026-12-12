import { computed, reactive } from 'vue'

/**
 * The titles ticked in the TMDB search (#138). One shared selection, so it
 * survives new searches, switching between Movies and TV Shows and the trip into
 * a single title's form and back. The add pages empty it when they are left.
 */
const selected = reactive(new Map())

const keyOf = (mediaType, id) => `${mediaType}:${id}`

/**
 *
 */
export function useSearchSelection() {
	return {
		items: computed(() => [...selected.values()]),
		count: computed(() => selected.size),
		has: (mediaType, id) => selected.has(keyOf(mediaType, id)),
		toggle(mediaType, item) {
			const key = keyOf(mediaType, item.id)
			if (selected.has(key)) {
				selected.delete(key)
			} else {
				selected.set(key, { mediaType, item })
			}
		},

		remove: (mediaType, id) => selected.delete(keyOf(mediaType, id)),
		clear: () => selected.clear(),
	}
}
