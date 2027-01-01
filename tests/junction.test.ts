import { describe, expect, it } from 'vitest'
import { amidst, freeOf, makeLine, type XY } from '../app/lib/crossroads'
import { clip, facesIn, surveyor, type Way } from '../app/lib/junction'

const way = (pts: XY[], half = 3, height = 0): Way => {
  const { along } = makeLine(pts, { kind: 'street', width: half * 2 })
  return { pts, along, half: pts.map(() => half), height: pts.map((): [number, number] => [height, height]), walk: pts.map(() => [2, 2]) }
}
const north = way([[0, -50], [0, 50]])
const east = way([[-50, 0], [50, 0]], 4, 1)

describe('a crossroads', () => {
  const at = surveyor([north, east])
  it('measures from the edge of the nearest street', () => {
    expect(at([5, 30])!.d).toBeCloseTo(2)
    expect(at([0, 30])!.d).toBeCloseTo(-3)
    expect(at([-30, -6])!.d).toBeCloseTo(2)
    expect(at([40, 40])).toBeUndefined()
  })
  it('rounds its corners, and only them', () => {
    const corner = at([3.5, 4.5])!
    expect(corner.raw).toBeCloseTo(0.5)
    expect(corner.d).toBeLessThan(-0.5)
    expect(at([3, 12])!.d).toBeCloseTo(at([3, 12])!.raw)
  })
  it('goes from one height to the other', () => {
    expect(at([4, 40])!.height).toBeCloseTo(0)
    expect(at([40, 5])!.height).toBeCloseTo(1)
    const h = at([5, 6])!.height
    expect(h).toBeGreaterThan(0.2)
    expect(h).toBeLessThan(0.8)
  })
  it('has a pavement in one piece, all of it off the road', () => {
    let area = 0
    for (const face of facesIn([-20, -20, 20, 20], at, () => true)) {
      if (!face) continue
      const c = clip(face.map(({ p, place }) => ({ p, place, in: [place.d, place.walk - place.d, 15 - Math.hypot(...p)] })))
      for (const q of c) expect(Math.min(Math.abs(q.p[0]) - 3, 0) + Math.min(Math.abs(q.p[1]) - 4, 0)).toBeGreaterThan(-4)
      for (let i = 2; i < c.length; i++) area += Math.abs((c[i - 1]!.p[0] - c[0]!.p[0]) * (c[i]!.p[1] - c[0]!.p[1]) - (c[i]!.p[0] - c[0]!.p[0]) * (c[i - 1]!.p[1] - c[0]!.p[1])) / 2
    }
    expect(area).toBeGreaterThan(130)
    expect(area).toBeLessThan(190)
  })
})

it('lays nothing where there is no pavement', () => {
  const bare = surveyor([{ pts: [[-40, 0], [40, 0]], along: [0, 80], half: [3, 3], height: [[0, 0], [0, 0]], walk: [[0, 0], [0, 0]] }])
  let some = 0
  for (const face of facesIn([-20, -20, 20, 20], bare, () => true)) {
    if (!face) continue
    some++
    expect(clip(face.map(({ p, place }) => ({ p, place, in: [place.d, place.walk - place.d] })))).toEqual([])
  }
  expect(some).toBeGreaterThan(100)
})

it('has no corner where a street runs on into the next piece of it', () => {
  const at = surveyor([way([[0, -50], [0, 0]]), way([[0, 0], [0, 50]])])
  expect(at([4, 0])!.d).toBeCloseTo(1)
})

it('tells where a street lies on another', () => {
  const across = makeLine([[-50, 10], [50, 10]], { kind: 'street', width: 6 })
  expect(freeOf([0, 10], [0, 1], 3, [across], 2.6)).toEqual({ free: [-3, -3, -3], met: true })
  expect(freeOf([0, 0], [0, 1], 3, [across], 2.6).free[1]).toBeCloseTo(7)
  expect(freeOf([0, 0], [0, 1], 3, [across], 2.6).met).toBe(false)
  // Itself, as the map has it
  expect(freeOf([0, 10], [1, 0], 3, [across], 2.6)).toEqual({ free: [9, 9, 9], met: false })
})

it('paints nothing between the two halves of a divided road', () => {
  const mouths = [0, 14].map((s) => ({ s, reach: 4, way: 2 as const, side: 0 as const }))
  expect([-6, 7, 20].map((s) => amidst(mouths, s))).toEqual([false, true, false])
})
