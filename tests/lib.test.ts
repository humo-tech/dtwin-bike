import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { makeCourse, pointAt, resample, valueAt } from '../app/lib/course'
import { encodeRide, lapsOf, readFitTrack, type Sample } from '../app/lib/fit'
import { cadenceBetween, parseCyclingPower, parseIndoorBikeData } from '../app/lib/ftms'
import { distance, offset, type LngLat } from '../app/lib/geo'
import { nextSpeed } from '../app/lib/physics'
import { readText } from '../app/lib/text'
import { Decoder, Encoder, Profile, Stream } from '@garmin/fitsdk'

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

it('reads a power meter, with cadence from its crank turns', () => {
  const v = new DataView(new ArrayBuffer(11))
  v.setUint16(0, 0x25, true) // balance, torque and crank turns
  v.setInt16(2, 243, true)
  v.setUint8(4, 100)
  v.setUint16(5, 999, true)
  v.setUint16(7, 65535, true)
  v.setUint16(9, 65024, true)
  const { power, crank } = parseCyclingPower(v)
  expect(power).toBe(243)
  expect(crank).toEqual({ turns: 65535, at: 65024 })
  // Both counters wrap: 2 turns in 1536/1024 s
  expect(cadenceBetween(crank!, { turns: 1, at: 1024 })).toBe(80)
  expect(cadenceBetween(crank!, crank!)).toBeUndefined()
  expect(parseCyclingPower(new DataView(new Uint8Array([0, 0, 200, 0]).buffer))).toEqual({ power: 200 })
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
  it('has a lap for every five kilometres, and one for the rest', () => {
    // 10 m/s for 12 km, with a pause of a minute on the way
    const long: Sample[] = Array.from({ length: 1201 }, (_, i) => ({ ...samples[0]!, t: samples[0]!.t + i * 1000 + (i > 700 ? 60_000 : 0), dist: i * 10 + (i ? 3 : 0), ele: i / 10, power: i < 500 ? 100 : 200 }))
    const { messages, errors } = new Decoder(Stream.fromByteArray(encodeRide(long, 120))).read() as any
    expect(errors).toEqual([])
    expect(messages.lapMesgs.map((l: any) => [l.messageIndex, l.totalDistance, l.lapTrigger])).toEqual([[0, 5000, 'distance'], [1, 5000, 'distance'], [2, 2003, 'sessionEnd']])
    expect(messages.lapMesgs.map((l: any) => Math.round(l.totalTimerTime))).toEqual([500, 499, 200])
    expect(messages.lapMesgs[1]).toMatchObject({ avgPower: 200, totalAscent: 50 })
    expect(messages.sessionMesgs[0]).toMatchObject({ numLaps: 3, totalDistance: 12003, totalAscent: 120 })
    // Ending just at a mark leaves no lap of nothing
    expect(lapsOf(long.slice(0, 501).map((s, i) => ({ ...s, dist: i * 10 })))).toHaveLength(1)
  })
  it('gives its track back, zipped or not', () => {
    for (const b of [bytes, zipSync({ 'a.fit': bytes })]) {
      const { line } = readFitTrack(b)
      expect(line).toHaveLength(120)
      expect(distance(line[119]!, [samples[119]!.lng, samples[119]!.lat])).toBeLessThan(0.1)
    }
  })
})

it('smooths the slope at the ends as well, and keeps their heights', () => {
  const points = Array.from({ length: 101 }, (_, i) => [139 + i * 0.0001, 35] as [number, number])
  // 5% up, with a metre of noise
  const raw = points.map((_, i) => i * 0.5 + Math.sin(i * 2.4))
  const c = makeCourse({ points, step: 10, length: 1000 }, raw)
  // The end keeps its height, noise and all: a metre out there is some 2% over the smoothing's reach
  for (const g of c.grade) expect(Math.abs(g - 5)).toBeLessThan(2.5)
  c.grade.slice(1).forEach((g, i) => expect(Math.abs(g - c.grade[i]!)).toBeLessThan(0.6))
  const level = makeCourse({ points, step: 10, length: 1000 }, points.map((_, i) => i * 0.5))
  expect(level.ele[0]).toBeCloseTo(0, 0)
  expect(level.ele.at(-1)).toBeCloseTo(50, 0)
})

describe('names in Japanese', () => {
  /** A course file whose name field holds just these bytes: an ASCII one is written, then replaced */
  const course = (name: Uint8Array) => {
    const encoder = new Encoder()
    const write = (num: number, fields: Record<string, unknown>) => encoder.onMesg(num, fields as never)
    write(Profile.MesgNum.FILE_ID!, { type: 'course', manufacturer: 'development', product: 1, serialNumber: 1, timeCreated: new Date(1.7e12) })
    write(Profile.MesgNum.COURSE!, { name: '#'.repeat(name.length), sport: 'cycling' })
    for (let i = 0; i < 3; i++) write(Profile.MesgNum.RECORD!, { timestamp: new Date(1.7e12 + i * 1000), positionLat: 42e7 + i * 1000, positionLong: 166e7 })
    const bytes = encoder.close()
    bytes.set(name, bytes.findIndex((_, i) => name.every((_, k) => bytes[i + k] === 0x23)))
    return readFitTrack(bytes).name
  }
  const utf8 = (s: string) => new TextEncoder().encode(s)

  it('reads UTF-8', () => expect(course(utf8('箱根 ヒルクライム🚴'))).toBe('箱根 ヒルクライム🚴'))
  it('reads one cut off in the middle of a character', () => expect(course(utf8('箱根峠').slice(0, 8))).toBe('箱根'))
  it('reads Shift_JIS', () => expect(course(new Uint8Array([0x94, 0xa0, 0x8d, 0xaa, 0x93, 0xbb, 0x83, 0x5c]))).toBe('箱根峠ソ'))
  it('has none where the letters were lost before', () => expect(course(utf8('??? ___'))).toBeUndefined())
  it('reads text files either way', () => {
    expect(readText(utf8('\ufeff箱根'))).toBe('箱根')
    expect(readText(new Uint8Array([0x94, 0xa0, 0x8d, 0xaa]))).toBe('箱根')
  })
})
