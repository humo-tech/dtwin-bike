import { describe, expect, it } from 'vitest'
import { ANGLES, Angles } from '../app/lib/angles'

describe('Angles', () => {
  it('goes through them all before any comes again, and never the same twice running', () => {
    const angles = new Angles()
    const n = ANGLES.place.length
    const dealt = Array.from({ length: n * 20 }, () => angles.next('place'))
    for (let i = 0; i < dealt.length; i += n) expect(new Set(dealt.slice(i, i + n)).size).toBe(n)
    dealt.forEach((d, i) => expect(d).not.toBe(dealt[i - 1]))
  })
})
