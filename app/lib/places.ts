// Places by name, from OpenStreetMap, through Photon. Its public server is for occasional use:
// it's asked once per search the rider sends off, never while they type
import { distance, type LngLat } from './geo'

export interface Place {
  name: string
  /** What it lies in, largest first */
  where: string
  at: LngLat
  /** West, south, east, north: of towns, lakes and the like */
  extent?: [number, number, number, number]
}

interface Feature {
  geometry: { coordinates: LngLat }
  properties: { name?: string; state?: string; county?: string; city?: string; district?: string; street?: string; extent?: [number, number, number, number] }
}

export function readPlaces(found: { features?: Feature[] }): Place[] {
  const out: Place[] = []
  for (const { geometry, properties: p } of found.features ?? []) {
    const name = p.name ?? p.street
    if (!name) continue
    const where = [...new Set([p.state, p.county, p.city, p.district])].filter((w) => w && w !== name).join(' ')
    const at = geometry.coordinates
    // A station, its stop and its building come as one each; and so do car parks with a wide space
    const plain = (s: string) => s.normalize('NFKC').replace(/\s/g, '')
    if (out.some((o) => plain(o.name) === plain(name) && distance(o.at, at) < 400)) continue
    const e = p.extent
    out.push({ name, where, at, extent: e && [Math.min(e[0], e[2]), Math.min(e[1], e[3]), Math.max(e[0], e[2]), Math.max(e[1], e[3])] })
  }
  return out
}

/** Places called that, the ones nearer `near` first. Only roughly where that is goes out: to some 10 km */
export async function findPlaces(name: string, near: LngLat, signal?: AbortSignal): Promise<Place[]> {
  const query = new URLSearchParams({ q: name, limit: '10', lang: 'default', lon: near[0].toFixed(1), lat: near[1].toFixed(1), zoom: '9' })
  const res = await fetch(`https://photon.komoot.io/api/?${query}`, { signal })
  if (!res.ok) throw new Error(res.status === 429 ? '検索サービスが混み合っています。少し待ってからお試しください' : `検索できません (${res.status})`)
  return readPlaces(await res.json()).slice(0, 7)
}
