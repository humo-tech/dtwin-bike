import { expect, it } from 'vitest'
import { makeCourse, resample } from '../app/lib/course'
import { distance, offset, type LngLat } from '../app/lib/geo'
import { leanAt, pathAt, pathHeading, profileOf, roadHeights } from '../app/lib/roadPath'

const A: LngLat = [139.7, 35.6]
const r = resample([A, offset(A, 200, 0), offset(A, 200, 200)])
const c = makeCourse(r, r.points.map(() => 5))

it('rounds the corner but keeps the ends', () => {
  expect(distance(pathAt(c, 0), A)).toBeLessThan(0.01)
  expect(distance(pathAt(c, c.length), offset(A, 200, 200))).toBeLessThan(0.01)
  // Turning no tighter than the widest road's half width (4.5 m), or its inner edge would fold back
  for (let s = 0; s < c.length - 2; s += 2) {
    const [a, b] = [pathHeading(c, s), pathHeading(c, s + 2)]
    expect(a[0] * b[0] + a[1] * b[1]).toBeGreaterThan(Math.cos(2 / 4.5))
  }
})

it('leans into the bend, all the way through it', () => {
  // East, then north: a left turn
  for (let s = 190; s <= 210; s += 2) expect(leanAt(c, s, 8)).toBeGreaterThan(0)
  expect(leanAt(c, 100, 8)).toBeCloseTo(0, 5)
  const right = resample([A, offset(A, 200, 0), offset(A, 200, -200)])
  expect(leanAt(makeCourse(right, right.points.map(() => 5)), 200, 8)).toBeLessThan(-0.2)
})

it('never lays the road under the ground, and lifts it over a valley on a bridge', () => {
  const across = Array.from({ length: 200 }, (_, i) => {
    const y = i > 60 && i < 140 ? 20 : 50 + Math.sin(i) * 0.6
    return [y - 0.5, y, y + 0.3]
  })
  const h = roadHeights(across, across.map(() => 50))
  h.forEach((y, i) => expect(y).toBeGreaterThanOrEqual(Math.max(...across[i]!) - 1e-9))
  expect(h[100]).toBeCloseTo(50, 5)
})

it('climbs with the course, not with every bump in the ground', () => {
  const course = Array.from({ length: 200 }, (_, i) => i * 0.2) // 10%
  const even = roadHeights(course.map((y) => [y, y, y]), course)
  even.forEach((y, i) => expect(y).toBeCloseTo(course[i]!, 5)) // no higher than it must be, for all the climbing
  const bumpy = course.map((y, i) => y + Math.sin(i) * 0.5)
  const h = roadHeights(bumpy.map((y) => [y, y, y]), course)
  for (let i = 20; i < 180; i++) expect(Math.abs(h[i]! - h[i - 1]! - 0.2)).toBeLessThan(0.03)
})

it('paves footways in town, not trails', () => {
  expect(profileOf('path', 'footway')?.kind).toBe('lane')
  expect(profileOf('path', 'footway', 'unpaved')?.kind).toBe('path')
  expect(profileOf('path', 'path')?.kind).toBe('path')
  expect(profileOf('track', '', 'paved')?.kind).toBe('lane')
  expect(profileOf('rail')).toBeUndefined()
})
