// When the coach speaks, and about what. The words are Gemini's (server/api/voice/coach.post.ts);
// deciding here, from the ride alone, keeps them on time and lets this be tested.
import type { Course } from './course'
import type { Landmark } from './landmarks'

export interface Climb {
  from: number
  to: number
  /** Metres up */
  gain: number
  /** Mean slope, % */
  grade: number
}

export type Cue =
  | { kind: 'climb'; lengthM: number; gainM: number; gradePercent: number }
  | { kind: 'top'; gainM: number; nextClimbInKm?: number }
  | { kind: 'lap'; km: number; lapKm: number; lapTime: string }
  | { kind: 'last-km' }
  | { kind: 'finish'; km: number; minutes: number; climbM: number; averageWatts: number }
  | { kind: 'power-down' | 'power-up'; watts: number; usualWatts: number }
  | { kind: 'heart-up'; bpm: number; before: number }
  | { kind: 'place'; name: string; type: string; side?: string }

export interface Moment {
  /** Seconds ridden */
  time: number
  /** Metres along the course, and ridden in all */
  s: number
  odo: number
  speed: number
  power: number
  grade: number
  hr?: number
}

/** A word on the time every so many km */
const LAP_KM = 5
const LEVEL = 1
const STEEP = 3
/** Shorter dips than this don't end a climb */
const DIP_M = 150
const MIN_GAIN = 10
/** Seconds of warning before a climb: the words take a few to arrive */
const WARNING_S = 20

/** Stretches worth warning about */
export function findClimbs(c: Course): Climb[] {
  const climbs: Climb[] = []
  let from = -1
  let top = 0
  const close = () => {
    const gain = c.ele[top]! - c.ele[from]!
    const length = (top - from) * c.step
    if (gain >= MIN_GAIN && (gain / length) * 100 >= STEEP) climbs.push({ from: from * c.step, to: top * c.step, gain, grade: (gain / length) * 100 })
    from = -1
  }
  for (let i = 0; i < c.grade.length; i++) {
    if (from < 0) {
      if (c.grade[i]! < STEEP) continue
      from = top = i
    } else if (c.grade[i]! >= LEVEL) top = i
    else if ((i - top) * c.step > DIP_M) close()
  }
  if (from >= 0) close()
  return climbs
}

const RANK: Record<Cue['kind'], number> = { finish: 5, 'last-km': 4, climb: 4, top: 3, lap: 2, 'power-down': 2, 'power-up': 2, 'heart-up': 2, place: 1 }
export const rank = (c: Cue) => RANK[c.kind]

/** As it's said: 12分5秒, 1時間2分0秒 */
export function spoken(seconds: number): string {
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60]
  return `${h ? `${h}時間` : ''}${h || m ? `${m}分` : ''}${s}秒`
}

const mean = (v: number[]) => v.reduce((a, b) => a + b, 0) / v.length

export class Coach {
  landmarks: Landmark[] = []
  /** The place last spoken of */
  spot?: Landmark
  private climbs: Climb[]
  private ahead = new Set<Climb>()
  private topped = new Set<Climb>()
  private seen = new Set<string>()
  private laps = 0
  private lapAt = 0
  private lastKm = false
  private powers: number[] = []
  private hearts: number[] = []
  private effortAt = -Infinity
  private heartAt = -Infinity
  private placeAt = -Infinity
  private s = 0

  constructor(private course: Course, private loop: boolean) {
    this.climbs = findClimbs(course)
    this.lastKm = loop || course.length < 1500
  }

  /** Call once a second while riding. What's worth saying now, if anything; each only once */
  tick(m: Moment): Cue | undefined {
    if (m.s < this.s - 100) {
      // Another lap: the same climbs again
      this.ahead.clear()
      this.topped.clear()
    }
    this.s = m.s
    const cues = [this.climb(m), this.distance(m), this.effort(m), this.heart(m), this.place(m)].filter((c) => c !== undefined)
    const cue = cues.sort((a, b) => rank(b) - rank(a))[0]
    if (cue?.kind === 'place') this.spot = this.landmarks.find((l) => l.name === cue.name)
    return cue
  }

  private climb(m: Moment): Cue | undefined {
    for (const [i, c] of this.climbs.entries()) {
      if (!this.ahead.has(c) && m.s >= c.from - Math.max(80, m.speed * WARNING_S) && m.s < c.from + 30) {
        this.ahead.add(c)
        return { kind: 'climb', lengthM: Math.round((c.to - c.from) / 10) * 10, gainM: Math.round(c.gain), gradePercent: Math.round(c.grade * 10) / 10 }
      }
      if (this.ahead.has(c) && !this.topped.has(c) && m.s >= c.to) {
        this.topped.add(c)
        const next = this.climbs[i + 1]
        return { kind: 'top', gainM: Math.round(c.gain), nextClimbInKm: next && Math.round((next.from - m.s) / 100) / 10 }
      }
    }
  }

  private distance(m: Moment): Cue | undefined {
    const laps = Math.floor(m.odo / 1000 / LAP_KM)
    const passed = laps > this.laps
    const seconds = Math.round(m.time - this.lapAt)
    if (passed) {
      this.laps = laps
      this.lapAt = m.time
    }
    if (!this.lastKm && this.course.length - m.s <= 1000) {
      this.lastKm = true
      return { kind: 'last-km' }
    }
    // Not a word about the distance just before the last kilometre
    if (passed && (this.lastKm || this.course.length - m.s > 1200)) return { kind: 'lap', km: laps * LAP_KM, lapKm: LAP_KM, lapTime: spoken(seconds) }
  }

  /** The last half minute against the minutes before it */
  private effort(m: Moment): Cue | undefined {
    // Freewheeling down a hill says nothing about the legs
    if (m.grade < -2) return
    this.powers.push(m.power)
    if (this.powers.length > 330) this.powers.shift()
    if (this.powers.length < 180 || m.time - this.effortAt < 180) return
    const now = mean(this.powers.slice(-30))
    const usual = mean(this.powers.slice(0, -30))
    if (usual < 50 || (now > usual * 0.75 && now < usual * 1.3)) return
    this.effortAt = m.time
    return { kind: now < usual ? 'power-down' : 'power-up', watts: Math.round(now), usualWatts: Math.round(usual) }
  }

  private heart(m: Moment): Cue | undefined {
    if (m.hr === undefined) return void (this.hearts = [])
    this.hearts.push(m.hr)
    if (this.hearts.length > 180) this.hearts.shift()
    if (this.hearts.length < 120 || m.time - this.heartAt < 240) return
    const now = mean(this.hearts.slice(-15))
    const before = mean(this.hearts.slice(0, 60))
    if (now - before < 15) return
    this.heartAt = m.time
    return { kind: 'heart-up', bpm: Math.round(now), before: Math.round(before) }
  }

  private place(m: Moment): Cue | undefined {
    if (m.time - this.placeAt < 90) return
    // Far enough ahead that its sign is still to be seen when the words come
    const reach = Math.max(120, m.speed * 16)
    // A little further on there may be something better to wait for
    const near = this.landmarks.filter((l) => !this.seen.has(l.name) && l.s >= m.s && l.s - m.s < reach + 150)
    const best = near.sort((a, b) => b.weight - a.weight || a.s - b.s)[0]
    if (!best || best.s - m.s >= reach) return
    this.seen.add(best.name)
    this.placeAt = m.time
    return { kind: 'place', name: best.name, type: best.type, side: best.side }
  }
}
