// A list of saved things where deleting asks nothing: what's gone stays in its place for a
// while, and can be put back. The store is changed at once, so leaving the page undoes nothing
import { shallowReactive, shallowRef } from 'vue'

export const UNDO_MS = 10_000

interface Store<T> {
  all: () => Promise<T[]>
  put: (v: T) => Promise<unknown>
  remove: (id: string) => Promise<unknown>
  newest: (v: T) => number
}

export function shelf<T extends { id: string }>(store: Store<T>) {
  const items = shallowRef<T[]>([])
  /** What's deleted but still shown, with the timer that ends that */
  const gone = shallowReactive(new Map<string, ReturnType<typeof setTimeout>>())

  const load = async () => {
    const all = await store.all()
    const shown = items.value.filter((v) => gone.has(v.id) && !all.some((a) => a.id === v.id))
    items.value = [...all, ...shown].sort((a, b) => store.newest(b) - store.newest(a))
  }
  const fade = (id: string) => {
    clearTimeout(gone.get(id))
    gone.set(id, setTimeout(() => {
      gone.delete(id)
      items.value = items.value.filter((o) => o.id !== id)
    }, UNDO_MS))
  }
  const remove = async (v: T) => {
    if (gone.has(v.id)) return
    await store.remove(v.id)
    fade(v.id)
  }
  const restore = async (v: T) => {
    const timer = gone.get(v.id)
    if (timer === undefined) return
    clearTimeout(timer)
    try {
      await store.put(v)
    } catch (e) {
      // Still there to try again
      fade(v.id)
      throw e
    }
    gone.delete(v.id)
  }
  return { items, gone, load, remove, restore }
}
