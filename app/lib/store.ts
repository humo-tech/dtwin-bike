// Routes and rides, kept in this browser (IndexedDB)
import type { Course } from './course'
import type { Sample } from './fit'
import type { LngLat } from './geo'

export interface SavedRoute {
  id: string
  name: string
  createdAt: number
  /** Empty for imported tracks, which are ridden as they are */
  waypoints: LngLat[]
  course: Course
}
export interface SavedRide {
  id: string
  routeId: string
  name: string
  startedAt: number
  climb: number
  samples: Sample[]
  /** Made out of the ride's own track, once it was needed to play it over */
  course?: Course
  /** Played over on the route, though there is `course` too */
  planned?: boolean
}

const promised = <T>(r: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    r.onsuccess = () => resolve(r.result)
    r.onerror = () => reject(r.error)
  })

let opened: Promise<IDBDatabase> | undefined
function db() {
  opened ??= (() => {
    const r = indexedDB.open('dtwin-bike', 1)
    r.onupgradeneeded = () => {
      r.result.createObjectStore('routes', { keyPath: 'id' })
      r.result.createObjectStore('rides', { keyPath: 'id' })
    }
    return promised(r)
  })()
  return opened
}

function collection<T extends { id: string }>(name: 'routes' | 'rides', newest: (v: T) => number) {
  const store = async () => (await db()).transaction(name, 'readonly').objectStore(name)
  /** Done once committed: a request that succeeded can still be lost if the page goes away */
  const write = async (change: (s: IDBObjectStore) => void) => {
    const tx = (await db()).transaction(name, 'readwrite', { durability: 'strict' })
    const committed = new Promise<void>((resolve, reject) => {
      tx.oncomplete = () => resolve()
      tx.onabort = () => reject(tx.error)
    })
    change(tx.objectStore(name))
    return committed
  }
  return {
    newest,
    all: async () => ((await promised((await store()).getAll())) as T[]).sort((a, b) => newest(b) - newest(a)),
    get: async (id: string) => (await promised((await store()).get(id))) as T | undefined,
    put: (v: T) => write((s) => s.put(v)),
    remove: (id: string) => write((s) => s.delete(id)),
  }
}

export const routes = collection<SavedRoute>('routes', (r) => r.createdAt)
export const rides = collection<SavedRide>('rides', (r) => r.startedAt)
