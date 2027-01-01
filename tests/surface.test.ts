import { describe, expect, it } from 'vitest'
import { asphalt, pack, paving, STONES } from '../app/lib/surface'

describe('surfaces', () => {
  it('lean away from what is higher, and lie flat where it is level', () => {
    const size = 8
    const height = new Float32Array(size * size)
    height[3 * size + 4] = 1
    const at = (map: Uint8Array, i: number, j: number) => [...map.slice((j * size + i) * 4, (j * size + i) * 4 + 3)]
    const map = pack({ height, rough: new Float32Array(size * size).fill(0.5) }, 2)
    expect(at(map, 0, 0)).toEqual([127, 127, 127])
    expect(at(map, 3, 3)[0]).toBeLessThan(60)
    expect(at(map, 5, 3)[0]).toBeGreaterThan(195)
    expect(at(map, 4, 4)[1]).toBeGreaterThan(195)
  })
  it('repeat without a seam', () => {
    for (const { height } of [asphalt(128, 16), paving(128)]) {
      const jump = (from: number, to: number) => Array.from({ length: 128 }, (_, j) => Math.abs(height[j * 128 + from]! - height[j * 128 + to]!)).reduce((a, b) => a + b) / 128
      // Over the edge it's as from one stone to the next elsewhere
      expect(Math.abs(jump(127, 0) - jump(63, 64))).toBeLessThan(0.1)
    }
  })
  it('has a joint round every paving stone', () => {
    const { height } = paving(256)
    const step = 256 / STONES
    expect(height[(step / 4) * 256 + step]).toBeLessThan(0.1)
    expect(height[(step / 2) * 256 + step / 2]).toBeGreaterThan(0.7)
  })
})
