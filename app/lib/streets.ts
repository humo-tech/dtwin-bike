// The streets under a course, from the vector tiles: what kind of road it's on, and where it's in
// a tunnel or on a bridge (the routers don't say)
import type { Course, Span } from './course'
import { makeLine, type Line, type XY } from './crossroads'
import { direction, offset, type LngLat } from './geo'
import { profileOf, type Profile } from './roadPath'
import { N, vectorTile } from './tiles'

const LAT_M = 111_195
const REACH = 12

export interface Street {
  a: [number, number]
  b: [number, number]
  profile: Profile
  /** OpenMapTiles' class */
  cls: string
  brunnel?: 'tunnel' | 'bridge'
  /** Metres this street is held to be further off than it is */
  doubt: number
  bounds: [number, number, number, number]
}

export const localTo = (anchor: LngLat) => {
  const lngM = LAT_M * Math.cos((anchor[1] * Math.PI) / 180)
  return (p: LngLat): [number, number] => [(p[0] - anchor[0]) * lngM, (p[1] - anchor[1]) * LAT_M]
}

interface Way extends Line {
  cls: string
}

/** The lines of the streets within `margin` metres of the box round these points */
export async function linesAround(points: LngLat[], toLocal: (p: LngLat) => XY, margin: number): Promise<Way[]> {
  const spread = margin > 20 ? points.flatMap((p) => [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([e, n]) => offset(p, e! * margin, n! * margin))) : points
  const keys = new Set(
    spread.map(([lng, lat]) => `${Math.floor(((lng + 180) / 360) * N)}/${Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N)}`),
  )
  const local = points.map(toLocal)
  const box = [0, 1].map((k) => [Math.min(...local.map((p) => p[k]!)) - margin, Math.max(...local.map((p) => p[k]!)) + margin] as const)
  const out: Way[] = []
  for (const key of keys) {
    const [x, y] = key.split('/').map(Number) as [number, number]
    const layer = (await vectorTile(x, y)).layers.transportation
    if (!layer) continue
    const lngLat = (px: number, py: number): LngLat => [
      ((x + px / layer.extent) / N) * 360 - 180,
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / layer.extent)) / N))) * 180) / Math.PI,
    ]
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      const cls = String(f.properties.class)
      const known = f.type === 2 ? profileOf(cls, String(f.properties.subclass ?? ''), String(f.properties.surface ?? '')) : undefined
      if (!known) continue
      // One half of a divided road: lanes to mark off, but nobody coming the other way
      const profile: Profile = known.kind === 'main' && f.properties.oneway ? { ...known, kind: 'street' } : known
      const brunnel = f.properties.brunnel === 'tunnel' || f.properties.brunnel === 'bridge' ? f.properties.brunnel : undefined
      for (const line of f.loadGeometry()) {
        for (const part of clip(line, layer.extent)) {
          const way = makeLine(part.map((p) => toLocal(lngLat(p[0], p[1]))), profile, brunnel)
          const { bounds } = way
          if (bounds[2] < box[0]![0] || bounds[0] > box[0]![1] || bounds[3] < box[1]![0] || bounds[1] > box[1]![1]) continue
          out.push({ ...way, cls })
        }
      }
    }
  }
  return out
}

/** The parts of a line in its own tile: past the edge, the next tile has it too */
export function clip(line: { x: number; y: number }[], extent: number): XY[][] {
  const out: XY[][] = []
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    let from = 0
    let to = 1
    for (const k of ['x', 'y'] as const) {
      const d = b[k] - a[k]
      if (d === 0) {
        if (a[k] < 0 || a[k] > extent) to = -1
        continue
      }
      const [p, q] = [-a[k] / d, (extent - a[k]) / d]
      from = Math.max(from, Math.min(p, q))
      to = Math.min(to, Math.max(p, q))
    }
    if (from >= to) continue
    const at = (t: number): XY => [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t]
    const last = out.at(-1)
    const start = at(from)
    if (last && from === 0 && last.at(-1)![0] === start[0] && last.at(-1)![1] === start[1]) last.push(at(to))
    else out.push([start, at(to)])
  }
  return out
}

/** The same, a segment at a time */
export function segmentsOf(ways: Way[]): Street[] {
  return ways.flatMap(({ pts, cls, profile, brunnel }) => {
    // City streets have motorways and station passages under them: take those only when nothing else fits
    const doubt = brunnel === 'tunnel' ? (cls === 'motorway' || cls === 'path' ? 6 : 2) : 0
    return pts.slice(1).map((b, i): Street => {
      const a = pts[i]!
      return { a, b, cls, profile, brunnel, doubt, bounds: [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])] }
    })
  })
}

/** The streets near these points, in local metres */
export const streetsAround = async (points: LngLat[], toLocal: (p: LngLat) => XY) => segmentsOf(await linesAround(points, toLocal, 20))

/** The street the course is on here: the nearest that runs the same way */
export function streetAt(streets: Street[], p: [number, number], [e, n]: [number, number]): Street | undefined {
  let best: Street | undefined
  let least = REACH
  for (const street of streets) {
    const { a, b, bounds } = street
    if (p[0] < bounds[0] - REACH || p[1] < bounds[1] - REACH || p[0] > bounds[2] + REACH || p[1] > bounds[3] + REACH) continue
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const l = Math.hypot(dx, dy)
    if (l < 0.01) continue
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l)))
    const askew = 1 - Math.abs((dx * e + dy * n) / l)
    const score = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) + askew * 14 + street.doubt
    if (score < least) {
      least = score
      best = street
    }
  }
  return best
}

const NUDGE_M = 200

/** The nearest spot on a through road, or the point itself if there's none within reach */
export async function ontoRoad(p: LngLat): Promise<LngLat> {
  const local = localTo(p)
  const corners = [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([e, n]) => offset(p, e! * NUDGE_M, n! * NUDGE_M))
  const streets = await streetsAround([p, ...corners], local)
  for (const classes of [['tertiary', 'secondary', 'primary', 'trunk'], ['minor']]) {
    let best: [number, number] | undefined
    let least = NUDGE_M
    for (const { a, b, cls, brunnel } of streets) {
      if (brunnel || !classes.includes(cls)) continue
      const dx = b[0] - a[0]
      const dy = b[1] - a[1]
      const t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1)))
      const at: [number, number] = [a[0] + dx * t, a[1] + dy * t]
      const d = Math.hypot(...at)
      if (d < least) {
        least = d
        best = at
      }
    }
    if (best) return offset(p, ...best)
  }
  return p
}

/** Runs of true, as metres along: gaps up to `gap` closed, runs under `least` dropped */
export function spansOf(flags: boolean[], step: number, gap: number, least: number): Span[] {
  const out: Span[] = []
  flags.forEach((on, i) => {
    if (!on) return
    const last = out.at(-1)
    if (last && i * step - last[1] <= gap + step) last[1] = i * step
    else out.push([i * step, i * step])
  })
  return out.filter(([a, b]) => b - a >= least)
}

export async function findStructures({ points, step }: Pick<Course, 'points' | 'step'>): Promise<{ tunnels: Span[]; bridges: Span[] }> {
  const found: (Street['brunnel'] | undefined)[] = []
  const STRETCH = 200
  for (let from = 0; from < points.length; from += STRETCH) {
    const part = points.slice(from, from + STRETCH)
    const local = localTo(part[0]!)
    const streets = await streetsAround(part, local)
    part.forEach((p, k) => {
      const i = from + k
      const heading = direction(points[Math.max(0, i - 1)]!, points[Math.min(points.length - 1, i + 1)]!)
      found.push(streetAt(streets, local(p), heading)?.brunnel)
    })
    await new Promise((r) => setTimeout(r)) // keep the page alive on long routes
  }
  return {
    tunnels: spansOf(found.map((b) => b === 'tunnel'), step, 20, 20),
    bridges: spansOf(found.map((b) => b === 'bridge'), step, 10, 10),
  }
}
