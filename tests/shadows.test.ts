import { Vector3 } from 'three'
import { expect, it } from 'vitest'
import { raised, steady } from '../app/lib/shadows'

it('keeps the light from lying too low, without turning it', () => {
  const d = raised(new Vector3(-0.9, 0.05, 0.3))
  expect(d.length()).toBeCloseTo(1)
  expect(d.y).toBeCloseTo(0.34)
  expect(d.x / d.z).toBeCloseTo(-3)
  expect(raised(new Vector3(0, 2, 0)).y).toBe(1)
})

it('moves over the ground by whole texels only', () => {
  const dir = new Vector3(-0.5, 0.7, 0.3).normalize()
  const x = new Vector3(0, 1, 0).cross(dir).normalize()
  const y = dir.clone().cross(x)
  for (const at of [new Vector3(0, 0, 0), new Vector3(3.217, 0.4, -1.93), new Vector3(812.03, 41.7, -377.7)]) {
    const middle = steady(new Vector3(10, 0, -40), at, dir, 0.1)
    expect(middle.distanceTo(new Vector3(10, 0, -40))).toBeLessThan(0.08)
    for (const axis of [x, y]) {
      const texels = middle.clone().add(at).dot(axis) / 0.1
      expect(Math.abs(texels - Math.round(texels))).toBeLessThan(1e-6)
    }
  }
})
