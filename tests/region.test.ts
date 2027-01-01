import { expect, it } from 'vitest'
import { BRITAIN, JAPAN, regionAt, regionOf } from '../app/lib/region'
import { PATCHES } from '../app/lib/verge'

it('tells the region from where the course starts', async () => {
  expect(await regionAt([139.79, 35.67])).toBe(JAPAN)
  expect(await regionAt([-0.09, 51.505])).toBe(BRITAIN)
  expect((await regionAt([2.35, 48.86])).name).toBe('other')
  expect(regionOf(null).name).toBe('other')
})

it('leaves what is Japanese in Japan', () => {
  for (const country of ['GB', 'FR', 'US', 'KR', null]) {
    const r = regionOf(country)
    expect([r.guide, r.lids, r.machines]).toEqual([false, false, false])
    const grown = new Set(PATCHES.flatMap((p) => p.mix.map(([plant]) => r.instead[plant] ?? plant)))
    for (const plant of ['sasa', 'bamboo', 'pampas'] as const) expect(grown).not.toContain(plant)
  }
  expect([BRITAIN.poles, BRITAIN.yellowLine, BRITAIN.signs]).toEqual([false, false, 'british'])
  expect([JAPAN.guide, JAPAN.lids, JAPAN.machines, JAPAN.poles, JAPAN.yellowLine, JAPAN.signs]).toEqual([true, true, true, true, true, 'yellow'])
})

it('hangs wires over the streets where they do', () => {
  expect(regionOf('US').poles).toBe(true)
  expect(regionOf('FR').poles).toBe(false)
})
