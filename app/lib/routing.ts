// Roads between the waypoints: BRouter, or where it turns the points down, OSRM's bike profile
import type { LngLat } from './geo'

async function brouter(points: LngLat[], signal?: AbortSignal): Promise<LngLat[]> {
  const lonlats = points.map((p) => p.map((v) => v.toFixed(6)).join(',')).join('%7C')
  const res = await fetch(`https://brouter.de/brouter?lonlats=${lonlats}&profile=fastbike&alternativeidx=0&format=geojson`, { signal })
  if (!res.ok) throw new Error(await res.text())
  const json = await res.json()
  return json.features[0].geometry.coordinates.map((c: number[]) => [c[0], c[1]])
}

async function osrm(points: LngLat[], signal?: AbortSignal): Promise<LngLat[]> {
  const coords = points.map((p) => p.map((v) => v.toFixed(6)).join(',')).join(';')
  const res = await fetch(`https://routing.openstreetmap.de/routed-bike/route/v1/driving/${coords}?overview=full&geometries=geojson`, { signal })
  if (!res.ok) throw new Error('ここを通る道が見つかりません')
  const json = await res.json()
  return json.routes[0].geometry.coordinates
}

export async function findRoute(points: LngLat[], signal?: AbortSignal): Promise<LngLat[]> {
  try {
    return await brouter(points, signal)
  } catch (e) {
    if (signal?.aborted) throw e
    return osrm(points, signal)
  }
}
