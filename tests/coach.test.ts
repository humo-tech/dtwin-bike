import { describe, expect, it } from 'vitest'
import { Coach, findClimbs, spoken, type Cue } from '../app/lib/coach'
import { makeCourse, resample } from '../app/lib/course'
import { kindOf, sideOf } from '../app/lib/landmarks'

/** 5 km east: level, up 60 m from 2 to 3 km, level */
const course = (() => {
  const r = resample([[139, 35], [139 + 5000 / (111_195 * Math.cos((35 * Math.PI) / 180)), 35]])
  return makeCourse(r, r.points.map((_, i) => Math.min(60, Math.max(0, (i * r.step - 2000) * 0.06))))
})()

function ride(coach: Coach, power: (t: number) => number = () => 200, hr?: (t: number) => number, seconds = 499) {
  const cues: (Cue & { t: number })[] = []
  for (let t = 1; t <= seconds; t++) {
    const s = t * 10
    const cue = coach.tick({ time: t, s, odo: s, speed: 10, power: power(t), grade: 0, hr: hr?.(t) })
    if (cue) cues.push({ ...cue, t })
  }
  return cues
}

describe('coach', () => {
  it('finds the climb and not the level road', () => {
    const [climb, ...rest] = findClimbs(course)
    expect(rest).toEqual([])
    expect(climb!.from).toBeGreaterThan(1900)
    expect(climb!.from).toBeLessThan(2100)
    expect(climb!.to).toBeGreaterThan(2900)
    expect(climb!.to).toBeLessThan(3100)
    expect(climb!.grade).toBeGreaterThan(4.5)
  })

  it('warns before the climb, greets the top, and calls the last one', () => {
    const cues = ride(new Coach(course, false))
    const at = (kind: Cue['kind']) => cues.filter((c) => c.kind === kind).map((c) => c.t)
    expect(at('climb')).toHaveLength(1)
    expect(at('climb')[0]).toBeLessThan(191)
    expect(at('climb')[0]).toBeGreaterThan(160)
    expect(at('top')).toHaveLength(1)
    expect(at('last-km')).toHaveLength(1)
    expect(at('last-km')[0]).toBeCloseTo(400, -1)
    expect(at('lap')).toEqual([])
  })

  it('gives the time of every five km', () => {
    const r = resample([[139, 35], [139 + 16_000 / (111_195 * Math.cos((35 * Math.PI) / 180)), 35]])
    const long = makeCourse(r, r.points.map(() => 0))
    const laps = ride(new Coach(long, false), undefined, undefined, 1590).filter((c) => c.kind === 'lap')
    expect(laps.map((c) => c.t)).toEqual([500, 1000]) // The last km says it better than a third
    expect(laps[1]).toMatchObject({ km: 10, lapKm: 5, lapTime: '8分20秒' })
    expect([45, 600, 3725].map(spoken)).toEqual(['45秒', '10分0秒', '1時間2分5秒'])
  })

  it('notices the power dropping, once', () => {
    const cues = ride(new Coach(course, false), (t) => (t < 230 ? 200 : 110), undefined, 380)
    expect(cues.filter((c) => c.kind === 'power-down')).toHaveLength(1)
    expect(ride(new Coach(course, false)).filter((c) => c.kind.startsWith('power'))).toEqual([])
  })

  it('notices the heart rate rising', () => {
    const cues = ride(new Coach(course, false), undefined, (t) => (t < 200 ? 130 : 155), 380)
    expect(cues.filter((c) => c.kind === 'heart-up')).toHaveLength(1)
  })

  it('names the better of two places, and none twice', () => {
    const coach = new Coach(course, false)
    coach.landmarks = [
      { name: '町', type: '地区', s: 500, weight: 1, at: [139, 35], off: 50 },
      { name: '城', type: '城', s: 600, weight: 5, at: [139, 35], off: 50 },
    ]
    expect(ride(coach).filter((c) => c.kind === 'place').map((c) => c.kind === 'place' && c.name)).toEqual(['城'])
    expect(coach.spot?.s).toBe(600)
  })

  it('tells left from right, riding east', () => {
    expect(sideOf(course, 1000, [139.011, 35.001])).toBe('左')
    expect(sideOf(course, 1000, [139.011, 34.999])).toBe('右')
    expect(sideOf(course, 1000, [139.011, 35.00005])).toBeUndefined()
  })

  it('knows a shrine from a shop', () => {
    expect(kindOf('poi', { class: 'place_of_worship', subclass: 'shinto' })?.[0]).toBe('神社')
    expect(kindOf('poi', { class: 'castle', subclass: 'castle' })?.[0]).toBe('城')
    expect(kindOf('poi', { class: 'castle', subclass: 'ruins' })?.[0]).toBe('史跡')
    expect(kindOf('poi', { class: 'shop' })).toBeUndefined()
    expect(kindOf('place', { class: 'city' })).toBeUndefined()
  })
})
