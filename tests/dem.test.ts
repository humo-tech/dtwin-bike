import { expect, it } from 'vitest'
import { quarter } from '../app/lib/dem'

it('draws a slope out of a coarser tile without steps, and each quarter from its own place', () => {
  const size = 8
  // Rising by one each pixel to the east, ten to the south
  const parent = Float32Array.from({ length: size * size }, (_, i) => (i % size) + Math.floor(i / size) * 10)
  const at = (t: Float32Array, x: number, y: number) => t[y * size + x]!
  const nw = quarter(parent, 0, 0, size)
  const se = quarter(parent, 1, 1, size)
  expect(at(nw, 4, 3) - at(nw, 3, 3)).toBeCloseTo(0.5)
  expect(at(nw, 3, 4) - at(nw, 3, 3)).toBeCloseTo(5)
  // Pixel middles: the fourth of the quarter lies a quarter pixel short of the parent's second
  expect(at(nw, 3, 2)).toBeCloseTo(1.25 + 7.5)
  expect(at(se, 3, 2)).toBeCloseTo(1.25 + 4 + 7.5 + 40)
  expect(Math.max(...se)).toBeLessThanOrEqual(77)
})
