// How wide a pavement may be: up to the next street, or the next turn of the same one. Local metres, east and north
import { nearestOn, type Line, type XY } from './crossroads'

export interface PavedRow { at: XY; heading: XY; half: number }

const STEP = 0.2
const REACH = 30 // rows either way in which the road may come back on itself
const SLACK = 0.12

const toSegment = (p: XY, a: XY, b: XY): { d: number; t: number } => {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
  const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
  return { d: Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t), t }
}

/** Whether p, `x` metres from the edge of the road at row `i`, is nearer to another part of that road: in the
 * crook of a bend the pavement would fold over itself */
function folded(rows: PavedRow[], i: number, p: XY, x: number): boolean {
  for (let j = Math.max(1, i - REACH); j <= Math.min(rows.length - 1, i + REACH); j++) {
    const [a, b] = [rows[j - 1]!, rows[j]!]
    const { d, t } = toSegment(p, a.at, b.at)
    if (d - (a.half + (b.half - a.half) * t) < x - SLACK) return true
  }
  return false
}

const near = ({ bounds: b }: Line, p: XY, r: number) => p[0] > b[0] - r && p[1] > b[1] - r && p[0] < b[2] + r && p[1] < b[3] + r

/** Whether p is on a street. The one the road itself runs along here doesn't count, only those that leave it */
function onOther(row: PavedRow, p: XY, others: Line[], passes: Line[]): boolean {
  return others.some((l) => {
    const r = l.profile.width / 2 + 0.15
    if (l.brunnel === 'tunnel' || !near(l, p, r)) return false
    for (let i = 1; i < l.pts.length; i++) {
      const [a, b] = [l.pts[i - 1]!, l.pts[i]!]
      if (toSegment(p, a, b).d >= r) continue
      const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
      const along = Math.abs((b[0] - a[0]) * row.heading[0] + (b[1] - a[1]) * row.heading[1]) / long
      if (along < 0.9 || nearestOn(l, row.at).d > 3) return true
    }
    return false
  // The course itself, coming by again: on much the same line it has much the same pavement, but never on the road
  }) || passes.some((l) => near(l, p, l.profile.width / 2) && nearestOn(l, p).d < l.profile.width / 2 - 0.6)
}

/** Metres out from the road's edge that are free, `wide` at most. `side`: -1 left, 1 right; `passes`: the
 * course where it comes by again */
export function pavementRoom(rows: PavedRow[], i: number, side: -1 | 1, wide: number, others: Line[], passes: Line[] = []): number {
  const { at, heading, half } = rows[i]!
  for (let x = STEP; x < wide + STEP; x += STEP) {
    const w = Math.min(x, wide)
    const p: XY = [at[0] + heading[1] * side * (half + w), at[1] - heading[0] * side * (half + w)]
    if (folded(rows, i, p, w) || onOther(rows[i]!, p, others, passes)) return Math.max(0, x - STEP)
  }
  return wide
}

const RAMP = 0.02
/** The pavement's height over the road: it comes down to it where it ends, so that no step stands open */
export const kerbs = (width: number[], full: (i: number) => number): number[] =>
  width.map((w, i) => (w > 0 && full(i) > 0 ? (width[i - 1] === 0 || width[i + 1] === 0 ? RAMP : full(i)) : 0))
