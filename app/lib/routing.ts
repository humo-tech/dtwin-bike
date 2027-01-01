// Roads between the waypoints, carriageways first. BRouter's moped profile keeps to roads for
// vehicles, off motorways and motorroads; the bicycle profiles take footways and station squares,
// so they're only for where the moped can't get through
import type { LngLat } from './geo'
import { ontoRoad } from './streets'

export interface Routed {
  line: LngLat[]
  /** All on roads for vehicles */
  onRoads: boolean
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function brouter(profile: string, points: LngLat[], signal?: AbortSignal): Promise<LngLat[]> {
  const lonlats = points.map((p) => p.map((v) => v.toFixed(6)).join(',')).join('%7C')
  for (let attempt = 0; ; attempt++) {
    const res = await fetch(`https://brouter.de/brouter?lonlats=${lonlats}&profile=${profile}&alternativeidx=0&format=geojson`, { signal })
    const text = await res.text()
    if (res.ok && text.startsWith('{')) return JSON.parse(text).features[0].geometry.coordinates.map((c: number[]) => [c[0], c[1]])
    // The public server drops requests when it's busy; anything else is an answer
    if (!/watchdog/.test(text) || attempt === 2) throw new Error(text.slice(0, 200))
    await wait(700 * (attempt + 1))
    signal?.throwIfAborted()
  }
}

/** On roads for vehicles or not at all */
export const findRoad = (points: LngLat[], signal?: AbortSignal) => brouter('moped', points, signal)

async function osrm(points: LngLat[], signal?: AbortSignal): Promise<LngLat[]> {
  const coords = points.map((p) => p.map((v) => v.toFixed(6)).join(',')).join(';')
  const res = await fetch(`https://routing.openstreetmap.de/routed-bike/route/v1/driving/${coords}?overview=full&geometries=geojson`, { signal })
  if (!res.ok) throw new Error('ここを通る道が見つかりません')
  const json = await res.json()
  return json.routes[0].geometry.coordinates
}

export async function findRoute(points: LngLat[], signal?: AbortSignal): Promise<Routed> {
  const ways = [
    { onRoads: true, find: () => brouter('moped', points, signal) },
    // A point in a station forecourt or a park sticks to some lane that leads nowhere
    { onRoads: true, find: async () => brouter('moped', await Promise.all(points.map(ontoRoad)), signal) },
    { onRoads: false, find: () => brouter('fastbike', points, signal) },
    { onRoads: false, find: () => osrm(points, signal) },
  ]
  let failure: unknown
  for (const { onRoads, find } of ways) {
    try {
      return { line: await find(), onRoads }
    } catch (e) {
      if (signal?.aborted) throw e
      failure = e
    }
  }
  throw failure
}
