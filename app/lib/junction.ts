// Where streets meet: all their carriageways taken as one shape, with its corners rounded, and a pavement that
// follows its edge from one street into the next. Local metres, east and north
import type { XY } from './crossroads'

/** A carriageway, as the crow rides it */
export interface Way {
  pts: XY[]
  /** Metres along */
  along: number[]
  half: number[]
  /** Of its left and its right edge */
  height: [number, number][]
  /** Width of its pavement, left and right, at each point */
  walk: [number, number][]
  /** The road that's ridden */
  ours?: boolean
}
export interface Hit {
  way: Way
  /** From the edge of the carriageway; negative on it */
  d: number
  /** From its middle */
  off: number
  /** The point's place on it, in points and in metres */
  at: number
  s: number
  dir: XY
  height: number
  walk: number
}
export interface Place {
  /** Metres from the nearest carriageway's edge, and the same with rounded corners */
  raw: number
  d: number
  height: number
  walk: number
  near: Hit
  ours?: Hit
}

/** Metres from the corner at which the kerb starts to turn */
const ROUND = 6
/** Ways further off than this don't matter to a place */
const FAR = 14
const CELL = 12

const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** Answers for any place how it lies to the streets; undefined where there are none near */
export function surveyor(ways: Way[]): (p: XY) => Place | undefined {
  const cells = new Map<string, [Way, number][]>()
  for (const w of ways) {
    for (let i = 1; i < w.pts.length; i++) {
      const [a, b] = [w.pts[i - 1]!, w.pts[i]!]
      const r = FAR + Math.max(w.half[i - 1]!, w.half[i]!)
      for (let x = Math.floor((Math.min(a[0], b[0]) - r) / CELL); x <= Math.floor((Math.max(a[0], b[0]) + r) / CELL); x++) {
        for (let y = Math.floor((Math.min(a[1], b[1]) - r) / CELL); y <= Math.floor((Math.max(a[1], b[1]) + r) / CELL); y++) {
          const key = `${x},${y}`
          const list = cells.get(key)
          if (list) list.push([w, i])
          else cells.set(key, [[w, i]])
        }
      }
    }
  }
  return (p) => {
    const best = new Map<Way, Hit>()
    for (const [way, i] of cells.get(`${Math.floor(p[0] / CELL)},${Math.floor(p[1] / CELL)}`) ?? []) {
      const [a, b] = [way.pts[i - 1]!, way.pts[i]!]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const long = Math.hypot(dx, dy) || 1
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (long * long)))
      const [ox, oy] = [p[0] - a[0] - dx * t, p[1] - a[1] - dy * t]
      const off = Math.hypot(ox, oy)
      const d = off - mix(way.half[i - 1]!, way.half[i]!, t)
      if (d > FAR || d >= (best.get(way)?.d ?? Infinity)) continue
      const side = dx * oy - dy * ox > 0 ? 0 : 1
      best.set(way, {
        way, d, off, at: i - 1 + t, s: mix(way.along[i - 1]!, way.along[i]!, t), dir: [dx / long, dy / long],
        height: mix(way.height[i - 1]![side], way.height[i]![side], t), walk: mix(way.walk[i - 1]![side], way.walk[i]![side], t),
      })
    }
    if (!best.size) return
    const hits = [...best.values()]
    const near = hits.reduce((a, b) => (b.d < a.d ? b : a))
    let round = 0
    let sum = 0
    let height = 0
    let walk = 0
    for (const h of hits) {
      const w = Math.exp((near.d - h.d) * 1.3)
      sum += w
      height += h.height * w
      walk += h.walk * w
      // Streets that run on into one another have no corner between them
      const turn = h.dir[0] * near.dir[1] - h.dir[1] * near.dir[0]
      const k = Math.max(0, 1 - (h.d - near.d) / ROUND)
      if (h !== near) round = Math.max(round, (k * k * ROUND * turn * turn) / 4)
    }
    return { raw: near.d, d: near.d - round, height: height / sum, walk: walk / sum, near, ours: hits.find((h) => h.way.ours) }
  }
}

/** A corner of a face: where it is, and how far it's inside each of the bounds */
export interface Corner { p: XY; place: Place; in: number[] }

const between = (a: Corner, b: Corner, t: number): Corner => ({
  p: [mix(a.p[0], b.p[0], t), mix(a.p[1], b.p[1], t)],
  place: { ...a.place, raw: mix(a.place.raw, b.place.raw, t), d: mix(a.place.d, b.place.d, t), height: mix(a.place.height, b.place.height, t), walk: mix(a.place.walk, b.place.walk, t) },
  in: a.in.map((v, i) => (i < b.in.length ? mix(v, b.in[i]!, t) : v)),
})

/** Twice the area of a flat shape, in m² */
const doubled = (c: Corner[]) => Math.abs(c.reduce((sum, { p }, i) => {
  const q = c[(i + 1) % c.length]!.p
  return sum + (p[0] - c[0]!.p[0]) * (q[1] - c[0]!.p[1]) - (q[0] - c[0]!.p[0]) * (p[1] - c[0]!.p[1])
}, 0))

/** What's left of a face within all its bounds; nothing, if that's but a line: a pavement of no width would have a
 * kerb on either side of it, in the same place */
export function clip(face: Corner[]): Corner[] {
  let out = face
  for (let k = 0; k < (face[0]?.in.length ?? 0); k++) {
    const from = out
    out = []
    from.forEach((b, i) => {
      const a = from[(i + from.length - 1) % from.length]!
      const [u, v] = [a.in[k]!, b.in[k]!]
      if (u < 0 !== v < 0) {
        const c = between(a, b, u / (u - v))
        c.in[k] = 0
        out.push(c)
      }
      if (v >= 0) out.push(b)
    })
    if (out.length < 3) return []
  }
  return doubled(out) > 1e-4 ? out : []
}

const GRID = 0.6
const BLOCK = 8

/** Every triangle of a fine grid that may have an edge of the streets, or a pavement, in it */
export function* facesIn([x0, y0, x1, y1]: [number, number, number, number], survey: (p: XY) => Place | undefined, wanted: (p: Place) => boolean): Generator<{ p: XY; place: Place }[] | undefined> {
  const size = GRID * BLOCK
  for (let bx = Math.floor(x0 / size); bx * size < x1; bx++) {
    for (let by = Math.floor(y0 / size); by * size < y1; by++) {
      const middle = survey([(bx + 0.5) * size, (by + 0.5) * size])
      const reach = size * 0.71
      if (!middle || middle.d > 3 + reach || middle.raw < -reach || !wanted(middle)) continue
      const spots: ({ p: XY; place: Place } | undefined)[] = []
      for (let i = 0; i <= BLOCK; i++) {
        for (let j = 0; j <= BLOCK; j++) {
          const p: XY = [(bx * BLOCK + i) * GRID, (by * BLOCK + j) * GRID]
          const place = survey(p)
          spots.push(place && { p, place })
        }
      }
      for (let i = 0; i < BLOCK; i++) {
        for (let j = 0; j < BLOCK; j++) {
          const at = i * (BLOCK + 1) + j
          const [a, b, c, d] = [spots[at], spots[at + BLOCK + 1], spots[at + BLOCK + 2], spots[at + 1]]
          if (!a || !b || !c || !d) continue
          yield [a, b, c]
          yield [a, c, d]
        }
      }
      yield undefined // a good place to pause
    }
  }
}
