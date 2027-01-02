// A recorded ride played over: where the rider was at any moment, smoothly, and when they were at any place
import { pointAt, type Course } from './course'
import type { Sample } from './fit'
import { distance, type LngLat } from './geo'

const START_M = 60
/** Further off than this it's another road */
const NEAR_M = 25
/** A watch's track on the road it followed */
const ALONG_M = 40
const PAUSE_S = 5
/** Samples to either side over which the clock, and the place, are evened out */
const EVEN = 10
const SETTLE = 30

export const isLoop = (c: Course) => distance(c.points[0]!, c.points.at(-1)!) < START_M

/** Whether the ride was ridden on this course, from its start: rides begin there, and go round if it's a loop */
export function fits(c: Course, samples: Sample[], loop = isLoop(c)): boolean {
  const last = samples.at(-1)!.dist
  if (!loop && last > c.length + NEAR_M) return false
  const LOOKS = 24
  let off = 0
  for (let k = 0; k <= LOOKS; k++) {
    const { lng, lat, dist } = samples[Math.round((k / LOOKS) * (samples.length - 1))]!
    if (distance(pointAt(c, loop ? dist % c.length : dist), [lng, lat]) > NEAR_M) off++
  }
  // Where a loop closes, a look may fall on the gap
  return off <= 2
}

const evened = (v: number[], reach: number) => {
  const sums = [0]
  for (const x of v) sums.push(sums.at(-1)! + x)
  return v.map((_, i) => {
    // As far to one side as to the other, so that the ends stay where they are
    const r = Math.min(reach, i, v.length - 1 - i)
    return (sums[i + r + 1]! - sums[i - r]!) / (2 * r + 1)
  })
}

/** Where on the course a ride begins that needn't have begun where it does: near there, and going the same way */
function startOn(c: Course, samples: Sample[]): number {
  const AWAY = 200
  const first = samples[0]!
  const then = samples.find((s) => s.dist - first.dist >= AWAY) ?? samples.at(-1)!
  let [best, least] = [0, Infinity]
  for (let s = 0; s <= c.length; s += 10) {
    const far = distance(pointAt(c, s), [first.lng, first.lat]) + distance(pointAt(c, s + then.dist - first.dist), [then.lng, then.lat])
    if (far < least - 1) [best, least] = [s, far]
  }
  return best
}

/**
 * How far along the course each sample is. The metres ridden say how far it is from one to the next; they drift
 * from the course's, so now and again the place puts them right. A course made out of the ride itself is as long
 * as the ride; one that was `planned` may go on beyond it.
 */
export function placed(c: Course, samples: Sample[], planned = false): number[] {
  const scale = planned ? 1 : c.length / Math.max(1, samples.at(-1)!.dist - samples[0]!.dist)
  const from = planned ? startOn(c, samples) : 0
  const ridden = samples.map((s) => from + (s.dist - samples[0]!.dist) * scale)
  let ahead = 0
  const offs = samples.map((s, i) => {
    const guess = ridden[i]! + ahead
    let [best, near] = [guess, Infinity]
    for (let d = -60; d <= 60; d += 5) {
      const at = Math.max(0, Math.min(c.length, guess + d))
      // Of two passes of one road, the one that's due
      const far = distance(pointAt(c, at), [s.lng, s.lat]) + Math.abs(d) * 0.15
      if (far < near) [best, near] = [at, far]
    }
    ahead += (best - guess) * 0.2
    return best - ridden[i]!
  })
  let most = 0
  return evened(offs, SETTLE).map((off, i) => (most = Math.max(most, Math.min(c.length, ridden[i]! + off))))
}

/** Whether the ride went along this course, though it may not have been ridden on it, or not to the end */
export function suits(c: Course, samples: Sample[]): boolean {
  if (fits(c, samples)) return true
  const looked = samples.filter((_, i) => i % 5 === 0)
  const at = placed(c, looked, true)
  const near = looked.filter((s, i) => distance(pointAt(c, at[i]!), [s.lng, s.lat]) < ALONG_M).length
  return near > looked.length * 0.9 && at.at(-1)! - at[0]! > (looked.at(-1)!.dist - looked[0]!.dist) * 0.9
}

export interface Now {
  /** Metres along the course, and ridden in all */
  s: number
  odo: number
  lap: number
  /** m/s */
  speed: number
  power: number
  cadence?: number
  hr?: number
}

export class Replay {
  /** Seconds ridden at each sample, without the pauses */
  private t: number[]
  /** Metres from the start of the first lap */
  private u: number[]
  private loop: boolean
  readonly hasPower: boolean

  /** `ridden` when the course was made out of the ride itself */
  constructor(private course: Course, readonly samples: Sample[], ridden = false) {
    this.loop = !ridden && isLoop(course) && fits(course, samples)
    const own = !ridden && fits(course, samples)
    const gaps = samples.map((b, i) => {
      if (!i) return 0
      const a = samples[i - 1]!
      const dt = (b.t - a.t) / 1000
      // Some devices write only now and then; standing still is a pause
      return dt < PAUSE_S || (b.dist - a.dist) / dt > 1 ? Math.max(0, dt) : 1
    })
    let sum = 0
    const clock = gaps.map((g) => (sum += g))
    // Files keep whole seconds: now and then one is left out, and the rider would seem to falter
    this.t = gaps.filter((g) => g > 2.5).length < samples.length / 20 ? evened(clock, EVEN) : clock
    this.u = own ? samples.map((s) => s.dist) : placed(course, samples, !ridden)
    this.hasPower = samples.some((s) => s.power > 0)
  }

  get duration() {
    return this.t.at(-1)!
  }

  /** Every sample with its place on the course */
  places(): [s: number, sample: Sample][] {
    return this.samples.map((sample, i) => [this.along(this.u[i]!).s, sample])
  }

  /** Metres of the course that were still to come when the ride ended */
  get left() {
    return this.loop ? 0 : this.course.length - this.u.at(-1)!
  }

  private along(u: number): { s: number; lap: number } {
    const { length } = this.course
    if (!this.loop) return { s: Math.max(0, Math.min(length, u)), lap: 1 }
    const lap = Math.floor(u / length)
    return { s: u - lap * length, lap: lap + 1 }
  }

  at(time: number): Now {
    const { t, u, samples } = this
    const last = samples.length - 1
    const x = Math.max(0, Math.min(this.duration, time))
    let [lo, hi] = [0, last]
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1
      if (t[mid]! <= x) lo = mid
      else hi = mid
    }
    const long = t[hi]! - t[lo]!
    const k = long > 0 ? (x - t[lo]!) / long : 1
    // A curve through the samples that never turns back: as fast at each as between its neighbours, within reason
    const rise = u[hi]! - u[lo]!
    const pace = (i: number) => {
      const [a, b] = [Math.max(0, i - 1), Math.min(last, i + 1)]
      return Math.min(3 * rise, t[b]! > t[a]! ? ((u[b]! - u[a]!) / (t[b]! - t[a]!)) * long : 0)
    }
    const [m, n] = [pace(lo), pace(hi)]
    const at = u[lo]! + m * k + (3 * rise - 2 * m - n) * k * k + (m + n - 2 * rise) * k ** 3
    const [a, b] = [samples[lo]!, samples[hi]!]
    const near = k < 0.5 ? a : b
    return { ...this.along(at), odo: a.dist + (b.dist - a.dist) * k, speed: a.speed + (b.speed - a.speed) * k, power: near.power, cadence: near.cadence, hr: near.hr }
  }

  /** When the rider was at `s`: on the lap they're on at `time`, or the nearest on which they got there */
  timeAt(s: number, time: number): number {
    const { t, u } = this
    const end = u.at(-1)!
    let want = s
    if (this.loop) {
      const { length } = this.course
      want += (this.at(time).lap - 1) * length
      while (want > end && want >= length) want -= length
    }
    const i = u.findIndex((v) => v >= want)
    if (i < 0) return this.duration
    if (!i) return 0
    const rise = u[i]! - u[i - 1]!
    return t[i - 1]! + (rise > 0 ? (want - u[i - 1]!) / rise : 1) * (t[i]! - t[i - 1]!)
  }
}

/** The line of a ride, without the places where it stood still */
export function lineOf(samples: Sample[]): LngLat[] {
  const line: LngLat[] = []
  for (const { lng, lat } of samples) if (!line.length || distance(line.at(-1)!, [lng, lat]) > 2) line.push([lng, lat])
  return line
}
