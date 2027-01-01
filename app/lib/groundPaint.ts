// What the ground is painted with, from the vector tiles: fields, woods, water, and the roads too far
// off for `road.ts`. In its colours by day; the shader gives them their light
import type { VectorTile } from '@mapbox/vector-tile'
import { cutAlong } from './cutAlong'

type XY = [number, number]
export interface Square { z: number; x: number; y: number }
/** The stretches of the course, 0..1 across the world */
export type Runs = XY[]

const PLAIN = '#a9b98c'
const LAND: [layer: string, classes: string[] | undefined, colour: string, alpha: number][] = [
  ['landuse', ['residential', 'commercial', 'retail', 'industrial', 'railway'], '#b3b1a2', 0.75],
  ['landcover', ['farmland'], '#c3c98b', 0.85],
  ['landcover', ['grass', 'wetland'], '#8fae74', 0.85],
  ['landcover', ['wood'], '#4a6f42', 0.9],
  ['landcover', ['sand'], '#d9cba0', 0.9],
  ['landcover', ['rock'], '#a19c90', 0.9],
  ['landcover', ['ice'], '#f1f6fa', 0.95],
  ['park', undefined, '#6fae68', 0.3],
  ['water', undefined, '#4a9bca', 1],
]
const STREAMS: Record<string, number> = { river: 7, canal: 5, stream: 2.4 }
/** Metres wide, as `roadPath.ts` has them, and no thinner than so many pixels */
const ROADS: [classes: string[], colour: string, metres: number, pixels: number][] = [
  [['path', 'track'], '#b3a78c', 1.8, 0],
  [['rail', 'transit'], '#7b838a', 3, 0],
  [['minor', 'service'], '#7f838d', 3.6, 0],
  [['secondary', 'tertiary'], '#858993', 6, 0.5],
  [['primary', 'trunk'], '#8b8d96', 7.6, 0.8],
  [['motorway'], '#a79a94', 13, 1.1],
]
const OURS = new Set(ROADS.filter(([c]) => c[0] !== 'rail' && c[0] !== 'motorway').flatMap(([c]) => c))
const REACH_M = 10

/** Paints the square `q` of a tile `of` that holds it, over a canvas of `size` pixels; `metres` is the square's width */
export function paint(ctx: OffscreenCanvasRenderingContext2D, tile: VectorTile | undefined, of: Square, q: Square, size: number, metres: number, course: Runs) {
  const zoom = 2 ** (q.z - of.z)
  const corner: XY = [q.x - of.x * zoom, q.y - of.y * zoom]
  ctx.fillStyle = PLAIN
  ctx.fillRect(0, 0, size, size)
  if (!tile) return
  const lines = (layer: string, f: number): XY[][] => {
    const l = tile.layers[layer]!
    const k = zoom / l.extent
    return l.feature(f).loadGeometry().map((line) => line.map((p): XY => [(p.x * k - corner[0]) * size, (p.y * k - corner[1]) * size]))
  }
  const trace = (line: XY[]) => line.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)))
  /** Its features by class, each shape once */
  const sorted = (layer: string) => {
    const out = new Map<string, number[]>()
    const l = tile.layers[layer]
    for (let i = 0; i < (l?.length ?? 0); i++) {
      const p = l!.feature(i).properties
      if (p.brunnel === 'tunnel') continue
      const c = String(p.class)
      out.set(c, [...(out.get(c) ?? []), i])
    }
    return out
  }

  const known = new Map<string, Map<string, number[]>>()
  const of_ = (layer: string) => known.get(layer) ?? known.set(layer, sorted(layer)).get(layer)!
  for (const [layer, classes, colour, alpha] of LAND) {
    ctx.globalAlpha = alpha
    ctx.fillStyle = colour
    for (const c of classes ?? of_(layer).keys()) {
      for (const i of of_(layer).get(c) ?? []) {
        if (tile.layers[layer]!.feature(i).type !== 3) continue
        ctx.beginPath()
        lines(layer, i).forEach(trace)
        ctx.fill('evenodd')
      }
    }
  }
  ctx.globalAlpha = 1
  ctx.lineCap = ctx.lineJoin = 'round'
  const perMetre = size / metres
  ctx.strokeStyle = '#5aaad6'
  for (const [c, wide] of Object.entries(STREAMS)) {
    ctx.lineWidth = Math.max(0.4, wide * perMetre)
    ctx.beginPath()
    for (const i of of_('waterway').get(c) ?? []) lines('waterway', i).forEach(trace)
    ctx.stroke()
  }

  const n = 2 ** q.z
  const runs: XY[][] = []
  let run: XY[] | undefined
  for (const [wx, wy] of course) {
    const p: XY = [wx * n - q.x, wy * n - q.y]
    if (p.some((v) => v < -0.1 || v > 1.1)) run = undefined
    else {
      if (!run) runs.push((run = []))
      run.push([p[0] * size, p[1] * size])
    }
  }
  const reach = REACH_M * perMetre + 1
  for (const [classes, colour, wide, least] of ROADS) {
    const width = Math.max(least, wide * perMetre)
    if (width < 0.15) continue
    ctx.strokeStyle = colour
    ctx.lineWidth = width
    ctx.beginPath()
    for (const c of classes) {
      for (const i of of_('transportation').get(c) ?? []) {
        if (tile.layers.transportation!.feature(i).type !== 2) continue
        for (const line of lines('transportation', i)) {
          // Much of a big tile lies outside a small square of it
          if ([0, 1].some((k) => line.every((p) => p[k]! < -20) || line.every((p) => p[k]! > size + 20))) continue
          if (runs.length && OURS.has(c)) cutAlong(line, runs, reach).forEach(trace)
          else trace(line)
        }
      }
    }
    ctx.stroke()
  }
}

export interface Name { text: string; at: [lng: number, lat: number]; peak: boolean; rank: number }

/** Peaks and places to write over the land */
export function namesIn(tile: VectorTile | undefined, { z, x, y }: Square): Name[] {
  const out: Name[] = []
  for (const layer of ['mountain_peak', 'place']) {
    const l = tile?.layers[layer]
    for (let i = 0; i < (l?.length ?? 0); i++) {
      const f = l!.feature(i)
      const name = f.properties['name:ja'] ?? f.properties.name
      const p = f.loadGeometry()[0]?.[0]
      const peak = layer === 'mountain_peak'
      // Each belongs to one tile only
      if (!name || !p || p.x < 0 || p.y < 0 || p.x >= l!.extent || p.y >= l!.extent) continue
      if (peak ? f.properties.ele === undefined : !['city', 'town', 'village', 'suburb'].includes(String(f.properties.class))) continue
      const at: Name['at'] = [((x + p.x / l!.extent) / 2 ** z) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + p.y / l!.extent)) / 2 ** z))) * 180) / Math.PI]
      out.push({ text: peak ? `▲ ${name} ${f.properties.ele}m` : String(name), at, peak, rank: Number(f.properties.rank ?? 99) })
    }
  }
  return out
}
