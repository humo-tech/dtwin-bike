import { expect, it } from 'vitest'
import { cumulative, distance, offset, type LngLat } from '../app/lib/geo'
import { findLoop, ring, twiceShare } from '../app/lib/loop'

const A: LngLat = [139.1, 35.23]
const at = (e: number, n: number) => offset(A, e, n)
/** Streets every way, but only along the axes */
const grid = async (ps: LngLat[]) => ps.flatMap((p, i): LngLat[] => (i ? [[p[0], ps[i - 1]![1]], p] : [p]))

it('draws a ring through the start', () => {
  const r = ring(A, 10_000, 1)
  expect(r[0]).toEqual(A)
  expect(r.at(-1)).toEqual(A)
  const middle = offset(A, (10_000 / 2 / Math.PI) * Math.sin(1), (10_000 / 2 / Math.PI) * Math.cos(1))
  for (const p of r) expect(distance(p, middle)).toBeCloseTo(10_000 / 2 / Math.PI, -1)
})

it('tells a loop from there and back', () => {
  expect(twiceShare([at(0, 0), at(1000, 0), at(1000, 1000), at(0, 1000), at(0, 0)])).toBeLessThan(0.05)
  expect(twiceShare([at(0, 0), at(3000, 0), at(0, 0)])).toBeGreaterThan(0.85)
})

it('comes out at the length asked for', async () => {
  const l = await findLoop(A, 50_000, 0.3, grid)
  expect(Math.abs(l.length / 50_000 - 1)).toBeLessThan(0.06)
  expect(cumulative(l.line).at(-1)).toBeCloseTo(l.length, 0)
  expect(l.points).toHaveLength(6)
})

it('turns away from the sea, and gives up where there is nothing else', async () => {
  const north = async (ps: LngLat[]) => {
    if (ps.some((p) => p[1] < A[1] - 0.001)) throw new Error('sea')
    return grid(ps)
  }
  let asks = 0
  const l = await findLoop(A, 20_000, Math.PI, (ps) => (asks++, north(ps))).catch(() => undefined)
  expect(asks).toBeLessThanOrEqual(8)
  if (l) expect(Math.min(...l.line.map((p) => p[1]))).toBeGreaterThan(A[1] - 0.002)
  await expect(findLoop(A, 20_000, 0, async () => { throw new Error('sea') })).rejects.toThrow('sea')
})
