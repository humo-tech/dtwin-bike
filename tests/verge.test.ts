import { describe, expect, it } from 'vitest'
import { PATCHES, patchAt, pick } from '../app/lib/verge'

describe('verge', () => {
  for (const side of [0, 1]) {
    it(`never repeats a patch straight away, or runs on for long (side ${side})`, () => {
      const runs: { name: string; rows: number }[] = []
      for (let row = 0; row < 10_000; row++) {
        const { name } = patchAt(row, side)
        if (runs.at(-1)?.name === name) runs.at(-1)!.rows++
        else runs.push({ name, rows: 1 })
      }
      expect(Math.max(...runs.map((r) => r.rows))).toBeLessThanOrEqual(80) // 160 m
      expect(new Set(runs.slice(0, 18).map((r) => r.name)).size).toBe(PATCHES.length)
    })
  }
  it('shares out the plants', () => {
    for (const p of PATCHES) expect(p.mix.reduce((a, [, share]) => a + share, 0)).toBeCloseTo(1)
    expect(pick(PATCHES[0]!, 0.5)).toBe('grass')
    expect(pick(PATCHES[0]!, 0.99)).toBe('pampas')
  })
})
