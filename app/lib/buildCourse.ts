import { makeCourse, resample, type Course, type Span } from './course'
import { sampleElevation } from './dem'
import { direction, offset, type LngLat } from './geo'
import { findStructures } from './streets'

/** Spans joined where the ground between them is too short to stand on */
export function mergeSpans(spans: Span[], gap: number): Span[] {
  const out: Span[] = []
  for (const [a, b] of [...spans].sort((x, y) => x[0] - y[0])) {
    const last = out.at(-1)
    if (last && a - last[1] <= gap) last[1] = Math.max(last[1], b)
    else out.push([a, b])
  }
  return out
}

const STEEP = 0.12
const LOOK_M = 60

/**
 * Tunnels with their mouths moved out to where the ground is down at the road. The map's mouth is
 * often already under the DEM's hillside, and the road would have to climb it to get in.
 * `top` is the highest ground across the road at each point.
 */
export function openMouths(tunnels: Span[], top: number[], step: number): Span[] {
  const last = top.length - 1
  const reach = Math.round(LOOK_M / step)
  const mouth = (at: number, out: -1 | 1) => {
    let found = at
    for (let d = 0; d < reach; d++) {
      const i = at + d * out
      const j = i + out
      if (j < 0 || j > last) break
      if (Math.abs(top[i]! - top[j]!) > STEEP * step) found = j
    }
    return found * step
  }
  return mergeSpans(tunnels.map(([a, b]): Span => [mouth(Math.round(a / step), -1), mouth(Math.round(b / step), 1)]), 0)
}

/** A line on the map into something to ride: heights, slopes, tunnels and bridges */
export async function buildCourse(line: LngLat[], signal?: AbortSignal): Promise<Course> {
  const r = resample(line)
  const last = r.points.length - 1
  const beside = (metres: number) =>
    r.points.map((p, i) => {
      const [e, n] = direction(r.points[Math.max(0, i - 1)]!, r.points[Math.min(last, i + 1)]!)
      return offset(p, n * metres, -e * metres)
    })
  const [all, found] = await Promise.all([sampleElevation([...r.points, ...beside(-4), ...beside(4)], r.length), findStructures(r)])
  signal?.throwIfAborted()
  const count = r.points.length
  const ele = all.slice(0, count)
  const tunnels = openMouths(found.tunnels, ele.map((h, i) => Math.max(h, all[count + i]!, all[2 * count + i]!)), r.step)
  const { bridges } = found
  return { ...makeCourse(r, ele, mergeSpans([...tunnels, ...bridges], 30)), tunnels }
}
