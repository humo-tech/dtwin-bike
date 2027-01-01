import { describe, expect, it } from 'vitest'
import { clearView, droneAt, eyesAt, HOLD, MOVE, slopeAt } from '../app/lib/camera'

it('has the eyes of somebody on a racing bike, lower the faster', () => {
  expect(eyesAt(0)).toBeCloseTo(1.5)
  expect(eyesAt(14)).toBeCloseTo(1.05)
  for (let v = 1; v < 20; v++) expect(eyesAt(v)).toBeLessThanOrEqual(eyesAt(v - 1))
})

describe('the slope of the view', () => {
  const hill = (s: number) => 5 * Math.exp(-(((s - 200) / 40) ** 2))
  it('is steepest and level where the road is, not before', () => {
    expect(slopeAt(hill, 200, 400)).toBeCloseTo(0)
    const slopes = Array.from({ length: 200 }, (_, s) => slopeAt(hill, s, 400)!)
    expect(Math.abs(slopes.indexOf(Math.max(...slopes)) - (200 - 40 / Math.SQRT2))).toBeLessThan(5)
  })
  it('is right at the ends, and unknown where the road is', () => {
    expect(slopeAt((s) => s * 0.05, 0, 400)).toBeCloseTo(0.05)
    expect(slopeAt((s) => s * 0.05, 400, 400)).toBeCloseTo(0.05)
    expect(slopeAt((s) => (s < 100 ? s : undefined), 95, 400)).toBeUndefined()
  })
})

describe('the drone', () => {
  it('stays with a view for half a minute at least, and moves on without a jump', () => {
    const around = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)))
    let still = 0
    const stays: number[] = []
    for (let t = 0.1; t < 400; t += 0.1) {
      const [a, b] = [droneAt(t - 0.1), droneAt(t)]
      expect(around(a.turn, b.turn)).toBeLessThan(0.05)
      expect(Math.abs(a.back - b.back)).toBeLessThan(1)
      if (around(a.turn, b.turn) < 1e-9) still += 0.1
      else if (still) {
        stays.push(still)
        still = 0
      }
    }
    expect(stays.length).toBeGreaterThan(5)
    for (const s of stays) expect(s).toBeGreaterThan(30)
  })
  it('sees the rider from behind first, then from the sides and from ahead', () => {
    const seen = [0, 1, 2, 3].map((n) => Math.cos(droneAt(n * (HOLD + MOVE)).turn))
    expect(seen[0]).toBe(1)
    expect(Math.min(...seen)).toBeLessThan(-0.9)
    expect(seen.filter((c) => Math.abs(c) < 0.3)).toHaveLength(2)
  })
  it('keeps clear of roofs', () => {
    const view = { turn: 0, back: 50, up: 34, ahead: 0 }
    expect(clearView(view, () => -Infinity)).toEqual({ near: 1, high: 1 })
    const tower = (m: number) => (m > 12 ? 60 : -Infinity)
    const { near, high } = clearView(view, tower)
    for (let m = 1; m <= view.back * near; m++) expect((m / (view.back * near)) * view.up * high).toBeGreaterThan(tower(m))
  })
})
