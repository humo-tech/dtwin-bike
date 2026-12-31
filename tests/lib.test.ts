import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { makeCourse, pointAt, resample, valueAt } from '../app/lib/course'
import { encodeRide, readFitTrack, type Sample } from '../app/lib/fit'
import { parseIndoorBikeData } from '../app/lib/ftms'
import { cumulative, distance, offset, type LngLat } from '../app/lib/geo'
import { nextSpeed } from '../app/lib/physics'
import { parseBRouter } from '../app/lib/routing'
import { Decoder, Stream } from '@garmin/fitsdk'

const A: LngLat = [139.1, 35.23]
const rider = { mass: 83, crr: 0.004, cda: 0.32 }

describe('course', () => {
  const r = resample([A, offset(A, 1000, 0), offset(A, 1000, 1000)])
  it('resamples evenly and keeps the ends', () => {
    expect(r.length).toBeCloseTo(2000, 0)
    expect(r.points).toHaveLength(201)
    expect(distance(r.points.at(-1)!, offset(A, 1000, 1000))).toBeLessThan(0.01)
  })
  it('keeps a steady 5% slope at 5%', () => {
    const c = makeCourse(r, r.points.map((_, i) => i * r.step * 0.05))
    for (const g of c.grade) expect(g).toBeCloseTo(5, 5)
    expect(c.climb).toBeCloseTo(100, 0)
    expect(valueAt(c, c.ele, 1005)).toBeCloseTo(50.25, 1)
    expect(distance(pointAt(c, 500), offset(A, 500, 0))).toBeLessThan(0.5)
  })
  it('rides a tunnel through the hill, not over it', () => {
    const hill = r.points.map((_, i) => (i > 50 && i < 100 ? 200 : 10))
    const c = makeCourse(r, hill, [[500, 1000]])
    expect(Math.max(...c.ele)).toBeCloseTo(10, 5)
  })
})

it('reaches a believable speed: 200 W on the flat, and up 8%', () => {
  const settle = (grade: number) => {
    let v = 0
    for (let i = 0; i < 6000; i++) v = nextSpeed(v, 200, grade, 0.1, rider)
    return v * 3.6
  }
  expect(settle(0)).toBeGreaterThan(31)
  expect(settle(0)).toBeLessThan(36)
  expect(settle(8)).toBeGreaterThan(9)
  expect(settle(8)).toBeLessThan(11.5)
})

it('reads FTMS indoor bike data', () => {
  const v = new DataView(new ArrayBuffer(8))
  v.setUint16(0, 0x44, true)
  v.setUint16(2, 3050, true)
  v.setUint16(4, 180, true)
  v.setInt16(6, 215, true)
  expect(parseIndoorBikeData(v)).toEqual({ speed: 30.5, cadence: 90, power: 215 })
})

it('finds bridges and tunnels in BRouter messages', () => {
  const line = [0, 100, 200, 300, 400].map((e) => offset(A, e, 0).map((v) => Math.round(v * 1e6) / 1e6) as LngLat)
  const row = (i: number, tags: string) => [String(Math.round(line[i]![0] * 1e6)), String(Math.round(line[i]![1] * 1e6)), tags]
  const { spans } = parseBRouter({
    features: [
      {
        geometry: { coordinates: line },
        properties: {
          messages: [['Longitude', 'Latitude', 'WayTags'], row(1, 'highway=primary'), row(2, 'highway=primary tunnel=yes'), row(3, 'highway=primary bridge=yes'), row(4, 'highway=primary bridge=no')],
        },
      },
    ],
  })
  const cum = cumulative(line)
  expect(spans).toEqual([[cum[1], cum[3]]])
})

describe('FIT', () => {
  const samples: Sample[] = Array.from({ length: 120 }, (_, i) => {
    const [lng, lat] = offset(A, i * 8, 0)
    // A one-minute pause half way
    return { t: Date.UTC(2026, 11, 31, 3) + i * 1000 + (i >= 60 ? 60_000 : 0), lng, lat, ele: 50 + i * 0.1, dist: i * 8, speed: 8, power: 200, cadence: 85, hr: 140 }
  })
  const bytes = encodeRide(samples, 12)
  it('survives a round trip', () => {
    const d = new Decoder(Stream.fromByteArray(bytes))
    expect(d.checkIntegrity()).toBe(true)
    const { messages, errors } = d.read() as any
    expect(errors).toEqual([])
    expect(messages.recordMesgs).toHaveLength(120)
    const rec = messages.recordMesgs[119]
    expect(rec).toMatchObject({ power: 200, cadence: 85, heartRate: 140 })
    expect(rec.timestamp.getTime()).toBe(samples[119]!.t)
    expect(rec.enhancedAltitude).toBeCloseTo(61.9, 0)
    expect(messages.sessionMesgs[0]).toMatchObject({ sport: 'cycling', subSport: 'virtualActivity', totalDistance: 952, totalTimerTime: 118, totalElapsedTime: 179 })
  })
  it('gives its track back, zipped or not', () => {
    for (const b of [bytes, zipSync({ 'a.fit': bytes })]) {
      const { line } = readFitTrack(b)
      expect(line).toHaveLength(120)
      expect(distance(line[119]!, [samples[119]!.lng, samples[119]!.lat])).toBeLessThan(0.1)
    }
  })
})
