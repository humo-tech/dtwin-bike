import { describe, expect, it } from 'vitest'
import { nextSpeed, windGrade } from '../app/lib/physics'
import { felt, FORCES, gust, windAt, type Wind } from '../app/lib/wind'

const rider = { mass: 79, crr: 0.004, cda: 0.32 }
const mean = (f: (t: number) => number) => Array.from({ length: 20_000 }, (_, i) => f(i / 4)).reduce((a, b) => a + b) / 20_000
const settle = (power: number, head: number, cross = 0) => {
  let v = 5
  for (let i = 0; i < 6000; i++) v = nextSpeed(v, power, 0, 0.1, rider, { head, cross })
  return v
}

describe('wind', () => {
  it('blows from where it is set to, at the strength set, on average', () => {
    // From the west: eastwards
    expect(mean((t) => windAt(6, 3, t)[0])).toBeCloseTo(6, 0)
    expect(Math.abs(mean((t) => windAt(6, 3, t)[1]))).toBeLessThan(0.3)
    expect(windAt(2, 0, 5).map(Math.abs)).toEqual([0, 0])
  })
  it('comes in gusts, without jumps', () => {
    const all = Array.from({ length: 4000 }, (_, i) => gust(i / 10))
    expect(Math.max(...all)).toBeGreaterThan(1.25)
    expect(Math.min(...all)).toBeLessThan(0.75)
    expect(Math.min(...all)).toBeGreaterThan(0.5)
    all.slice(1).forEach((g, i) => expect(Math.abs(g - all[i]!)).toBeLessThan(0.05))
  })
  it('is felt by the way one rides', () => {
    const north: Wind = [0, -5] // from the north
    expect(felt(north, [0, 1]).head).toBeCloseTo(5)
    expect(felt(north, [0, -1]).head).toBeCloseTo(-5)
    // Riding east it comes from the left, and goes to the right
    expect(felt(north, [1, 0]).head).toBeCloseTo(0)
    expect(felt(north, [1, 0]).cross).toBeCloseTo(5)
  })
  it('slows from ahead, helps from behind, and a little slows from the side', () => {
    const still = settle(180, 0)
    expect(settle(180, 6)).toBeLessThan(still - 2.5)
    expect(settle(180, -6)).toBeGreaterThan(still + 2.5)
    expect(settle(180, 0, 6)).toBeLessThan(still)
    expect(settle(0, -FORCES[5].speed)).toBeLessThan(FORCES[5].speed)
  })
  it('is worth a slope to the trainer', () => {
    expect(windGrade(8, { head: 0, cross: 0 }, rider)).toBe(0)
    const g = windGrade(8, { head: 6, cross: 0 }, rider)
    expect(g).toBeGreaterThan(2)
    expect(g).toBeLessThan(5)
    // The same speed comes of either
    const v = settle(180, 6)
    expect(nextSpeed(v, 180, windGrade(v, { head: 6, cross: 0 }, rider), 0.1, rider)).toBeCloseTo(v, 3)
  })
})
