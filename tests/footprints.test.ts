import { describe, expect, it } from 'vitest'
import { ringArea, type Pt } from '../app/lib/cityMesh'
import { settle, share, type Building } from '../app/lib/footprints'

const box = (x0: number, z0: number, x1: number, z1: number): Pt[] => [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]
const moved = (r: Pt[], dx: number): Pt[] => r.map(([x, z]) => [x + dx, z])
/** What a tile has of a ring: nothing beyond its buffer */
const seen = (r: Pt[]): Pt[] => r.map(([x, z]) => [Math.max(-64, Math.min(4160, x)), z])
const building = (ring: Pt[], height: number, base = 0): Building => ({ rings: [ring], height, base, cut: false, key: ring[0]! })

describe('share', () => {
  // Each across the edge between two tiles, in the left one's units
  for (const [name, x0, x1] of [['large', 3900, 4400], ['mostly left', 3900, 4120], ['mostly right', 4070, 4400]] as const) {
    it(`cuts a building at the edge, once in all: ${name}`, () => {
      const ring = box(x0, 100, x1, 300)
      const left = share([seen(ring)], 4096, 64)!
      const right = share([seen(moved(ring, -4096))], 4096, 64)!
      expect(left.cut && right.cut).toBe(true)
      expect(ringArea(left.rings[0]!) + ringArea(right.rings[0]!)).toBeCloseTo((x1 - x0) * 200)
      expect(moved([right.key], 4096)[0]).toEqual(left.key)
    })
  }
  it('gives a small one, whole, to one tile only', () => {
    const ring = box(4080, 100, 4130, 140)
    expect(share([ring], 4096, 64)).toBeUndefined()
    expect(share([moved(ring, -4096)], 4096, 64)).toMatchObject({ cut: false })
  })
})

describe('settle', () => {
  it('drops doubles and what another building hides', () => {
    const kept = settle([building(box(0, 0, 100, 100), 20), building(box(0, 1, 100, 100), 24), building(box(0, 0, 40, 40), 12)])
    expect(kept.map((b) => b.height)).toEqual([24])
  })
  it('starts a tower at the roof it rises from', () => {
    const kept = settle([building(box(0, 0, 40, 40), 60), building(box(0, 0, 100, 100), 20)])
    expect(kept.map((b) => [b.height, b.base])).toEqual([[20, 0], [60, 20]])
  })
  it('leaves neighbours, stacked parts and courtyards alone', () => {
    const ring = building(box(0, 0, 100, 100), 20)
    ring.rings.push(box(20, 20, 80, 80).reverse())
    const all = [ring, building(box(30, 30, 60, 60), 8), building(box(100, 0, 180, 100), 20), building(box(0, 0, 100, 100), 50, 20)]
    expect(settle(all)).toHaveLength(4)
  })
})
