// Where streets meet: which way each arm goes, and how far from there a street's own paint starts.
// Local metres, east and north
import type { Kind, Profile } from './roadPath'

export type XY = [number, number]
export interface Line {
  pts: XY[]
  /** Metres along at each point */
  along: number[]
  profile: Profile
  brunnel?: 'tunnel' | 'bridge'
  bounds: [number, number, number, number]
}
export interface Arm {
  dir: XY
  half: number
  kind: Kind
}
export interface Node {
  at: XY
  arms: Arm[]
}

export const KINDS: Kind[] = ['path', 'lane', 'street', 'main']
const rank = (k: Kind) => KINDS.indexOf(k)
const TOUCH = 2.5

export function makeLine(pts: XY[], profile: Profile, brunnel?: Line['brunnel']): Line {
  const along = [0]
  const bounds: Line['bounds'] = [Infinity, Infinity, -Infinity, -Infinity]
  pts.forEach((p, i) => {
    if (i) along.push(along[i - 1]! + Math.hypot(p[0] - pts[i - 1]![0], p[1] - pts[i - 1]![1]))
    bounds[0] = Math.min(bounds[0], p[0])
    bounds[1] = Math.min(bounds[1], p[1])
    bounds[2] = Math.max(bounds[2], p[0])
    bounds[3] = Math.max(bounds[3], p[1])
  })
  return { pts, along, profile, brunnel, bounds }
}

export function atAlong(l: Line, s: number): XY {
  let i = 1
  while (i < l.pts.length - 1 && l.along[i]! < s) i++
  const a = l.pts[i - 1]!
  const b = l.pts[i]!
  const t = Math.max(0, Math.min(1, (s - l.along[i - 1]!) / (l.along[i]! - l.along[i - 1]! || 1)))
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** The nearest spot on a line: metres along it, and away from it */
export function nearestOn(l: Line, p: XY): { s: number; d: number } {
  let best = { s: 0, d: Infinity }
  for (let i = 1; i < l.pts.length; i++) {
    const a = l.pts[i - 1]!
    const dx = l.pts[i]![0] - a[0]
    const dy = l.pts[i]![1] - a[1]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    const d = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)
    if (d < best.d) best = { s: l.along[i - 1]! + Math.hypot(dx, dy) * t, d }
  }
  return best
}

const near = (l: Line, [x, y]: XY, m: number) => x > l.bounds[0] - m && y > l.bounds[1] - m && x < l.bounds[2] + m && y < l.bounds[3] + m
const unit = (a: XY, b: XY): XY => {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
}

export function crossings(a: Line, b: Line): XY[] {
  if (a.bounds[0] > b.bounds[2] || b.bounds[0] > a.bounds[2] || a.bounds[1] > b.bounds[3] || b.bounds[1] > a.bounds[3]) return []
  const out: XY[] = []
  for (let i = 1; i < a.pts.length; i++) {
    const p = a.pts[i - 1]!
    const r = [a.pts[i]![0] - p[0], a.pts[i]![1] - p[1]] as const
    for (let j = 1; j < b.pts.length; j++) {
      const q = b.pts[j - 1]!
      const s = [b.pts[j]![0] - q[0], b.pts[j]![1] - q[1]] as const
      const det = r[0] * s[1] - r[1] * s[0]
      if (Math.abs(det) < 1e-9) continue
      const t = ((q[0] - p[0]) * s[1] - (q[1] - p[1]) * s[0]) / det
      const u = ((q[0] - p[0]) * r[1] - (q[1] - p[1]) * r[0]) / det
      if (t >= 0 && t <= 1 && u >= 0 && u <= 1) out.push([p[0] + r[0] * t, p[1] + r[1] * t])
    }
  }
  return out
}

/** Every place where three arms or more meet on the level */
export function findNodes(lines: Line[]): Node[] {
  const spots: XY[] = []
  const seen = new Map<string, XY[]>()
  const add = (p: XY) => {
    const [cx, cy] = [Math.floor(p[0] / 4), Math.floor(p[1] / 4)]
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      if (seen.get(`${cx + dx},${cy + dy}`)?.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1]) < 4)) return
    }
    const key = `${cx},${cy}`
    seen.set(key, [...(seen.get(key) ?? []), p])
    spots.push(p)
  }
  lines.forEach((a, i) => {
    add(a.pts[0]!)
    add(a.pts.at(-1)!)
    // A bridge crosses over, a tunnel under
    if (a.brunnel) return
    for (let j = i + 1; j < lines.length; j++) if (!lines[j]!.brunnel) crossings(a, lines[j]!).forEach(add)
  })
  const nodes: Node[] = []
  for (const at of spots) {
    const arms: Arm[] = []
    for (const l of lines) {
      if (!near(l, at, TOUCH)) continue
      const { s, d } = nearestOn(l, at)
      const end = l.along.at(-1)!
      if (d > TOUCH || (l.brunnel && s > TOUCH && s < end - TOUCH)) continue
      for (const way of [-1, 1]) {
        const room = way < 0 ? s : end - s
        if (room < 3) continue
        const dir = unit(at, atAlong(l, s + way * Math.min(room, 8)))
        const same = arms.find((a) => a.dir[0] * dir[0] + a.dir[1] * dir[1] > 0.94)
        if (!same) arms.push({ dir, half: l.profile.width / 2, kind: l.profile.kind })
        else if (l.profile.width / 2 > same.half) Object.assign(same, { half: l.profile.width / 2, kind: l.profile.kind })
      }
    }
    if (arms.length > 2) nodes.push({ at, arms })
  }
  return nodes
}

/** What a street does at a junction: 0 runs on through, 1 stops for a bigger one, 2 has a crossing */
export type Way = 0 | 1 | 2
export interface Mouth {
  /** Metres along the street */
  s: number
  /** Metres from there to the edge of the street across */
  reach: number
  way: Way
  /** The side its edge line opens on: -1 left, 1 right, 0 both */
  side: -1 | 0 | 1
}

/** A junction from the street with this heading and kind; undefined if nothing leaves it here */
export function mouthAt(node: Node, s: number, heading: XY, kind: Kind): Mouth | undefined {
  let reach = 0
  let across = -1
  let left = false
  let right = false
  for (const a of node.arms) {
    const turn = heading[0] * a.dir[1] - heading[1] * a.dir[0]
    if (Math.abs(turn) < 0.35) continue // the street itself, going on
    reach = Math.max(reach, a.half / Math.max(0.6, Math.abs(turn)))
    across = Math.max(across, rank(a.kind))
    if (turn > 0) left = true
    else right = true
  }
  if (across < 0) return
  const own = rank(kind)
  return { s, reach, way: across < 2 ? 0 : own < 2 ? 1 : 2, side: left && right ? 0 : left ? -1 : 1 }
}

export const NO_MOUTH = 60
const CLOSE = 13
/** For the shader: metres to the nearest mouth's edge (negative inside), whether it's ahead, what to paint, which side opens */
export function mouthFrom(mouths: Mouth[], s: number): [number, number, number, number] {
  let out: [number, number, number, number] = [NO_MOUTH, 1, 0, 0]
  for (const m of mouths) {
    const gap = Math.abs(s - m.s) - m.reach
    if (gap < out[0]) out = [gap, m.s >= s ? 1 : -1, m.way, m.side]
  }
  return out
}
/** Whether it's between two that are close, as in the middle of a divided road, where there's no room for paint */
export function amidst(mouths: Mouth[], s: number): boolean {
  let [ahead, behind] = [Infinity, Infinity]
  for (const m of mouths) {
    const gap = Math.abs(s - m.s) - m.reach
    if (m.s >= s) ahead = Math.min(ahead, gap)
    else behind = Math.min(behind, gap)
  }
  return ahead + behind < CLOSE
}

/** How a street's cross-section lies to the others: metres to their carriageways from its left edge, its middle and its
 * right edge, and whether one that comes at an angle touches the strip `strip` metres beside it. Those on the same line don't count */
export function freeOf(at: XY, heading: XY, half: number, others: Line[], strip = 0): { free: [number, number, number]; met: boolean } {
  const free: [number, number, number] = [9, 9, 9]
  let met = false
  const spot = (x: number): XY => [at[0] + heading[1] * x, at[1] - heading[0] * x]
  for (const l of others) {
    const r = l.profile.width / 2
    if (l.brunnel || l.profile.kind === 'path' || !near(l, at, r + half + strip + 9)) continue
    const { s, d } = nearestOn(l, at)
    if (d > r + half + strip + 9) continue
    const dir = unit(atAlong(l, Math.max(0, s - 2)), atAlong(l, Math.min(l.along.at(-1)!, s + 2)))
    const along = Math.abs(dir[0] * heading[0] + dir[1] * heading[1])
    if (along > 0.9 && d < half + r * 0.5) continue
    ;[-half, 0, half].forEach((x, k) => (free[k] = Math.min(free[k]!, nearestOn(l, spot(x)).d - r)))
    if (strip && along < 0.94) met ||= [-1, 1].some((side) => nearestOn(l, spot(side * (half + strip / 2))).d < r + strip / 2)
  }
  return { free, met }
}

/** Convex hull, counter-clockwise */
export function hull(points: XY[]): XY[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  const half = (list: XY[]) => {
    const out: XY[] = []
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2)!, out.at(-1)!]
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break
        out.pop()
      }
      out.push(q)
    }
    return out.slice(0, -1)
  }
  return [...half(p), ...half([...p].reverse())]
}
