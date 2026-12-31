// The shape of the road along a course: where its middle runs, how wide it is, how high it lies
import { direction, type LngLat } from './geo'
import { pointAt, type Course } from './course'

/** Metres between cross-sections */
export const ROW = 2

export type Kind = 'main' | 'street' | 'lane' | 'path'
export interface Profile {
  kind: Kind
  /** Metres */
  width: number
}
/** From OpenMapTiles' class, subclass and surface */
export const profileOf = (cls: string, subclass = '', surface = ''): Profile | undefined => {
  switch (cls) {
    case 'motorway':
    case 'trunk':
    case 'primary':
      return { kind: 'main', width: 9 }
    case 'secondary':
      return { kind: 'main', width: 8 }
    case 'tertiary':
      return { kind: 'street', width: 7 }
    case 'minor':
      return { kind: 'lane', width: 4.6 }
    case 'service':
      return { kind: 'lane', width: 4 }
    case 'path':
    case 'track':
      // Footways and cycleways are paved unless they say otherwise; tracks and trails the reverse
      return surface === 'paved' || (surface !== 'unpaved' && /^(footway|pedestrian|cycleway|corridor|platform)$/.test(subclass))
        ? { kind: 'lane', width: 3.2 }
        : { kind: 'path', width: 3 }
  }
}

const BEND = [-8, -6, -4, -2, 0, 2, 4, 6, 8].map((d) => ({ d, w: Math.exp(-(d * d) / 32) }))

/** The course's line with its corners rounded, so a ribbon can follow it */
export function pathAt(c: Course, s: number): LngLat {
  // The rounding shrinks to nothing at the ends, which stay put
  const room = Math.min(1, Math.max(0, Math.min(s, c.length - s)) / 8)
  let lng = 0
  let lat = 0
  let sum = 0
  for (const { d, w } of BEND) {
    const p = pointAt(c, s + d * room)
    lng += p[0] * w
    lat += p[1] * w
    sum += w
  }
  return [lng / sum, lat / sum]
}

/** East/north unit vector along the rounded line */
export const pathHeading = (c: Course, s: number) => direction(pathAt(c, Math.max(0, s - 1.5)), pathAt(c, Math.min(c.length, s + 1.5)))

/**
 * The road's height, from the ground across it (one list per cross-section) and the course's own
 * profile: never under the ground, even along, and up in the air only where the course is well
 * clear of the ground, on a bridge.
 */
export function roadHeights(across: number[][], course: number[]): number[] {
  const top = across.map((g) => Math.max(...g))
  const at = (v: number[], i: number) => v[Math.min(v.length - 1, Math.max(0, i))]!
  const REACH = 4
  // The highest within reach, then an average over the same reach: that can't dip below the ground
  const high = top.map((_, i) => {
    let m = -Infinity
    for (let k = -REACH; k <= REACH; k++) m = Math.max(m, at(top, i + k))
    return m
  })
  return high.map((_, i) => {
    let sum = 0
    for (let k = -REACH; k <= REACH; k++) sum += at(high, i + k)
    const ground = sum / (REACH * 2 + 1)
    const gap = course[i]! - ground
    const t = Math.min(1, Math.max(0, (gap - 2.5) / 2.5))
    return ground + gap * t * t * (3 - 2 * t)
  })
}
