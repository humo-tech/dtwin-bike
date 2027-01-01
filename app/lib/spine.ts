// The ridden road as the streets round it see it
import { atAlong, nearestOn, type Line, type XY } from './crossroads'

/** The ridden road, a cross-section every row */
export interface Spine {
  at: XY[]
  heading: XY[]
  height: number[]
  half: number[]
  /** Metres along the course */
  s: number[]
  /** Whether a street may be joined to it here (not in a tunnel or up on a bridge) */
  level: boolean[]
  /** The rows this stretch answers for: a street belongs to whichever is nearest */
  own: (row: number) => boolean
  /** The course in the stretches before and after this one, where it comes by again, as in a hairpin */
  next?: Line[]
}

export function nearestRow(spine: Spine, p: XY): { row: number; d: number } {
  let row = 0
  let least = Infinity
  for (let i = 0; i < spine.at.length; i++) {
    const d = (spine.at[i]![0] - p[0]) ** 2 + (spine.at[i]![1] - p[1]) ** 2
    if (d < least) {
      least = d
      row = i
    }
  }
  return { row, d: Math.sqrt(least) }
}

/** The ridden road nearest to a place, between its rows too: how far its middle is, and how high it lies there */
export function onSpine(spine: Spine, p: XY): { row: number; d: number; height: number } {
  const { row, d } = nearestRow(spine, p)
  const out = { row, d, height: spine.height[row]! }
  for (const [i, j] of [[row - 1, row], [row, row + 1]] as const) {
    const [a, b] = [spine.at[i], spine.at[j]]
    if (!a || !b) continue
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    const off = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t)
    if (off < out.d) Object.assign(out, { d: off, height: spine.height[i]! + (spine.height[j]! - spine.height[i]!) * t })
  }
  return out
}

/** Whether a street running along `h`, `d` from the middle of a row, is the ridden road itself there */
export const ridden = (spine: Spine, h: XY, half: number, d: number, row: number) =>
  Math.abs(h[0] * spine.heading[row]![0] + h[1] * spine.heading[row]![1]) > 0.9 && d < spine.half[row]! + half * 0.5

/** Whether it's the ridden road of the next stretch, which draws it itself */
export const riddenNext = (spine: Spine, p: XY, h: XY, half: number) =>
  !!spine.next?.some((l) => {
    const { s, d } = nearestOn(l, p)
    if (d > l.profile.width * 0.4) return false
    const [e, n] = headingAt(l, s, 2)
    return Math.abs(h[0] * e + h[1] * n) > 0.9
  })

/** A street's own points and some between, each with its heading */
export function stationsOf(line: Line, step = 6): { p: XY; h: XY }[] {
  const end = line.along.at(-1)!
  const marks = [...line.along]
  for (let s = step; s < end; s += step) marks.push(s)
  return marks.sort((a, b) => a - b).map((s) => ({ p: atAlong(line, s), h: headingAt(line, s, 1.5) }))
}

export function headingAt(line: Line, s: number, reach: number): XY {
  const [a, b] = [atAlong(line, Math.max(0, s - reach)), atAlong(line, Math.min(line.along.at(-1)!, s + reach))]
  const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
  return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]
}
