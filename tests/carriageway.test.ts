import { describe, expect, it } from 'vitest'
import { makeLine, type XY } from '../app/lib/crossroads'
import { clearLand, onward } from '../app/lib/sideStreets'
import type { Spine } from '../app/lib/spine'
import { carriageways } from '../app/lib/carriageway'

const street = { kind: 'street', width: 6 } as const
const spineOf = (at: XY[]): Spine => ({
  at, heading: at.map((_, i) => { const [a, b] = [at[Math.max(0, i - 1)]!, at[Math.min(at.length - 1, i + 1)]!]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }),
  height: at.map(() => 0), half: at.map(() => 3), s: at.map((_, i) => i * 2), level: at.map(() => true), own: () => true,
})
const straight = spineOf(Array.from({ length: 101 }, (_, i): XY => [0, i * 2 - 100]))

describe('carriageways', () => {
  it('knows the ridden road and the street across it', async () => {
    const surface = await carriageways(straight, [makeLine([[-60, 0], [60, 0]], street)], [])
    expect(surface([0, 50]).d).toBeCloseTo(-3)
    expect(surface([5, 50]).d).toBeCloseTo(2)
    expect(surface([40, 2]).d).toBeCloseTo(-1)
    expect(surface([40, 40]).d).toBe(Infinity)
  })
  it('counts the asphalt in a rounded corner', async () => {
    const surface = await carriageways(straight, [makeLine([[-60, 0], [60, 0]], street)], [])
    expect(surface([3.5, 3.5]).d).toBeLessThan(0)
    expect(surface([6, 6]).d).toBeGreaterThan(1)
  })
  it('takes the ridden road from the course, not from the map', async () => {
    const surface = await carriageways(straight, [makeLine([[2, -100], [2, 100]], street)], [])
    expect(surface([4, 50]).d).toBeCloseTo(1)
  })
  it('sees the ridden road come back in a hairpin, and another pass of it', async () => {
    const at: XY[] = [...Array.from({ length: 20 }, (_, i): XY => [0, i * 2]), ...Array.from({ length: 20 }, (_, i): XY => [10, 38 - i * 2])]
    const surface = await carriageways(spineOf(at), [], [makeLine([[-20, 0], [-20, 40]], street)])
    expect(surface([9, 20]).d).toBeCloseTo(-2)
    expect(surface([-20, 20]).d).toBeCloseTo(-3)
  })
  it('leaves the road of the next stretch to that one', async () => {
    const line = makeLine([[21, -60], [21, 60]], street)
    const next = [makeLine([[20, -60], [20, 60]], street)]
    expect((await carriageways(straight, [line], []))([21, 0]).d).toBeCloseTo(-3)
    expect((await carriageways({ ...straight, next }, [line], []))([21, 0]).d).toBeGreaterThan(5)
  })
  it('lets things grow over a tunnel', async () => {
    const surface = await carriageways(straight, [makeLine([[-60, 0], [60, 0]], street, 'tunnel')], [])
    expect(surface([40, 0]).d).toBe(Infinity)
  })
})

describe('clearLand', () => {
  const at = (h: [number, number, number], across: number) => { const k = across + 1; const i = Math.min(1, Math.floor(k)); return h[i]! + (h[i + 1]! - h[i]!) * (k - i) }
  it('leaves a street alone that lies over the land', () => {
    const height = [1, 1]
    clearLand(height, [[1, 1], [1, 1]], [Array(10).fill(0), Array(10).fill(0)])
    expect(height).toEqual([1, 1])
  })
  it('lifts it where the land shows, between its points too', () => {
    const height = [0, 0, 0]
    const tilt: [number, number][] = [[0, 0], [0, 0], [0, 0]]
    const under = [[0, 0, 0, 0, 0, 0, 0, 0, 0.4, 0], Array(10).fill(-1), Array(10).fill(-1)]
    clearLand(height, tilt, under)
    const rows = height.map((h, i): [number, number, number] => [tilt[i]![0], h, tilt[i]![1]])
    expect((at(rows[0]!, 0.5) + at(rows[1]!, 0.5)) / 2).toBeGreaterThanOrEqual(0.44)
    expect(rows[2]).toEqual([0, 0, 0])
  })
})

describe('onward', () => {
  it('goes on past the end of what is shown, both ways', () => {
    expect(onward([false, false, false, true, true, false, false, false], [0, 2, 4, 6, 8, 10, 12, 14], 3)).toEqual([false, true, true, true, true, true, true, false])
  })
  it('shows nothing of a street that is hidden altogether', () => {
    expect(onward([false, false], [0, 2], 3)).toEqual([false, false])
  })
})
