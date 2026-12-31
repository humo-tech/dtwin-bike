// Roads between the waypoints. BRouter knows about bridges and tunnels (it returns the OSM tags)
// but turns some points down; OSRM's bike profile takes over when it does.
import { cumulative, type LngLat } from './geo'
import type { Span } from './course'

export interface Routed {
  line: LngLat[]
  spans: Span[]
}

const key = (lng: number, lat: number) => `${Math.round(lng * 1e6)},${Math.round(lat * 1e6)}`

interface BRouterJson {
  features: { geometry: { coordinates: number[][] }; properties: { messages: string[][] } }[]
}

/** Spans from BRouter's messages: each row's tags cover the road up to its point */
export function parseBRouter(json: BRouterJson): Routed {
  const { geometry, properties } = json.features[0]!
  const line = geometry.coordinates.map((c) => [c[0]!, c[1]!] as LngLat)
  const cum = cumulative(line)
  const [head, ...rows] = properties.messages
  const lng = head!.indexOf('Longitude')
  const lat = head!.indexOf('Latitude')
  const tags = head!.indexOf('WayTags')
  const spans: Span[] = []
  let from = 0
  for (const row of rows) {
    const k = key(Number(row[lng]) / 1e6, Number(row[lat]) / 1e6)
    let to = from
    while (to < line.length && key(...line[to]!) !== k) to++
    if (to === line.length) continue
    if (/\b(bridge|tunnel)=(?!no\b)/.test(row[tags]!)) {
      const last = spans.at(-1)
      if (last && last[1] === cum[from]) last[1] = cum[to]!
      else spans.push([cum[from]!, cum[to]!])
    }
    from = to
  }
  return { line, spans }
}

async function brouter(points: LngLat[], signal?: AbortSignal): Promise<Routed> {
  const lonlats = points.map((p) => p.map((v) => v.toFixed(6)).join(',')).join('%7C')
  const res = await fetch(`https://brouter.de/brouter?lonlats=${lonlats}&profile=fastbike&alternativeidx=0&format=geojson`, { signal })
  if (!res.ok) throw new Error(await res.text())
  return parseBRouter(await res.json())
}

async function osrm(points: LngLat[], signal?: AbortSignal): Promise<Routed> {
  const coords = points.map((p) => p.map((v) => v.toFixed(6)).join(',')).join(';')
  const res = await fetch(`https://routing.openstreetmap.de/routed-bike/route/v1/driving/${coords}?overview=full&geometries=geojson`, { signal })
  if (!res.ok) throw new Error('ここを通る道が見つかりません')
  const json = await res.json()
  return { line: json.routes[0].geometry.coordinates, spans: [] }
}

export async function findRoute(points: LngLat[], signal?: AbortSignal): Promise<Routed> {
  try {
    return await brouter(points, signal)
  } catch (e) {
    if (signal?.aborted) throw e
    return osrm(points, signal)
  }
}
