import { describe, expect, it } from 'vitest'
import { bank, flowAt, pieces, ribbon, type Pt } from '../app/lib/waterShape'

const areaOf = (t: Pt[]) => {
  let sum = 0
  for (let i = 0; i < t.length; i += 3) sum += Math.abs((t[i + 1]![0] - t[i]![0]) * (t[i + 2]![1] - t[i]![1]) - (t[i + 2]![0] - t[i]![0]) * (t[i + 1]![1] - t[i]![1])) / 2
  return sum
}
const square = (x: number, y: number, s: number): Pt[] => [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]

describe('water', () => {
  it('cuts an area up small, inside the tile and round its island', () => {
    const t = pieces([square(-50, 20, 100), square(10, 30, 20).reverse()], 200, 10)
    expect(areaOf(t)).toBeCloseTo(50 * 100 - 400)
    for (const p of t) expect(p[0]).toBeGreaterThanOrEqual(0)
    for (let i = 0; i < t.length; i += 3) expect(Math.abs(t[i]![0] - t[i + 1]![0])).toBeLessThanOrEqual(10)
  })
  it('puts the bank inside the area, but none along the edge of the tile', () => {
    const b = bank(square(0, 20, 60), 200, 2)
    expect(b.points).toHaveLength(3 * 6)
    for (const p of b.points) {
      expect(p[0]).toBeLessThanOrEqual(60)
      expect(p[1]).toBeGreaterThanOrEqual(20)
      expect(p[1]).toBeLessThanOrEqual(80)
    }
  })
  it('makes a band of a line, foam at its sides', () => {
    const r = ribbon([[0, 0], [30, 0]], 4, 10)
    expect(areaOf(r.points)).toBeCloseTo(120)
    r.points.forEach((p, i) => expect(r.edge[i]).toBe(Math.abs(p[1]) / 2))
  })
  it('flows as the nearest river does', () => {
    const lines: Pt[][] = [[[0, 0], [100, 0]], [[0, 200], [0, 100]]]
    const f = flowAt([50, 5], lines, 250)
    expect(f[0]).toBeGreaterThan(0.95)
    expect(flowAt([5000, 0], lines, 250)).toEqual([0, 0])
  })
})
