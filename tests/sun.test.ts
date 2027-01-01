import { describe, expect, it } from 'vitest'
import { blend, DAY, DUSK, NIGHT } from '../app/lib/light'
import { lightAt, sunAt } from '../app/lib/sun'

const TOKYO: [number, number] = [139.7414, 35.6581]
const jst = (s: string) => new Date(`${s}+09:00`)

describe('sun', () => {
  it('culminates in the south, as high as the season has it', () => {
    // 90 - latitude, more or less the tilt of the Earth
    const summer = sunAt(jst('2026-06-21T11:43:00'), TOKYO)
    expect(summer.altitude).toBeCloseTo(77.8, 0)
    expect(Math.abs(summer.azimuth - 180)).toBeLessThan(3)
    expect(sunAt(jst('2026-12-22T11:39:00'), TOKYO).altitude).toBeCloseTo(30.9, 0)
  })
  it('rises in the east and sets in the west at the equinox, about six', () => {
    const rise = sunAt(jst('2026-03-20T05:45:00'), TOKYO)
    const set = sunAt(jst('2026-03-20T17:53:00'), TOKYO)
    for (const s of [rise, set]) expect(Math.abs(s.altitude)).toBeLessThan(1.5)
    expect(Math.abs(rise.azimuth - 90)).toBeLessThan(2)
    expect(Math.abs(set.azimuth - 270)).toBeLessThan(2)
  })
  it('goes from night through dusk to day, and never more or less than one of them', () => {
    const at = (t: string) => lightAt(jst(`2026-03-20T${t}`), TOKYO)
    expect(at('01:00:00').night).toBe(1)
    expect(at('17:55:00').dusk).toBeGreaterThan(0.9)
    expect(at('12:00:00').day).toBe(1)
    for (let h = 0; h < 24; h++) {
      const l = at(`${String(h).padStart(2, '0')}:20:00`)
      expect(l.dusk + l.day + l.night).toBeCloseTo(1)
      expect(l.dusk).toBeGreaterThanOrEqual(0)
    }
  })
  it('has a morning that is not an evening', () => {
    const at = (t: string) => lightAt(jst(`2026-03-20T${t}`), TOKYO)
    const early = at('06:45:00')
    expect(early.day).toBeGreaterThan(0.95)
    expect(early.dawn).toBeGreaterThan(0.8)
    expect(early.sun[0]).toBeGreaterThan(0.7) // in the east
    expect(at('17:00:00').dawn).toBe(0)
    expect(at('11:00:00').dawn).toBe(0)
    // No jump as the sun comes up, nor at noon
    for (let m = 240; m < 780; m += 5) {
      const t = (k: number) => at(`${String(Math.floor(k / 60)).padStart(2, '0')}:${String(k % 60).padStart(2, '0')}:00`)
      const [a, b] = [t(m), t(m + 5)]
      expect(Math.abs(a.day - b.day)).toBeLessThan(0.2)
      expect(Math.abs(a.dawn! - b.dawn!)).toBeLessThan(0.15)
    }
  })
  it('mixes colours', () => {
    expect(blend(DUSK, ['#102030', '#ffffff', '#000000'])).toBe('#102030')
    expect(blend(DAY, ['#102030', '#ffffff', '#000000'])).toBe('#ffffff')
    expect(blend(NIGHT, ['#102030', '#ffffff', '#010203'])).toBe('#010203')
    expect(blend({ dusk: 0.5, day: 0.5, night: 0, sun: [0, 1, 0] }, ['#000000', '#ffffff'])).toBe('#808080')
  })
})
