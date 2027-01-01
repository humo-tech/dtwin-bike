import { Decoder, Encoder, Profile, Stream } from '@garmin/fitsdk'
import { unzipSync } from 'fflate'
import type { LngLat } from './geo'
import { nameOf, readText } from './text'

export interface Sample {
  /** Epoch ms */
  t: number
  lng: number
  lat: number
  ele: number
  /** Metres ridden */
  dist: number
  /** m/s */
  speed: number
  power: number
  cadence?: number
  hr?: number
}

const SEMI = 2 ** 31 / 180

/** A ride as a FIT activity (a virtual ride), as Garmin Connect's file import takes it */
export function encodeRide(samples: Sample[], climb: number): Uint8Array {
  const first = samples[0]
  const last = samples.at(-1)
  if (!first || !last || samples.length < 2) throw new Error('記録が短すぎます')
  const encoder = new Encoder()
  // The SDK's types leave out the messages' fields
  const write = (num: number | undefined, fields: Record<string, unknown>) => encoder.onMesg(num!, fields as never)
  const M = Profile.MesgNum
  const start = new Date(first.t)
  const end = new Date(last.t)
  // Paused time leaves gaps between the 1 s samples
  let timer = 0
  for (let i = 1; i < samples.length; i++) {
    const dt = (samples[i]!.t - samples[i - 1]!.t) / 1000
    if (dt < 5) timer += dt
  }
  const mean = (f: (s: Sample) => number | undefined) => {
    const v = samples.map(f).filter((x): x is number => x !== undefined)
    return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : undefined
  }
  const max = (f: (s: Sample) => number | undefined) => {
    let m: number | undefined
    for (const s of samples) {
      const v = f(s)
      if (v !== undefined && (m === undefined || v > m)) m = v
    }
    return m
  }
  const defined = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined))

  write(M.FILE_ID, { type: 'activity', manufacturer: 'development', product: 1, serialNumber: 1, timeCreated: start })
  write(M.EVENT, { timestamp: start, event: 'timer', eventType: 'start' })
  for (const s of samples) {
    write(
      M.RECORD,
      defined({
        timestamp: new Date(s.t),
        positionLat: Math.round(s.lat * SEMI),
        positionLong: Math.round(s.lng * SEMI),
        altitude: s.ele,
        enhancedAltitude: s.ele,
        distance: s.dist,
        speed: s.speed,
        enhancedSpeed: s.speed,
        power: Math.round(s.power),
        cadence: s.cadence === undefined ? undefined : Math.round(s.cadence),
        heartRate: s.hr,
      }),
    )
  }
  write(M.EVENT, { timestamp: end, event: 'timer', eventType: 'stopAll' })
  const summary = defined({
    timestamp: end,
    startTime: start,
    startPositionLat: Math.round(first.lat * SEMI),
    startPositionLong: Math.round(first.lng * SEMI),
    totalElapsedTime: (last.t - first.t) / 1000,
    totalTimerTime: timer,
    totalDistance: last.dist - first.dist,
    totalAscent: Math.round(climb),
    avgPower: mean((s) => s.power),
    maxPower: Math.round(max((s) => s.power)!),
    avgCadence: mean((s) => s.cadence),
    avgHeartRate: mean((s) => s.hr),
    maxHeartRate: max((s) => s.hr),
    enhancedAvgSpeed: timer ? (last.dist - first.dist) / timer : 0,
    enhancedMaxSpeed: max((s) => s.speed),
    sport: 'cycling',
    subSport: 'virtualActivity',
  })
  write(M.LAP, { ...summary, messageIndex: 0 })
  write(M.SESSION, { ...summary, messageIndex: 0, firstLapIndex: 0, numLaps: 1, trigger: 'activityEnd' })
  write(M.ACTIVITY, {
    timestamp: end,
    // Local wall clock, in FIT's seconds since 1989-12-31
    localTimestamp: Math.round(end.getTime() / 1000) - 631065600 - end.getTimezoneOffset() * 60,
    totalTimerTime: timer,
    numSessions: 1,
    type: 'manual',
  })
  return encoder.close()
}

/** The SDK takes every text for UTF-8 and drops what isn't; this reads those bytes for itself */
function textAware(stream: Stream): Stream {
  const s = stream as unknown as { position: number; slice: (a: number, b: number) => ArrayBuffer; readValue: (type: number, size: number, opts?: object) => unknown }
  const read = s.readValue.bind(stream)
  const STRING = 0x07
  s.readValue = (type, size, opts) => {
    const from = s.position
    const value = read(type, size, opts)
    if (type !== STRING) return value
    const bytes = new Uint8Array(s.slice(from, from + size))
    const end = bytes.indexOf(0)
    return readText(end < 0 ? bytes : bytes.subarray(0, end)) || null
  }
  return stream
}

/** The track in a FIT activity or course, or in a ZIP holding one (Garmin's downloads) */
export function readFitTrack(bytes: Uint8Array): { line: LngLat[]; name?: string } {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const file = Object.entries(unzipSync(bytes)).find(([n]) => n.toLowerCase().endsWith('.fit'))
    if (!file) throw new Error('ZIP の中に FIT ファイルがありません')
    bytes = file[1]
  }
  const decoder = new Decoder(textAware(Stream.fromByteArray(bytes)))
  if (!decoder.isFIT()) throw new Error('FIT ファイルではありません')
  const { messages } = decoder.read() as {
    messages: { recordMesgs?: { positionLat?: number; positionLong?: number }[]; courseMesgs?: { name?: string }[] }
  }
  const line: LngLat[] = []
  for (const r of messages.recordMesgs ?? []) {
    if (r.positionLat !== undefined && r.positionLong !== undefined) line.push([r.positionLong / SEMI, r.positionLat / SEMI])
  }
  if (line.length < 2) throw new Error('GPS の軌跡が入っていません（室内の記録？）')
  return { line, name: nameOf(messages.courseMesgs?.[0]?.name) }
}
