// The streets round the ridden road, on the same ground, meeting it at its own height
import { Group, InstancedMesh, Mesh, type BufferGeometry, type Material, type Matrix4 } from 'three'
import { buildBridge, type BridgeParts } from './bridge'
import { KINDS, NO_MOUTH, amidst, atAlong, freeOf, hull, mouthAt, mouthFrom, nearestOn, type Line, type Mouth, type Node, type XY } from './crossroads'
import { sampleElevation } from './dem'
import type { LngLat } from './geo'
import { clip, facesIn, surveyor, type Corner, type Place, type Way } from './junction'
import { NO_PAINT, PART, Ribbon, type Look, type Vec3 } from './ribbon'
import { headingAt, nearestRow, onSpine, ridden, riddenNext, type Spine } from './spine'

export const SIDE_REACH = 150
const STEP = 6
const BLEND = 14
const ACROSS = [-1, -0.5, 0, 0.5, 1]
/** A street lies at least this much over the land */
const OVER = 0.05
const BATCH = 1500
/** Steeper than any street: the ground there isn't the road's, but a hill over the way into a tunnel */
const CLIFF = 0.35

/** What's known of the ridden road's own pavement, for it to go on round the corners */
export interface Kerbs {
  /** Rows where another street comes in */
  corner: boolean[]
  kind: (row: number) => number
  /** Left and right at each row, 0 out of town */
  walk: [number, number][]
  /** The course where it comes by again */
  passes: Line[]
  /** The first and last row of this stretch's own */
  span: [number, number]
}
/** How far into the other street the pavement goes on, from the ridden one */
const INTO = 45

const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t))
  return k * k * (3 - 2 * k)
}

interface Spot {
  s: number
  p: XY
  h: XY
  row: number
  d: number
}

const pause = () => new Promise((r) => setTimeout(r))

/** Which points are shown, or so close to one along the street that `far` metres past it are covered */
export function onward(shown: boolean[], s: number[], far: number): boolean[] {
  const out = [...shown]
  const order = s.map((_, i) => i)
  for (const way of [order, [...order].reverse()]) {
    let end: number | undefined
    way.forEach((i) => {
      if (shown[i]) end = s[i]
      else if (end !== undefined) {
        out[i] = true
        if (Math.abs(s[i]! - end) >= far) end = undefined
      }
    })
  }
  return out
}

/** Which points are up a cliff from the street either side of it, or on its face */
export function overCliff(height: number[], s: number[]): boolean[] {
  const out = height.map(() => false)
  const order = height.map((_, i) => i)
  for (const way of [order, [...order].reverse()]) {
    let foot: number | undefined
    way.forEach((i, k) => {
      if (!k) return
      const j = way[k - 1]!
      if (foot === undefined && height[i]! - height[j]! > CLIFF * Math.max(2, Math.abs(s[i]! - s[j]!))) foot = height[j]!
      if (foot !== undefined && height[i]! < foot + 2) foot = undefined
      if (foot !== undefined) out[i] = true
    })
  }
  return out
}

/** Lifts a street wherever the land would show through. `under`: the land at each point, and then halfway to the next, at five places across */
export function clearLand(height: number[], tilt: [number, number][], under: number[][]) {
  // Left edge, middle and right edge of each, which the surface is stretched between
  const top = height.map((h, i): [number, number, number] => [tilt[i]![0], h, tilt[i]![1]])
  const lift = top.map((): [number, number, number] => [0, 0, 0])
  top.forEach((a, i) => {
    under[i]!.forEach((land, n) => {
      const next = n > 4 ? Math.min(i + 1, top.length - 1) : i
      const k = (n % 5) / 2
      const ends = [Math.floor(k), Math.ceil(k)] as const
      const need = land + OVER - ends.reduce((sum, e) => sum + a[e]! + top[next]![e]!, 0) / 4
      for (const e of ends) for (const j of [i, next]) lift[j]![e] = Math.max(lift[j]![e]!, need)
    })
  })
  top.forEach((t, i) => {
    const up = lift[i]!
    height[i] = t[1] + up[1]
    tilt[i] = [t[0] + up[0], t[2] + up[2]]
  })
}

export interface SideStreets {
  /** Asphalt by kind, smallest first; the corners come before them all */
  layers: (BufferGeometry | undefined)[]
  /** The rounded corners with their pavement */
  rounded?: BufferGeometry
  bridge: BridgeParts
}

export async function buildSideStreets(lines: Line[], nodes: Node[], spine: Spine, kerbs: Kerbs | undefined, lngLat: (p: XY) => LngLat, stopped: () => boolean): Promise<SideStreets | undefined> {
  const drawn: { line: Line; spots: Spot[]; mouths: Mouth[]; height: number[]; tilt: [number, number][]; low: [number, number][]; ground: number[]; under: number[][] }[] = []
  let since = performance.now()
  const breathe = async () => {
    if (performance.now() - since < 5) return
    await pause()
    since = performance.now()
  }
  for (const line of lines) {
    if (line.brunnel === 'tunnel' || line.profile.kind === 'path') continue
    const end = line.along.at(-1)!
    if (end < 1) continue
    const marks = [...line.along]
    for (let s = STEP; s < end; s += STEP) {
      marks.push(s)
      // Closer together where it has to follow the ridden road's slope
      if (nearestRow(spine, atAlong(line, s)).d < 24) marks.push(s - STEP / 3, s + STEP / 3)
    }
    marks.sort((a, b) => a - b)
    const spots: Spot[] = []
    for (const s of marks) {
      if (spots.length && s - spots.at(-1)!.s < 0.8 && s < end) continue
      const p = atAlong(line, s)
      spots.push({ s, p, h: headingAt(line, s, 1.5), ...nearestRow(spine, p) })
    }
    if (!spots.some((q) => q.d < SIDE_REACH && spine.own(q.row))) continue
    const mouths = nodes.flatMap((n) => {
      const { s, d } = nearestOn(line, n.at)
      if (d > 2.5) return []
      return mouthAt(n, s, headingAt(line, s, 4), line.profile.kind) ?? []
    })
    drawn.push({ line, spots, mouths, height: [], tilt: [], low: [], ground: [], under: [] })
    await breathe()
    if (stopped()) return
  }

  // The ground under every point, and halfway to the next
  const wanted = drawn.flatMap(({ line, spots }) =>
    spots.flatMap((a, i) => {
      const b = spots[i + 1] ?? a
      const across = (p: XY, h: XY) => ACROSS.map((k) => lngLat([p[0] + (h[1] * k * line.profile.width) / 2, p[1] - (h[0] * k * line.profile.width) / 2]))
      return [...across(a.p, a.h), ...across([(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2], [(a.h[0] + b.h[0]) / 2, (a.h[1] + b.h[1]) / 2])]
    }),
  )
  const ground: number[] = []
  for (let i = 0; i < wanted.length; i += BATCH) {
    ground.push(...(await sampleElevation(wanted.slice(i, i + BATCH), 0)))
    await breathe()
    if (stopped()) return
  }
  let at = 0
  for (const w of drawn) {
    const tops: number[] = []
    for (let i = 0; i < w.spots.length; i++, at += 10) {
      const under = ground.slice(at, at + 10)
      const [l, , m, , r] = under as [number, number, number, number, number]
      w.under.push(under)
      tops.push(Math.max(l, m, r))
      w.low.push([l, r])
      w.ground.push(m)
    }
    const last = tops.length - 1
    const end = w.spots[last]!.s
    w.height = tops.map((t, i) =>
      w.line.brunnel === 'bridge'
        ? tops[0]! + ((tops[last]! - tops[0]!) * w.spots[i]!.s) / end
        : Math.max(t, (tops[Math.max(0, i - 1)]! + t + tops[Math.min(last, i + 1)]!) / 3),
    ).map((h) => h + 0.1)
  }
  const heightOn = (w: (typeof drawn)[number], s: number) => {
    let i = 1
    while (i < w.spots.length - 1 && w.spots[i]!.s < s) i++
    const [a, b] = [w.spots[i - 1]!, w.spots[i]!]
    return w.height[i - 1]! + (w.height[i]! - w.height[i - 1]!) * Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)))
  }
  // Level where they meet: with each other first, then with the ridden road
  const levels = nodes.map((n) => {
    let top = -Infinity
    for (const w of drawn) {
      const { s, d } = nearestOn(w.line, n.at)
      if (d < 2.5) top = Math.max(top, heightOn(w, s))
    }
    return top
  })
  const toRoad = (h: number, p: XY) => {
    const { row, d, height: road } = onSpine(spine, p)
    if (!spine.level[row] || Math.abs(road - h) > 2.5) return h
    return h + (road - 0.02 - h) * (1 - smooth((d - spine.half[row]! - 1) / BLEND))
  }
  for (const w of drawn) {
    const met = nodes.flatMap((n, k) => {
      const { s, d } = nearestOn(w.line, n.at)
      return d < 2.5 && Number.isFinite(levels[k]) ? [{ s, h: levels[k]! }] : []
    })
    const half = w.line.profile.width / 2
    w.height = w.height.map((h, i) => {
      const q = w.spots[i]!
      let most = 0
      let to = h
      for (const m of met) {
        const t = 1 - smooth((Math.abs(m.s - q.s) - 5) / BLEND)
        if (t > most) {
          most = t
          to = m.h
        }
      }
      const level = h + (to - h) * most
      const edge = (x: number) => (w.line.brunnel || q.d > 30 ? level : toRoad(level, [q.p[0] + q.h[1] * x, q.p[1] - q.h[0] * x]))
      w.tilt.push([edge(-half), edge(half)])
      return w.line.brunnel ? level : toRoad(level, q.p)
    })
    // Brought down to another, it may have ended up under the land
    if (!w.line.brunnel) clearLand(w.height, w.tilt, w.under)
  }

  const ribbons = Array.from({ length: KINDS.length }, () => new Ribbon())
  const bridge: BridgeParts = { posts: [], piers: [] }
  const ends: Vec3[][] = []
  for (const { line, spots, mouths, height, tilt, low, ground: under } of drawn) {
    const half = line.profile.width / 2
    const kind = KINDS.indexOf(line.profile.kind)
    const ribbon = ribbons[kind]!
    const pos = (i: number, x: number, y: number): Vec3 => {
      const { p, h } = spots[i]!
      return [p[0] + h[1] * x, height[i]! + ((tilt[i]![x < 0 ? 0 : 1]! - height[i]!) * Math.abs(x)) / half + y, -(p[1] - h[0] * x)]
    }
    const free = spots.map(({ p, h, d, row }) => {
      const { free } = freeOf(p, h, half, lines)
      if (d < 30 && spine.level[row] && !ridden(spine, h, half, d, row)) {
        ;[-half, 0, half].forEach((x, k) => {
          const q = nearestRow(spine, [p[0] + h[1] * x, p[1] - h[0] * x])
          free[k] = Math.min(free[k]!, q.d - spine.half[q.row]!)
        })
      }
      return free
    })
    const look = (i: number): Look => ({ s: spots[i]!.s, half, kind, lit: 0, slope: [0.5, 0.5, 0.5], mouth: mouthFrom(mouths, spots[i]!.s), free: joining[i] || amidst(mouths, spots[i]!.s) ? NO_PAINT : free[i] })
    const next = spots.map((q) => !line.brunnel && riddenNext(spine, q.p, q.h, half))
    const cliff = overCliff(height, spots.map((q) => q.s))
    const shown = spots.map((_, i) => {
      if (cliff[i]) return false
      const { d, row, h } = spots[i]!
      if (d > SIDE_REACH || !spine.own(row)) return false
      // The ridden road itself
      if (next[i]) return false
      return !(ridden(spine, h, half, d, row) && Math.abs(spine.height[row]! - height[i]!) < 4)
    })
    // Where it runs into the ridden road it goes on under that, as far as `junction.ts` takes its end to be asphalt
    const joining = onward(shown, spots.map((q) => q.s), half).map((on, i) => on && !shown[i] && !cliff[i] && !next[i] && spine.own(spots[i]!.row) && spots[i]!.d <= SIDE_REACH)
    const show = (i: number) => shown[i]! || joining[i]!
    // To the neighbour's first, so stretches leave no gap between them
    const reach = (i: number) => show(i) || (i > 0 && !cliff[i] && show(i - 1) && !spine.own(spots[i]!.row))
    const last = spots.length - 1
    for (const x of [-half, 0]) ribbon.strip(0, last, (i) => ({ a: pos(i, x, 0), b: pos(i, x + half, 0), ua: x, ub: x + half, n: [0, 1, 0] }), look, PART.street, reach)
    for (const side of [-1, 1]) {
      const deep = (i: number) => (line.brunnel ? 0.9 : height[i]! - low[i]![side < 0 ? 0 : 1]! + 0.3)
      ribbon.strip(0, last, (i) => ({ a: pos(i, side * half, 0), b: pos(i, side * half, -deep(i)), ua: 0, ub: deep(i), n: [side * spots[i]!.h[1], 0, side * spots[i]!.h[0]] }), look, PART.side, reach)
    }
    // A rounded end, which the pavement goes round
    for (const i of [0, last]) {
      if (line.brunnel || !show(i) || spots[i]!.d > INTO + 25) continue
      const { p, h } = spots[i]!
      const way = i ? 1 : -1
      ends.push(Array.from({ length: 7 }, (_, k): Vec3 => {
        const turn = (k / 6) * Math.PI
        const [x, out] = [Math.cos(turn) * half * way, Math.sin(turn) * half * way]
        return [p[0] + h[1] * x + h[0] * out, pos(i, x, 0)[1] - 0.02, -(p[1] - h[0] * x + h[1] * out)]
      }))
    }
    if (line.brunnel === 'bridge') {
      const rows = spots.flatMap((q, i) => (reach(i) ? [{ i, s: q.s, half, heading: q.h, drop: height[i]! - under[i]!, at: (x: number, y: number) => pos(i, x, y) }] : []))
      // Only if it's in one piece
      if (rows.length && rows.at(-1)!.i - rows[0]!.i === rows.length - 1) buildBridge(ribbon, rows, (k) => look(rows[k]!.i), bridge, () => false)
    }
    await breathe()
    if (stopped()) return
  }

  // Of their own, as they mustn't be pushed back behind the land between the streets
  const rounded = new Ribbon()
  if (kerbs?.corner.some(Boolean)) {
    const ways: Way[] = [{ pts: spine.at, along: spine.at.map((_, i) => spine.s[i]!), half: spine.half, height: spine.height.map((h): [number, number] => [h, h]), walk: kerbs.walk, ours: true }]
    for (const { line, spots, tilt } of drawn) {
      const half = line.profile.width / 2
      let run: Way | undefined
      spots.forEach((q, i) => {
        if (q.d > INTO + 25 || ridden(spine, q.h, half, q.d, q.row) || riddenNext(spine, q.p, q.h, half)) return void (run = undefined)
        if (!run) ways.push((run = { pts: [], along: [], half: [], height: [], walk: [] }))
        const town = !line.brunnel && kerbs.walk[q.row]![0] + kerbs.walk[q.row]![1] > 0
        const walk = !town ? 0 : kerbs.kind(q.row) < 2 ? 1.3 : KINDS.indexOf(line.profile.kind) > 1 ? 2.6 : 1.8
        run.pts.push(q.p)
        run.along.push(q.s)
        run.half.push(half)
        run.height.push(tilt[i]!)
        run.walk.push([walk, walk])
      })
    }
    await pave(rounded, ways.filter((w) => w.pts.length > 1), spine, kerbs, lngLat, breathe, stopped)
    if (stopped()) return
  }
  const corners = ribbons[0]!
  // Out of its reach, the corners are just cut off, under everything
  const rings = nodes.flatMap((n, k) => {
    const { row, d } = nearestRow(spine, n.at)
    if (d > SIDE_REACH || (d < 12 && kerbs?.corner[row]) || !spine.own(row) || !Number.isFinite(levels[k]) || n.arms.some((a) => a.kind === 'path')) return []
    const out = Math.max(...n.arms.map((a) => a.half)) + 2
    return hull(n.arms.flatMap(({ dir, half }) => [-1, 1].map((x): XY => [n.at[0] + dir[0] * out + dir[1] * half * x, n.at[1] + dir[1] * out - dir[0] * half * x]))).map((p) => ({ k, p, y: toRoad(levels[k]!, p) - 0.03 }))
  })
  const lands: number[] = []
  for (let i = 0; i < rings.length; i += BATCH) {
    lands.push(...(await sampleElevation(rings.slice(i, i + BATCH).map(({ p }) => lngLat(p)), 0)))
    await breathe()
    if (stopped()) return
  }
  const byNode = new Map<number, Vec3[]>()
  rings.forEach(({ k, p, y }, i) => {
    const ring = byNode.get(k) ?? []
    byNode.set(k, ring)
    ring.push([p[0], Math.max(y, Math.min(lands[i]! + OVER, y + 1)), -p[1]])
  })
  for (const ring of [...byNode.values(), ...ends]) corners.asphalt(ring)
  return { layers: ribbons.map((r) => r.geometry()), rounded: rounded.geometry(), bridge }
}

/** Rounds the corners, and lays the pavement round them */
async function pave(ribbon: Ribbon, ways: Way[], spine: Spine, { corner, kind, span, passes }: Kerbs, lngLat: (p: XY) => LngLat, breathe: () => Promise<void>, stopped: () => boolean) {
  // Metres inside the rows that count as a corner; the pavement along the road ends at the last one that doesn't
  const inner = corner.map((on, i) => {
    let d = 1
    while (d < 60 && i - d >= 0 && corner[i - d] === on) d++
    let e = 1
    while (e < 60 && i + e < corner.length && corner[i + e] === on) e++
    return on ? Math.min(d, e) * 2 : 2 - Math.min(d, e) * 2
  })
  const rowOf = (p: XY, place: Place) => {
    if (place.ours) return { at: place.ours.at, off: place.ours.off }
    const { row, d } = nearestRow(spine, p)
    return { at: row, off: d }
  }
  /** How far inside what's to be laid here: off the road's own pavement, near enough, and in this stretch */
  const bounds = (p: XY, place: Place): number[] => {
    const { at, off } = rowOf(p, place)
    const i = Math.min(corner.length - 2, Math.floor(at))
    const into = inner[i]! + (inner[i + 1]! - inner[i]!) * (at - i)
    const beside = place.near.way.ours || (place.ours && place.ours.d < place.ours.walk + 0.2)
    return [beside ? into : into + INTO, INTO - off, Math.min(at - span[0], span[1] - at) * 2]
  }
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  corner.forEach((on, i) => {
    if (!on) return
    const [x, y] = spine.at[i]!
    box[0] = Math.min(box[0], x - INTO)
    box[1] = Math.min(box[1], y - INTO)
    box[2] = Math.max(box[2], x + INTO)
    box[3] = Math.max(box[3], y + INTO)
  })
  const survey = surveyor(ways)
  const wanted = (place: Place) => {
    const at = place.ours?.at
    return at === undefined || (spine.level[Math.round(at)]! && inner[Math.round(at)]! > -INTO)
  }
  const fills: Corner[][] = []
  const slabs: { c: Corner[]; raised: boolean; near: Place['near']; s: (q: Corner) => number }[] = []
  for (const face of facesIn(box, survey, wanted)) {
    if (!face) {
      await breathe()
      if (stopped()) return
      continue
    }
    const lie = face.map(({ p, place }) => bounds(p, place))
    if (lie[0]!.some((_, k) => lie.every((l) => l[k]! < 0))) continue
    const { near, ours } = face[0]!.place
    const row = Math.round(ours?.at ?? nearestRow(spine, face[0]!.p).row)
    if (!spine.level[row]) continue
    // What's nearer to another pass of the course is laid with that one
    const { off } = rowOf(face[0]!.p, face[0]!.place)
    if (passes.some((l) => nearestOn(l, face[0]!.p).d < off - 0.3)) continue
    const way = near
    // Along the street it belongs to, for the pattern of the stones to follow it
    const s = ({ p }: Corner) => way.s + (p[0] - face[0]!.p[0]) * way.dir[0] + (p[1] - face[0]!.p[1]) * way.dir[1]
    const add = (bound: (q: Place) => number[], each: (c: Corner[]) => void) => {
      const c = clip(face.map(({ p, place }, i) => ({ p, place, in: [...bound(place), ...lie[i]!] })))
      if (c.length) each(c)
    }
    // The asphalt between the two streets' edges and the rounded one
    add((q) => [-q.d, q.raw + 0.15], (c) => fills.push(c))
    const raised = kind(row) > 1
    add((q) => [q.d, q.walk - q.d], (c) => {
      slabs.push({ c, raised, near, s })
    })
  }

  // Where the land is a little higher than the street, the far side of the pavement rises to it
  const corners = [...fills, ...slabs.map(({ c }) => c)].flat()
  const ground: number[] = []
  for (let i = 0; i < corners.length; i += BATCH) {
    ground.push(...(await sampleElevation(corners.slice(i, i + BATCH).map(({ p }) => lngLat(p)), 0)))
    await breathe()
    if (stopped()) return
  }
  let at = 0
  const up: Vec3 = [0, 1, 0]
  for (const c of fills) {
    ribbon.asphalt(c.map(({ p, place }): Vec3 => {
      const land = ground[at++]!
      const over = land + 0.15 - place.height
      return [p[0], Math.max(place.height - 0.02 + Math.max(0, Math.min(0.5, over)) * smooth(place.raw / 0.12), Math.min(land + OVER, place.height + 1)), -p[1]]
    }))
  }
  await breathe()
  for (const { c, raised, near, s } of slabs) {
    const kerb = raised ? 0.15 : 0.005
    const tops = c.map(({ place, in: inside }) => {
      const land = ground[at++]!
      const over = land + 0.2 - place.height - kerb
      // Level where it goes on from the ridden road's own
      const away = smooth(inside[2]! / 5)
      return Math.max(place.height + kerb + Math.max(0, Math.min(0.9, over)) * smooth((place.d + 0.25) / 0.4) * away, Math.min(land + OVER, place.height + kerb + 0.9))
    })
    const look = (q: Corner): Look => ({ s: s(q), half: q.place.walk, kind: raised ? 2 : 1, lit: near.way.ours ? 1 : 0, slope: [0.5, 0.5, 0.5], mouth: [NO_MOUTH, 1, 0, 0] })
    ribbon.face(c.map((q, i) => ribbon.vertex([q.p[0], tops[i]!, -q.p[1]], up, q.place.d, look(q), PART.pavement)))
    c.forEach((a, i) => {
      const e = (i + 1) % c.length
      const b = c[e]!
      const edge = (k: number) => Math.abs(a.in[k]!) < 1e-6 && Math.abs(b.in[k]!) < 1e-6
      const kerbside = raised && edge(0)
      if (!kerbside && !edge(1)) return
      const deep = kerbside ? 0.17 : 1.5
      const l = Math.hypot(b.p[0] - a.p[0], b.p[1] - a.p[1]) || 1
      const n: Vec3 = [(b.p[1] - a.p[1]) / l, 0, (b.p[0] - a.p[0]) / l]
      const spot = (q: Corner, y: number, u: number) => ribbon.vertex([q.p[0], y, -q.p[1]], n, u, look(q), kerbside ? PART.pavement : PART.side)
      ribbon.face([spot(a, tops[i]!, 0), spot(b, tops[e]!, 0), spot(b, tops[e]! - deep, deep), spot(a, tops[i]! - deep, deep)])
    })
    await breathe()
    if (stopped()) return
  }
}

export function instanced(geometry: BufferGeometry, material: Material, at: Matrix4[]) {
  const mesh = new InstancedMesh(geometry, material, at.length)
  at.forEach((m, i) => mesh.setMatrixAt(i, m))
  return mesh
}

export function sideGroup(side: SideStreets, materials: Material[]) {
  const group = new Group()
  side.layers.forEach((g, i) => g && group.add(new Mesh(g, materials[i])))
  if (side.rounded) group.add(new Mesh(side.rounded, materials.at(-1)))
  return group
}
