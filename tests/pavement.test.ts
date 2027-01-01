import { describe, expect, it } from 'vitest'
import { makeLine, type XY } from '../app/lib/crossroads'
import { kerbs, pavementRoom, type PavedRow } from '../app/lib/pavement'

const along = (pts: XY[], half = 3.5): PavedRow[] =>
  pts.map((at, i) => {
    const [a, b] = [pts[Math.max(0, i - 1)]!, pts[Math.min(pts.length - 1, i + 1)]!]
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    return { at, heading: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], half }
  })
const north = along(Array.from({ length: 41 }, (_, i): XY => [0, i * 2]))
const street = { kind: 'street', width: 7 } as const

describe('the room for a pavement', () => {
  it('is all of it beside a straight road, on the street the road follows', () => {
    const same = makeLine([[0.5, -20], [0.5, 120]], street)
    for (const side of [-1, 1] as const) expect(pavementRoom(north, 20, side, 2.6, [same])).toBe(2.6)
  })
  it('ends before a street that leaves at an angle, even from where we are', () => {
    // The end of a loop coming in to its start
    const other = makeLine([[0, 40], [-30, 10]], street)
    expect(pavementRoom(north, 19, -1, 2.6, [other])).toBe(0)
    expect(pavementRoom(north, 19, 1, 2.6, [other])).toBe(2.6)
    expect(pavementRoom(north, 5, -1, 2.6, [other])).toBe(2.6)
  })
  it('keeps off the course where it comes by again at a slant, and has the same where it follows the same line', () => {
    const slant = makeLine([[0, 40], [-12, 0]], street)
    expect(pavementRoom(north, 18, -1, 2.6, [], [slant])).toBeLessThan(0.5)
    expect(pavementRoom(north, 18, -1, 2.6, [], [makeLine([[0.4, -20], [0.4, 120]], street)])).toBe(2.6)
  })
  it('leaves half of it before a street alongside', () => {
    const other = makeLine([[8.6, -20], [8.6, 120]], street)
    const room = pavementRoom(north, 20, 1, 2.6, [other])
    expect(room).toBeGreaterThan(1)
    expect(room).toBeLessThan(1.6)
  })
  it('never folds over itself inside a tight bend', () => {
    const R = 4.5
    const bend = along(Array.from({ length: 41 }, (_, i): XY => {
      const s = (i - 20) * 2
      const turn = (Math.PI / 2) * R
      if (s < -turn / 2) return [-R, s + turn / 2]
      if (s > turn / 2) return [s - turn / 2, R]
      const a = Math.PI - (s + turn / 2) / R
      return [Math.cos(a) * R, Math.sin(a) * R]
    }))
    expect(pavementRoom(bend, 20, 1, 2.6, [])).toBeLessThan(1.5)
    expect(pavementRoom(bend, 20, -1, 2.6, [])).toBe(2.6)
  })
})

it('brings the kerb down where the pavement ends', () => {
  expect(kerbs([0, 2, 2, 2, 0, 0], () => 0.15)).toEqual([0, 0.02, 0.15, 0.02, 0, 0])
})
