// Lays a recorded track on the roads it was ridden on. A GPS wanders by some metres, so nearness
// alone would hop between a road and its pavement: the likeliest run of roads as a whole is taken
// (Viterbi). All of it here in the browser; nobody else gets to see the track
import { resample } from './course'
import { crossings, nearestOn, type XY } from './crossroads'
import { offset, type LngLat } from './geo'
import { linesAround, localTo, type Way } from './streets'

/** Metres a track may be from its road */
const REACH = 30
const SIGMA = 8
const CELL = 60
/** What it costs, in squared sigmas, to be on no road at all; and to go onto one or off it */
const OFF = 6
const LEAVE = 3
const TOUCH = 2.5
/** Lines shorter than this that run out and back are noise */
const SPIKE_M = 12

interface Spot { way: number; s: number; at: XY; cost: number }

const between = (a: XY, b: XY) => Math.hypot(a[0] - b[0], a[1] - b[1])

/** Where two ways meet: metres along each */
function meetings(a: Way, b: Way): [number, number][] {
  const out: [number, number][] = []
  const ends = (x: Way, y: Way, put: (sx: number, sy: number) => void) => {
    for (const [p, s] of [[x.pts[0]!, 0], [x.pts.at(-1)!, x.along.at(-1)!]] as const) {
      if (p[0] < y.bounds[0] - TOUCH || p[1] < y.bounds[1] - TOUCH || p[0] > y.bounds[2] + TOUCH || p[1] > y.bounds[3] + TOUCH) continue
      const n = nearestOn(y, p)
      if (n.d < TOUCH) put(s, n.s)
    }
  }
  ends(a, b, (x, y) => out.push([x, y]))
  ends(b, a, (y, x) => out.push([x, y]))
  // A bridge or a tunnel only joins others at its ends
  if (!a.brunnel && !b.brunnel) for (const p of crossings(a, b)) out.push([nearestOn(a, p).s, nearestOn(b, p).s])
  return out
}

/** The points of a way from one place along it to another, both left out */
function along(w: Way, from: number, to: number): XY[] {
  const inside = w.pts.filter((_, i) => w.along[i]! > Math.min(from, to) + 0.01 && w.along[i]! < Math.max(from, to) - 0.01)
  return to < from ? inside.reverse() : inside
}

export interface Matched<P = LngLat> {
  line: P[]
  /** 0..1: how much of it is on a road */
  share: number
}

/** The same in local metres: `track` with a point every ten metres or so */
export function matchTo(track: XY[], ways: Way[]): Matched<XY> {
  const grid = new Map<string, Map<number, number[]>>()
  ways.forEach((w, k) => {
    for (let i = 1; i < w.pts.length; i++) {
      const [a, b] = [w.pts[i - 1]!, w.pts[i]!]
      for (let x = Math.floor((Math.min(a[0], b[0]) - REACH) / CELL); x <= Math.floor((Math.max(a[0], b[0]) + REACH) / CELL); x++) {
        for (let y = Math.floor((Math.min(a[1], b[1]) - REACH) / CELL); y <= Math.floor((Math.max(a[1], b[1]) + REACH) / CELL); y++) {
          const cell = grid.get(`${x}/${y}`) ?? grid.set(`${x}/${y}`, new Map()).get(`${x}/${y}`)!
          cell.set(k, [...(cell.get(k) ?? []), i])
        }
      }
    }
  })

  const spotsAt = (i: number): Spot[] => {
    const p = track[i]!
    const [a, b] = [track[Math.max(0, i - 2)]!, track[Math.min(track.length - 1, i + 2)]!]
    const l = between(a, b) || 1
    const heading: XY = [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
    const out: Spot[] = []
    for (const [k, segments] of grid.get(`${Math.floor(p[0] / CELL)}/${Math.floor(p[1] / CELL)}`) ?? []) {
      const w = ways[k]!
      const mine: Spot[] = []
      for (const j of segments) {
        const [u, v] = [w.pts[j - 1]!, w.pts[j]!]
        const [dx, dy] = [v[0] - u[0], v[1] - u[1]]
        const long = Math.hypot(dx, dy)
        if (!long) continue
        const t = Math.max(0, Math.min(1, ((p[0] - u[0]) * dx + (p[1] - u[1]) * dy) / long ** 2))
        const at: XY = [u[0] + dx * t, u[1] + dy * t]
        const d = between(at, p)
        if (d > REACH) continue
        const way = (dx * heading[0] + dy * heading[1]) / long
        // Pavements run beside the roads, and it's seldom them one rides on
        const doubt = (w.cls === 'path' ? 1.5 : 0) + (w.brunnel === 'tunnel' ? 0.5 : 0) + (w.oneway && way < -0.5 ? 1.5 : 0)
        mine.push({ way: k, s: w.along[j - 1]! + long * t, at, cost: (d / SIGMA) ** 2 + (1 - Math.abs(way)) * 3 + doubt })
      }
      // The best on each way, and any other far enough along to be another arm of a hairpin
      mine.sort((a, b) => a.cost - b.cost)
      const kept: Spot[] = []
      for (const m of mine) if (kept.length < 3 && kept.every((o) => Math.abs(o.s - m.s) > REACH)) kept.push(m)
      out.push(...kept)
    }
    out.sort((a, b) => a.cost - b.cost)
    return [...out.slice(0, 12), { way: -1, s: 0, at: p, cost: OFF }]
  }

  const met = new Map<string, [number, number][]>()
  const meet = (a: number, b: number) => {
    const key = `${a}/${b}`
    let m = met.get(key)
    if (!m) met.set(key, (m = meetings(ways[a]!, ways[b]!)))
    return m
  }
  /** The way from one to the next: its cost over the `d` metres ridden, and the junction it takes */
  const step = (a: Spot, b: Spot, d: number): { cost: number; via?: [number, number] } => {
    if (a.way < 0 || b.way < 0) return { cost: a.way === b.way ? 0 : LEAVE }
    let best: { cost: number; via?: [number, number] } = { cost: 4 + between(a.at, b.at) / 4 }
    if (a.way === b.way) return { cost: Math.min(Math.abs(Math.abs(a.s - b.s) - d) / 3, best.cost) }
    for (const via of meet(a.way, b.way)) {
      const cost = 0.5 + Math.abs(Math.abs(via[0] - a.s) + Math.abs(via[1] - b.s) - d) / 3
      if (cost < best.cost) best = { cost, via }
    }
    return best
  }

  const rows: { spots: Spot[]; from: number[]; via: ([number, number] | undefined)[] }[] = []
  let total: number[] = []
  for (let i = 0; i < track.length; i++) {
    const spots = spotsAt(i)
    const from: number[] = []
    const via: ([number, number] | undefined)[] = []
    const last = rows[i - 1]
    const sums = spots.map((b, k) => {
      if (!last) return b.cost
      let least = Infinity
      last.spots.forEach((a, j) => {
        if (total[j]! >= least) return
        const s = step(a, b, between(track[i - 1]!, track[i]!))
        if (total[j]! + s.cost < least) {
          least = total[j]! + s.cost
          from[k] = j
          via[k] = s.via
        }
      })
      return least + b.cost
    })
    // Kept small, so long tracks lose no precision
    const low = Math.min(...sums)
    total = sums.map((v) => v - low)
    rows.push({ spots, from, via })
  }

  let k = total.indexOf(Math.min(...total))
  const chosen: { spot: Spot; via?: [number, number] }[] = []
  for (let i = rows.length - 1; i >= 0; i--) {
    chosen.push({ spot: rows[i]!.spots[k]!, via: rows[i]!.via[k] })
    k = rows[i]!.from[k]!
  }
  chosen.reverse()

  const line: XY[] = []
  const put = (...ps: XY[]) => ps.forEach((p) => (line.length && between(line.at(-1)!, p) < 0.3 ? undefined : line.push(p)))
  chosen.forEach(({ spot, via }, i) => {
    const a = chosen[i - 1]?.spot
    if (a && a.way >= 0 && spot.way >= 0) {
      const [x, y] = [ways[a.way]!, ways[spot.way]!]
      if (a.way === spot.way) {
        if (Math.abs(a.s - spot.s) < 3 * REACH) put(...along(x, a.s, spot.s))
      } else if (via) put(...along(x, a.s, via[0]), spotOn(y, via[1]), ...along(y, via[1], spot.s))
    }
    put(spot.at)
  })
  return { line: unspiked(line), share: chosen.filter((c) => c.spot.way >= 0).length / chosen.length }
}

function spotOn(w: Way, s: number): XY {
  let i = 1
  while (i < w.pts.length - 1 && w.along[i]! < s) i++
  const [a, b] = [w.pts[i - 1]!, w.pts[i]!]
  const t = (s - w.along[i - 1]!) / (w.along[i]! - w.along[i - 1]! || 1)
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Without the little there-and-backs left where a point fell beyond a junction */
function unspiked(line: XY[]): XY[] {
  const out: XY[] = []
  for (const c of line) {
    while (out.length > 1) {
      const [a, b] = [out.at(-2)!, out.at(-1)!]
      const [u, v] = [between(a, b), between(b, c)]
      const turn = ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (u * v || 1)
      if (turn > -0.94 || Math.min(u, v) > SPIKE_M) break
      out.pop()
    }
    out.push(c)
  }
  return out
}

/** A recorded track, laid on OpenStreetMap's roads where it ran along any */
export async function ontoRoads(line: LngLat[], signal?: AbortSignal): Promise<Matched> {
  const { points } = resample(line)
  const local = localTo(points[0]!)
  const ways = (await linesAround(points, local, REACH)).filter((w) => w.cls !== 'motorway')
  signal?.throwIfAborted()
  const m = matchTo(points.map(local), ways)
  return { share: m.share, line: m.line.map((p) => offset(points[0]!, ...p)) }
}

/** `ontoRoads`, or nothing where the roads don't fit the track: a ferry, a trail, a track of its own */
export async function laidOnRoads(line: LngLat[], signal?: AbortSignal): Promise<Matched | undefined> {
  const m = await ontoRoads(line, signal)
  return fits(m.share, resample(m.line).length / resample(line).length) ? m : undefined
}

/** A wandering GPS makes a track longer than its road, so a fair difference is no sign of trouble */
export const fits = (share: number, stretch: number) => share >= 0.5 && Math.abs(stretch - 1) < 0.2
