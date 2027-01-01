import { describe, expect, it } from 'vitest'
import { CityMesh, type Footprint, type Pt } from '../app/lib/cityMesh'
import { dress, shaderHash } from '../app/lib/facade'

const ring: Pt[] = [[-6, -5], [6, -5], [6, 5], [-6, 5]] // clockwise from above, as the tiles have it
const building = (height: number, seed = 0.3): Footprint => ({ rings: [ring], height, base: 0, seed, ground: 10, low: 10 })
const dressed = (f: Footprint, from: Pt, far?: number) => {
  const out = new CityMesh()
  dress(out, f, from, far)
  const p = out.position
  return { out, pts: Array.from({ length: p.length / 3 }, (_, i) => p.slice(i * 3, i * 3 + 3) as [number, number, number]) }
}
const past = ([x, , z]: [number, number, number]) => Math.max(Math.abs(x) - 6, Math.abs(z) - 5)

describe('what stands out from a wall', () => {
  it('has the eaves of a house come out a little, over a dark underside', () => {
    const { out, pts } = dressed(building(6), [0, 300])
    expect(Math.max(...pts.map(past))).toBeGreaterThan(0.2)
    expect(Math.max(...pts.map(past))).toBeLessThan(0.6)
    expect(out.normal.some((n, i) => i % 3 === 1 && n === -1)).toBe(true)
  })
  it('puts an edge round a flat roof', () => {
    const { pts } = dressed(building(20), [0, 300])
    expect(Math.max(...pts.map((p) => p[1]))).toBeCloseTo(30 + CityMesh.PARAPET)
  })
  it('does the lower floors only on the sides one sees, and near by', () => {
    const low = (from: Pt) => dressed(building(20), from).pts.filter((p) => p[1] < 29)
    const seen = low([0, 30])
    expect(seen.length).toBeGreaterThan(0)
    expect(seen.every((p) => p[2] >= 5 - 1e-6)).toBe(true)
    expect(low([0, 300])).toHaveLength(0)
  })
  it('never reaches further than an awning does, so it keeps off the road', () => {
    for (let s = 0; s < 1; s += 0.013) expect(Math.max(...dressed(building(20, s), [20, 30]).pts.map(past))).toBeLessThan(1)
  })
})

it('makes the shader\'s choices', () => {
  for (let i = 0; i < 200; i++) {
    const h = shaderHash(i, 9.1)
    expect(h).toBeGreaterThanOrEqual(0)
    expect(h).toBeLessThan(1)
  }
})
