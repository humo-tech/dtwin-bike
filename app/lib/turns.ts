// The corners and bends of a course worth a sign: where, which way, and how sharp
import type { Course } from './course'
import { pathHeading } from './roadPath'

export interface Turn {
  /** Metres along: where the road begins to turn, and is straight again */
  from: number
  to: number
  /** Degrees in all, left positive */
  angle: number
}

const STEP = 4
/** The road turns at least SHARP degrees within WINDOW metres */
const WINDOW = 32
const SHARP = 42

export function findTurns(c: Course): Turn[] {
  const n = Math.floor(c.length / STEP)
  // Heading at every step, without jumps of a full circle
  const heading: number[] = []
  for (let i = 0; i <= n; i++) {
    const [e, north] = pathHeading(c, i * STEP)
    let a = (Math.atan2(north, e) * 180) / Math.PI
    const last = heading[i - 1] ?? a
    a += Math.round((last - a) / 360) * 360
    heading.push(a)
  }
  const half = WINDOW / STEP / 2
  const at = (i: number) => heading[Math.max(0, Math.min(n, i))]!
  const bend = heading.map((_, i) => at(i + half) - at(i - half))
  const out: Turn[] = []
  for (let i = 0; i <= n; i++) {
    if (Math.abs(bend[i]!) < SHARP) continue
    const way = Math.sign(bend[i]!)
    let j = i
    while (j < n && bend[j + 1]! * way >= SHARP) j++
    // Out from there to where it's all but straight
    let a = i
    let b = j
    while (a > 0 && (at(a) - at(a - 1)) * way > 1.5) a--
    while (b < n && (at(b + 1) - at(b)) * way > 1.5) b++
    // The window sees the corner before the road gets to it
    while (a < b && (at(a + 1) - at(a)) * way <= 1.5) a++
    while (b > a && (at(b) - at(b - 1)) * way <= 1.5) b--
    const last = out.at(-1)
    if (last && Math.sign(last.angle) === way && a * STEP - last.to < 12) Object.assign(last, { to: b * STEP, angle: at(b) - at(last.from / STEP) })
    else out.push({ from: a * STEP, to: b * STEP, angle: at(b) - at(a) })
    i = Math.max(i, j)
  }
  return out
}

/** Where the sign before a turn goes, and what distance it gives; none if there's no room */
export function warnAt(turns: Turn[], i: number): { s: number; metres: number } | undefined {
  const clear = i ? turns[i - 1]!.to + 6 : 2
  const s = Math.max(clear, turns[i]!.from - 50)
  const metres = Math.round((turns[i]!.from - s) / 10) * 10
  return metres >= 20 ? { s, metres } : undefined
}
