import { describe, expect, it } from 'vitest'
import { makeCourse, pointAt, resample, type Course } from '../app/lib/course'
import { encodeRide, readFitRide, type Sample } from '../app/lib/fit'
import { distance, offset, type LngLat } from '../app/lib/geo'
import { Replay, fits, lineOf, placed, suits } from '../app/lib/replay'

const A: LngLat = [139.1, 35.23]
const over = (line: LngLat[]) => { const r = resample(line); return makeCourse(r, r.points.map((_, i) => i * 0.1)) }
const straight = over([A, offset(A, 3000, 0)])
const square = over([A, offset(A, 500, 0), offset(A, 500, 500), offset(A, 0, 500), A])
/** At 8 m/s, a sample every 1.016 s, as the page makes them; `rest` is a pause after that many */
const ride = (c: Course, n: number, rest = Infinity): Sample[] => Array.from({ length: n }, (_, i) => {
  const dist = i * 8 * 1.016
  const [lng, lat] = pointAt(c, dist % c.length)
  return { t: 1.7e12 + Math.round(i * 1016) + (i > rest ? 90_000 : 0), lng, lat, ele: 5, dist, speed: 8, power: 100 + i, cadence: 80, hr: 120 }
})

describe('Replay', () => {
  it('reads back what was written, and knows its own', () => {
    const samples = ride(straight, 200)
    const back = readFitRide(encodeRide(samples, 12))
    expect(back).toMatchObject({ own: true, climb: 12 })
    expect(back.samples).toHaveLength(200)
    expect(back.samples[150]).toMatchObject({ power: 250, hr: 120, cadence: 80 })
    expect(back.samples[150]!.dist).toBeCloseTo(samples[150]!.dist, 1)
  })
  it('goes as evenly as the ride did, though files keep whole seconds', () => {
    const { samples } = readFitRide(encodeRide(ride(straight, 300), 0))
    const r = new Replay(straight, samples)
    const paces = Array.from({ length: 2600 }, (_, i) => (r.at(15 + (i + 1) * 0.1).s - r.at(15 + i * 0.1).s) / 0.1)
    expect(Math.min(...paces)).toBeGreaterThan(7)
    expect(Math.max(...paces)).toBeLessThan(9)
  })
  it('leaves the pauses out', () => {
    expect(new Replay(straight, ride(straight, 200, 100)).duration).toBeCloseTo(199 * 1.016, 0)
  })
  it('finds when a place was passed, on a loop on the same lap', () => {
    const r = new Replay(straight, ride(straight, 300))
    expect(r.at(r.timeAt(1000, 0)).s).toBeCloseTo(1000, 0)
    expect(r.timeAt(2990, 0)).toBe(r.duration) // Never got there
    const laps = new Replay(square, ride(square, 600)) // 4876 m: two laps and a bit
    const second = laps.timeAt(300, 300)
    expect(laps.at(300).lap).toBe(2)
    expect(laps.at(second)).toMatchObject({ lap: 2 })
    expect(laps.at(second).s).toBeCloseTo(300, 0)
    expect(laps.at(laps.timeAt(1500, laps.duration)).lap).toBe(2) // The third didn't get there
  })
  it('tells the course it was ridden on from another', () => {
    expect(fits(square, ride(square, 600))).toBe(true)
    expect(fits(straight, ride(square, 600))).toBe(false)
    expect(fits(over([...square.points].reverse()), ride(square, 600))).toBe(false)
  })
  it('goes along a plan that was given up half way, whoever recorded it', () => {
    const half = ride(straight, 180)
    expect(new Replay(straight, half).left).toBeCloseTo(3000 - 179 * 8 * 1.016, 0)
    // A watch started 300 m on, its metres a little long and its places rough
    const watch = ride(straight, 250).slice(37).map((s, i) => {
      const [lng, lat] = offset([s.lng, s.lat], Math.sin(i) * 6, 8)
      return { ...s, lng, lat, dist: (s.dist - 300) * 1.01 }
    })
    expect(suits(straight, watch)).toBe(true)
    const r = new Replay(straight, watch)
    expect(Math.abs(r.at(0).s - 300)).toBeLessThan(20)
    expect(Math.abs(r.left - (3000 - 249 * 8 * 1.016))).toBeLessThan(20)
    expect(suits(over([offset(A, 3000, 0), A]), watch)).toBe(false)
    expect(suits(square, watch)).toBe(false)
  })
  it('puts a ride whose metres are off, and its places rough, on its own course', () => {
    const samples = ride(straight, 300).map((s, i) => {
      const [lng, lat] = offset([s.lng, s.lat], Math.sin(i * 2.1) * 4, Math.cos(i * 1.7) * 4)
      return { ...s, lng, lat, dist: s.dist * (1 + 0.02 * Math.sin(i / 60)) }
    })
    const c = over([A, offset(A, 299 * 8 * 1.016, 0)])
    const at = placed(c, samples)
    at.forEach((s, i) => {
      if (i) expect(s).toBeGreaterThanOrEqual(at[i - 1]!)
      expect(Math.abs(s - i * 8 * 1.016)).toBeLessThan(25)
    })
    expect(lineOf(samples).length).toBeGreaterThan(250)
    expect(distance(pointAt(c, at[150]!), [samples[150]!.lng, samples[150]!.lat])).toBeLessThan(20)
  })
})
