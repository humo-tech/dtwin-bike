import { afterEach, describe, expect, it } from 'vitest'
import { clearAir, fog, haze } from '../app/lib/haze'
import { DAY, DUSK, lightUniforms, NIGHT, setAir, setLight } from '../app/lib/light'
import { BRITAIN } from '../app/lib/region'

afterEach(() => { setAir({}); setLight(DUSK) })

describe('haze', () => {
  it('has the colour of the sky at the horizon, whatever the light and the country', () => {
    for (const air of [{}, BRITAIN.air]) for (const l of [DAY, DUSK, NIGHT]) {
      setAir(air)
      setLight(l, 1)
      expect(fog.color.getHex()).toBe(lightUniforms.uHorizon.value.getHex())
    }
  })
  it('leaves the first hundred metres clear, and comes closer with the thrill', () => {
    setLight(DAY, 1)
    expect([haze.value.x, haze.value.y]).toEqual([120, 700])
    expect([fog.near, fog.far]).toEqual([120, 700])
    setLight(DAY, 1.4)
    expect(fog.near).toBeLessThan(120)
    expect(fog.far).toBeLessThan(700)
  })
  it('is gone in a tunnel, and back after it', () => {
    setLight(DAY, 1)
    clearAir(true)
    expect(fog.near).toBeGreaterThan(1e5)
    clearAir(false)
    expect(fog.far).toBe(700)
  })
})
