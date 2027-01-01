// The map's tiles for a ride, without the roads the course runs along: those are drawn by
// `road.ts`, not always at the ground's height, and the map's own would show beside them
import { VectorTile, type VectorTileFeature } from '@mapbox/vector-tile'
import Point from '@mapbox/point-geometry'
import { fromVectorTileJs } from '@maplibre/vt-pbf'
import { PbfReader } from 'pbf'
import type { Course } from './course'
import { breathe, tileJson } from './tiles'

type XY = [number, number]
type Feature = Pick<VectorTileFeature, 'type' | 'properties' | 'id' | 'extent' | 'loadGeometry'>
const REACH_M = 10
/** Below this a tile is only ever seen far off, and holds too much of the course */
const LEAST_Z = 11
const KEPT = ['motorway', 'rail', 'transit', 'ferry', 'aerialway']

function near(p: XY, along: [XY, XY][], reach: number): boolean {
  for (const [a, b] of along) {
    if (Math.min(a[0], b[0]) - reach > p[0] || Math.max(a[0], b[0]) + reach < p[0] || Math.min(a[1], b[1]) - reach > p[1] || Math.max(a[1], b[1]) + reach < p[1]) continue
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    if (Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) < reach) return true
  }
  return false
}

/** The parts of a line further than `reach` from any of `runs` */
export function cutAlong(line: XY[], runs: XY[][], reach: number): XY[][] {
  // Most roads in a tile are nowhere near the course: only what's by this one is looked at point by point
  const xs = line.map((p) => p[0])
  const ys = line.map((p) => p[1])
  const box = [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach] as const
  const along: [XY, XY][] = []
  for (const r of runs) {
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1]!, r[i]!]
      if (Math.max(a[0], b[0]) >= box[0] && Math.max(a[1], b[1]) >= box[1] && Math.min(a[0], b[0]) <= box[2] && Math.min(a[1], b[1]) <= box[3]) along.push([a, b])
    }
  }
  if (!along.length) return line.length > 1 ? [line] : []
  const out: XY[][] = []
  let part: XY[] | undefined
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (reach / 2)))
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const p: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
      if (near(p, along, reach)) {
        part = undefined
        continue
      }
      if (!part) out.push((part = [p]))
      // Along a straight, only its ends are kept
      else if (part.length > 1 && k > 1) part[part.length - 1] = p
      else part.push(p)
    }
  }
  return out.filter((l) => l.length > 1)
}

/** A tile with one layer exchanged. It is its layers one after another, so the rest go over as they are:
 * in a city, writing them all anew would hold up a frame */
export function exchange(tile: Uint8Array, name: string, layer: Uint8Array): Uint8Array<ArrayBuffer> {
  const kept: Uint8Array[] = []
  const pbf = new PbfReader(tile)
  while (pbf.pos < pbf.length) {
    const from = pbf.pos
    const tag = pbf.readVarint()
    let called: string | undefined
    if (tag >> 3 === 3) {
      const end = pbf.readVarint() + pbf.pos
      while (pbf.pos < end && called === undefined) {
        const field = pbf.readVarint()
        if (field >> 3 === 1) called = pbf.readString()
        else pbf.skip(field)
      }
      pbf.pos = end
    } else pbf.skip(tag)
    if (called !== name) kept.push(tile.subarray(from, pbf.pos))
  }
  const parts = [...kept, layer]
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) {
    out.set(p, at)
    at += p.length
  }
  return out
}

/** Loads the map's tiles, for MapLibre's `addProtocol`: `along://planet`, then `along://z/x/y` */
export function tilesAlong(c: Course) {
  const world = c.points.map(([lng, lat]): XY => [(lng + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2])
  const cos = Math.cos((c.points[0]![1] * Math.PI) / 180)

  return async ({ url }: { url: string }, { signal }: AbortController): Promise<{ data: object | ArrayBuffer }> => {
    const json = await tileJson()
    if (url === 'along://planet') return { data: { ...json, tiles: ['along://{z}/{x}/{y}'] } }
    const [z, x, y] = url.slice('along://'.length).split('/').map(Number) as [number, number, number]
    const res = await fetch(json.tiles[0]!.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)), { signal })
    if (!res.ok) throw new Error(`Tile ${z}/${x}/${y}: ${res.status}`)
    const data = await res.arrayBuffer()
    if (z < LEAST_Z || !data.byteLength) return { data }

    const n = 2 ** z
    // The stretches of the course in and round this tile, 0..1 across it
    const runs: XY[][] = []
    let run: XY[] | undefined
    for (const [wx, wy] of world) {
      const p: XY = [wx * n - x, wy * n - y]
      if (p[0] < -0.1 || p[1] < -0.1 || p[0] > 1.1 || p[1] > 1.1) run = undefined
      else if (run) run.push(p)
      else runs.push((run = [p]))
    }
    if (!runs.length) return { data }
    const tile = new VectorTile(new PbfReader(new Uint8Array(data)))
    const roads = tile.layers.transportation
    if (!roads) return { data }
    const { extent } = roads
    const unit = (40_075_017 * cos) / n / extent
    // Lines are drawn more loosely in the tiles of the lower zooms
    const reach = REACH_M / unit + 3
    const local = runs.map((r) => r.map((p): XY => [p[0] * extent, p[1] * extent]))
    const features = Array.from({ length: roads.length }, (_, i): Feature => roads.feature(i)).flatMap((f): Feature[] => {
      if (f.type !== 2 || KEPT.includes(String(f.properties.class))) return [f]
      const lines = f.loadGeometry().flatMap((l) => cutAlong(l.map((p): XY => [p.x, p.y]), local, reach))
      if (!lines.length) return []
      const cut = lines.map((l) => l.map((p) => new Point(Math.round(p[0]), Math.round(p[1]))))
      return [{ type: f.type, properties: f.properties, id: f.id, extent, loadGeometry: () => cut }]
    })
    await breathe()
    const layers = { transportation: { version: roads.version, name: roads.name, extent, length: features.length, feature: (i: number) => features[i]! } }
    return { data: exchange(new Uint8Array(data), 'transportation', fromVectorTileJs({ layers })).buffer }
  }
}
