// A loop of a wanted length from one point: a ring of made-up points is routed on real roads, and
// drawn larger or smaller until the length comes out right
import { resample } from './course'
import { distance, offset, type LngLat } from './geo'
import { missed, withoutSpurs } from './outline'

/** Points on the ring, the start among them */
const CORNERS = 5
/** Roads are about this much longer than the ring */
const WINDING = 1.35
/** Near enough to the wanted length */
const CLOSE = 0.06
/** Roads ridden twice, as a share, that still make a loop */
const TWICE = 0.15
/** The routing server is a public one */
const ASKS = 8
const PER_RING = 4
/** Nobody asked for the made-up points, so even long trips out to them and back go */
const SPUR_M = 5000
const SAME_M = 12

export interface Loop {
  line: LngLat[]
  length: number
  /** 0..1: how much of it is ridden twice */
  twice: number
  /** On the line, to take hold of it by; the first is the start and so is the last */
  points: LngLat[]
}

/** How much of a line runs along itself */
export function twiceShare(line: LngLat[]): number {
  const { points, step } = resample(line)
  const o = points[0]!
  const ky = 111_195
  const kx = ky * Math.cos((o[1] * Math.PI) / 180)
  const cells = new Map<string, number[]>()
  const cell = (p: LngLat) => [Math.floor(((p[0] - o[0]) * kx) / SAME_M), Math.floor(((p[1] - o[1]) * ky) / SAME_M)] as const
  points.forEach((p, i) => {
    const key = cell(p).join('/')
    cells.set(key, [...(cells.get(key) ?? []), i])
  })
  const apart = 200 / step
  const again = points.filter((p, i) => {
    const [x, y] = cell(p)
    for (const dx of [-1, 0, 1]) for (const dy of [-1, 0, 1]) {
      if (cells.get(`${x + dx}/${y + dy}`)?.some((j) => Math.abs(i - j) > apart && distance(p, points[j]!) < SAME_M)) return true
    }
    return false
  })
  return again.length / points.length
}

/** The ring's points, from the start round to it again. `bearing` (radians) is where its middle lies */
export function ring(start: LngLat, metres: number, bearing: number): LngLat[] {
  const r = metres / (2 * Math.PI)
  const inner = Array.from({ length: CORNERS - 1 }, (_, k) => {
    const a = bearing + Math.PI + ((k + 1) * 2 * Math.PI) / CORNERS
    return offset(start, r * (Math.sin(bearing) + Math.sin(a)), r * (Math.cos(bearing) + Math.cos(a)))
  })
  return [start, ...inner, start]
}

export async function findLoop(start: LngLat, metres: number, bearing: number, route: (points: LngLat[]) => Promise<LngLat[]>, signal?: AbortSignal): Promise<Loop> {
  let best: (Loop & { score: number }) | undefined
  let failure: unknown
  let asks = 0
  // The golden angle: each new ring lies well away from those before
  for (let turn = bearing; asks < ASKS; turn += 2.4) {
    let size = metres / WINDING
    let dropped: number[] = []
    for (let k = 0; k < PER_RING && asks < ASKS; k++) {
      const points = ring(start, size, turn).filter((_, i) => !dropped.includes(i))
      let line: LngLat[]
      asks++
      try {
        line = withoutSpurs(await route(points), SPUR_M)
      } catch (e) {
        signal?.throwIfAborted()
        // Out at sea, most likely
        failure = e
        break
      }
      const { length, points: even } = resample(line)
      const twice = twiceShare(line)
      const off = Math.abs(length / metres - 1)
      const score = off + Math.max(0, twice - TWICE / 2)
      if (!best || score < best.score) {
        const at = (i: number) => even[Math.round((i * (even.length - 1)) / CORNERS)]!
        best = { line, length, twice, score, points: [start, ...Array.from({ length: CORNERS - 1 }, (_, i) => at(i + 1)), start] }
      }
      if (off < CLOSE) {
        if (twice < TWICE) return best
        break
      }
      // A point no road goes near only makes for detours
      if (!dropped.length) dropped = missed(line, points).filter((i) => i > 0 && i < CORNERS).slice(0, CORNERS - 3)
      size *= Math.max(0.5, Math.min(1.8, metres / length))
    }
  }
  if (!best) throw failure
  return best
}
