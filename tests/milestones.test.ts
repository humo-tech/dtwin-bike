import { describe, expect, it } from 'vitest'
import { marksNear, tierOf } from '../app/lib/milestones'

describe('milestones', () => {
  it('makes more of every fifth, and most of every tenth', () => {
    expect([1, 4, 5, 9, 10, 15, 20].map(tierOf)).toEqual([1, 1, 2, 1, 3, 2, 3])
  })
  it('puts them where the kilometres will be ridden', () => {
    expect(marksNear(0, 0, 5000, false)).toEqual([])
    expect(marksNear(700, 700, 5000, false)).toEqual([{ km: 1, s: 1000 }])
    expect(marksNear(1040, 1040, 5000, false)).toEqual([{ km: 1, s: 1000 }]) // still in the drone's view
    expect(marksNear(1100, 1100, 5000, false)).toEqual([])
    expect(marksNear(1700, 1700, 1900, false)).toEqual([]) // past the finish
  })
  it('carries on round a loop', () => {
    // 1.5 km round; the second kilometre falls 500 m into the second lap
    expect(marksNear(1700, 200, 1500, true)).toEqual([{ km: 2, s: 500 }])
    expect(marksNear(2800, 1300, 1500, true)).toEqual([{ km: 3, s: 0 }])
  })
  it('leaves tunnels alone', () => {
    expect(marksNear(700, 700, 5000, false, (s) => s > 900 && s < 1100)).toEqual([])
  })
})
