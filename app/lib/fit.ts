import { Decoder, Encoder, Profile, Stream } from '@garmin/fitsdk'
import { unzipSync } from 'fflate'
import { distance, type LngLat } from './geo'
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
const LAP_M = 5000

interface Lap {
  /** Epoch ms and metres ridden, to the very metre: between two samples, as a rule */
  from: { t: number; dist: number }
  to: { t: number; dist: number }
  samples: Sample[]
  /** Seconds ridden, without the pauses */
  timer: number
}

/** A lap for every five kilometres ridden, and one for what's left */
export function lapsOf(samples: Sample[]): Lap[] {
  const end = samples.at(-1)!
  const laps: Lap[] = []
  let lap: Lap = { from: samples[0]!, to: end, samples: [samples[0]!], timer: 0 }
  for (let i = 1; i < samples.length; i++) {
    const [a, b] = [samples[i - 1]!, samples[i]!]
    // Paused time leaves gaps between the 1 s samples
    const riding = b.t - a.t < 5000
    let t = a.t
    for (let mark = (Math.floor(a.dist / LAP_M) + 1) * LAP_M; mark <= b.dist && mark < end.dist; mark += LAP_M) {
      const at = { t: a.t + ((b.t - a.t) * (mark - a.dist)) / (b.dist - a.dist), dist: mark }
      if (riding) lap.timer += (at.t - t) / 1000
      t = at.t
      laps.push({ ...lap, to: at })
      lap = { from: at, to: end, samples: [], timer: 0 }
    }
    if (riding) lap.timer += (b.t - t) / 1000
    lap.samples.push(b)
  }
  return [...laps, lap]
}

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
  const laps = lapsOf(samples)
  const timer = laps.reduce((sum, l) => sum + l.timer, 0)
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
  const summary = ({ from, to, samples, timer }: Lap, climb: number) => {
    const all = (f: (s: Sample) => number | undefined) => samples.map(f).filter((x): x is number => x !== undefined)
    const mean = (f: (s: Sample) => number | undefined) => {
      const v = all(f)
      return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : undefined
    }
    const max = (f: (s: Sample) => number | undefined) => all(f).reduce<number | undefined>((m, v) => (m === undefined || v > m ? v : m), undefined)
    const [a, b] = [samples[0] ?? first, samples.at(-1) ?? last]
    return defined({
      timestamp: new Date(to.t),
      startTime: new Date(from.t),
      startPositionLat: Math.round(a.lat * SEMI),
      startPositionLong: Math.round(a.lng * SEMI),
      endPositionLat: Math.round(b.lat * SEMI),
      endPositionLong: Math.round(b.lng * SEMI),
      totalElapsedTime: (to.t - from.t) / 1000,
      totalTimerTime: timer,
      totalDistance: to.dist - from.dist,
      totalAscent: Math.round(climb),
      avgPower: mean((s) => s.power),
      maxPower: Math.round(max((s) => s.power) ?? 0),
      avgCadence: mean((s) => s.cadence),
      avgHeartRate: mean((s) => s.hr),
      maxHeartRate: max((s) => s.hr),
      enhancedAvgSpeed: timer ? (to.dist - from.dist) / timer : 0,
      enhancedMaxSpeed: max((s) => s.speed),
      sport: 'cycling',
      subSport: 'virtualActivity',
    })
  }
  const risen = (v: Sample[]) => v.reduce((sum, s, i) => sum + (i ? Math.max(0, s.ele - v[i - 1]!.ele) : 0), 0)
  laps.forEach((lap, i) => write(M.LAP, { ...summary(lap, risen(lap.samples)), messageIndex: i, event: 'lap', eventType: 'stop', lapTrigger: i < laps.length - 1 ? 'distance' : 'sessionEnd' }))
  write(M.SESSION, { ...summary({ from: first, to: last, samples, timer }, climb), messageIndex: 0, firstLapIndex: 0, numLaps: laps.length, trigger: 'activityEnd' })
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

/** What's in a FIT file, or in a ZIP holding one (Garmin's downloads) */
function decoded<T>(bytes: Uint8Array): T {
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const file = Object.entries(unzipSync(bytes)).find(([n]) => n.toLowerCase().endsWith('.fit'))
    if (!file) throw new Error('ZIP の中に FIT ファイルがありません')
    bytes = file[1]
  }
  const decoder = new Decoder(textAware(Stream.fromByteArray(bytes)))
  if (!decoder.isFIT()) throw new Error('FIT ファイルではありません')
  return (decoder.read() as unknown as { messages: T }).messages
}

const NO_TRACK = 'GPS の軌跡が入っていません（室内の記録？）'

interface Recorded {
  timestamp?: Date
  positionLat?: number
  positionLong?: number
  altitude?: number
  enhancedAltitude?: number
  distance?: number
  speed?: number
  enhancedSpeed?: number
  power?: number
  cadence?: number
  heartRate?: number
}

/** A ride out of a FIT activity. `own` is one this app has written, whose places are on the course to the metre */
export function readFitRide(bytes: Uint8Array): { samples: Sample[]; climb: number; own: boolean } {
  const m = decoded<{ recordMesgs?: Recorded[]; sessionMesgs?: { totalAscent?: number }[]; fileIdMesgs?: { manufacturer?: string | number; serialNumber?: number }[] }>(bytes)
  const samples: Sample[] = []
  for (const r of m.recordMesgs ?? []) {
    if (r.positionLat === undefined || r.positionLong === undefined || !r.timestamp) continue
    const at: LngLat = [r.positionLong / SEMI, r.positionLat / SEMI]
    const before = samples.at(-1)
    const t = r.timestamp.getTime()
    if (before && t <= before.t) continue
    const gone = before ? distance([before.lng, before.lat], at) : 0
    const dist = Math.max(before?.dist ?? 0, r.distance ?? (before ? before.dist + gone : 0))
    const sample: Sample = { t, lng: at[0], lat: at[1], ele: r.enhancedAltitude ?? r.altitude ?? before?.ele ?? 0, dist, speed: r.enhancedSpeed ?? r.speed ?? (before ? ((dist - before.dist) / (t - before.t)) * 1000 : 0), power: r.power ?? 0 }
    if (r.cadence !== undefined) sample.cadence = r.cadence
    if (r.heartRate !== undefined) sample.hr = r.heartRate
    samples.push(sample)
  }
  if (samples.length < 2) throw new Error(m.recordMesgs?.length ? NO_TRACK : '走行記録ではありません')
  if (samples.at(-1)!.dist - samples[0]!.dist < 50) throw new Error('記録が短すぎます')
  const file = m.fileIdMesgs?.[0]
  const risen = samples.reduce((sum, s, i) => sum + (i ? Math.max(0, s.ele - samples[i - 1]!.ele) : 0), 0)
  return { samples, climb: m.sessionMesgs?.[0]?.totalAscent ?? risen, own: file?.manufacturer === 'development' && file.serialNumber === 1 }
}

/** The track in a FIT activity or course */
export function readFitTrack(bytes: Uint8Array): { line: LngLat[]; name?: string } {
  const messages = decoded<{ recordMesgs?: Recorded[]; courseMesgs?: { name?: string }[] }>(bytes)
  const line: LngLat[] = []
  for (const r of messages.recordMesgs ?? []) {
    if (r.positionLat !== undefined && r.positionLong !== undefined) line.push([r.positionLong / SEMI, r.positionLat / SEMI])
  }
  if (line.length < 2) throw new Error(NO_TRACK)
  return { line, name: nameOf(messages.courseMesgs?.[0]?.name) }
}
