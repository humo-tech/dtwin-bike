import { expect, it } from 'vitest'
import { Trace } from '../app/lib/trace'

it('draws what was measured where it was, and nothing before there is a line', () => {
  const t = new Trace(4000)
  expect(t.line('hr')).toBeUndefined()
  t.add(0, { speed: 20, hr: undefined })
  expect(t.line('speed')).toBeUndefined()
  t.add(1, { speed: 30 })
  t.add(2000, { speed: 40 })
  const line = t.line('speed')!
  expect(line.points).toHaveLength(2)
  expect(line.points[0]![1]).toBe(25) // two in the same place
  expect(line.points[1]![0]).toBeCloseTo(0.5, 2)
  expect([line.lo, line.hi]).toEqual([25, 40])
  expect(t.line('hr')).toBeUndefined()
  t.add(4000, { speed: 30 })
  expect(t.line('speed')!.points).toHaveLength(3)
  t.clear()
  expect(t.line('speed')).toBeUndefined()
})
