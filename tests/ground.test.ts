import { describe, expect, it } from 'vitest'
import { heightIn, shape, triangles } from '../app/lib/groundMesh'

/** A slope: up by 3 m a cell to the east, down by 1 m a cell to the south */
const slope = (n: number) => Float32Array.from({ length: (n + 3) ** 2 }, (_, k) => ((k % (n + 3)) - 1) * 3 - (Math.floor(k / (n + 3)) - 1))

describe('the ground', () => {
  it('has the heights it was given, anywhere between them', () => {
    const s = shape(slope(4), 4, 40)
    expect(heightIn(s, 0, 0)).toBeCloseTo(0)
    expect(heightIn(s, 1, 0)).toBeCloseTo(12)
    expect(heightIn(s, 0.6, 0.35)).toBeCloseTo(0.6 * 12 - 0.35 * 4)
    expect(heightIn(s, 1.2, -1)).toBeCloseTo(12)
  })
  it('leans as it slopes, to its very edge', () => {
    const { normal } = shape(slope(4), 4, 40)
    for (const k of [0, 12, 24]) {
      expect(normal[k * 4]! / normal[k * 4 + 1]!).toBeCloseTo(-0.3, 1)
      expect(normal[k * 4 + 2]! / normal[k * 4 + 1]!).toBeCloseTo(0.1, 1)
    }
  })
  it('faces up, and every corner is there', () => {
    const n = 4
    const { position } = shape(slope(n), n, 40)
    const t = triangles(n)
    expect(t).toHaveLength((n * n + 4 * n) * 6)
    expect(Math.max(...t) + 1).toBe(position.length / 3)
    for (let i = 0; i < n * n * 6; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => [position[t[i + k]! * 3]!, position[t[i + k]! * 3 + 2]!]) as [number, number][]
      expect((b![1] - a![1]) * (c![0] - a![0]) - (b![0] - a![0]) * (c![1] - a![1])).toBeGreaterThan(0)
    }
  })
})
