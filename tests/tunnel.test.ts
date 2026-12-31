import { expect, it } from 'vitest'
import { mergeSpans, openMouths } from '../app/lib/buildCourse'
import { roadHeights } from '../app/lib/roadPath'
import { spansOf, streetAt, type Street } from '../app/lib/streets'
import { arch } from '../app/lib/tunnel'

const street = (y: number, brunnel?: Street['brunnel'], doubt = 0): Street => ({
  a: [0, y], b: [100, y], brunnel, doubt, cls: 'primary', profile: { kind: 'main', width: 8 }, bounds: [0, y, 100, y],
})

it('takes the tunnel when the course is in it, and the street when it runs over one', () => {
  const both = [street(0, 'tunnel', 2), street(8)]
  expect(streetAt(both, [50, 0.5], [1, 0])?.brunnel).toBe('tunnel')
  expect(streetAt(both, [50, 7.5], [1, 0])?.brunnel).toBeUndefined()
  // Across it, not along it
  expect(streetAt([street(0, 'tunnel', 2)], [50, 0], [0, 1])).toBeUndefined()
})

it('closes gaps in a tunnel and ignores specks', () => {
  const on = [2, 3, 4, 6, 7, 20]
  expect(spansOf(Array.from({ length: 30 }, (_, i) => on.includes(i)), 10, 20, 20)).toEqual([[20, 70]])
  expect(mergeSpans([[100, 200], [0, 80]], 30)).toEqual([[0, 200]])
})

it('keeps the road level through a hill, meeting the road outside', () => {
  const inside = Array.from({ length: 220 }, (_, i) => i >= 40 && i < 180)
  const across = inside.map((t) => (t ? [150, 160, 170] : [50, 50.5, 51]))
  const h = roadHeights(across, across.map(() => 50), inside)
  expect(Math.max(...h)).toBeLessThan(51.1)
  for (let i = 1; i < h.length; i++) expect(Math.abs(h[i]! - h[i - 1]!)).toBeLessThan(0.3)
  expect(h[110]).toBeCloseTo(50, 5)
})

it('leaves room for the camera', () => {
  expect(Math.max(...arch(2.4).map((p) => p[1]))).toBeGreaterThan(4.5)
})

it('moves a mouth out from under the hillside', () => {
  // Level to 100 m, then a hill; the map puts the mouth at 130 m
  const top = Array.from({ length: 40 }, (_, i) => (i <= 10 ? 50 + i * 0.3 : i <= 30 ? 53 + Math.min(i - 10, 30 - i) * 5 : 53))
  expect(openMouths([[130, 270]], top, 10)).toEqual([[100, 300]])
  // Already in the open: stays
  expect(openMouths([[100, 300]], top, 10)).toEqual([[100, 300]])
})
