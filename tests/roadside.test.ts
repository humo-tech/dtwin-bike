import { expect, it } from 'vitest'
import { clearance } from '../app/lib/roadside'

it('measures to the nearest wall straight out from the road', () => {
  const walls: [[number, number], [number, number]][] = [[[5, -5], [5, 5]], [[3, 8], [3, 12]], [[-2, -5], [-2, 5]]]
  expect(clearance(walls, [0, 0], [1, 0], 18)).toBeCloseTo(5)
  expect(clearance(walls, [0, 0], [-1, 0], 18)).toBeCloseTo(2)
  expect(clearance(walls, [0, 0], [0, 1], 18)).toBe(Infinity)
  expect(clearance(walls, [0, 0], [1, 0], 4)).toBe(Infinity)
})
