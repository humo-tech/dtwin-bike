import { describe, expect, it } from 'vitest'
import type { Landmark } from '../app/lib/landmarks'
import { isAhead, whereabouts } from '../app/lib/placeSign'

const shrine: Landmark = { name: '八幡宮', type: '神社', s: 500, at: [139, 35], off: 83, side: '左', weight: 2 }

describe('the sign of a place', () => {
  it('says what it is and where', () => {
    expect(whereabouts(shrine)).toBe('神社 ・ 左 80 m')
    expect(whereabouts({ ...shrine, side: undefined, off: 6 })).toBe('神社 ・ すぐそば')
  })
  it('is there until the rider is by it, and not on the next lap', () => {
    expect([400, 503, 520].map((s) => isAhead(shrine, s))).toEqual([true, true, false])
    expect(isAhead({ ...shrine, s: 4900 }, 20)).toBe(false)
  })
})
