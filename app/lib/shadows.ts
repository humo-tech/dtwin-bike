// Shadows: one map of what the sun sees round the rider, and mostly ahead. Three.js's own materials read it by
// themselves, our shaders through `sunlit()` and `lit()`
import { Vector3, type DirectionalLight } from 'three'
import type { LngLat } from './geo'
import { CASTERS, lightUniforms } from './light'

const LAT_M = 111_195
/** The square it covers, in metres, and how far ahead of the rider its middle is */
export const SPAN = 150
export const LEAD = 50
const TEXELS = 2048
const OFF = 160 // from the middle to the light
/** Lower than this the shadows would reach over everything */
const LOWEST = 0.34

/** Where the light shines from, never too low */
export function raised(dir: Vector3): Vector3 {
  const d = dir.clone().normalize()
  if (d.y >= LOWEST) return d
  const flat = Math.hypot(d.x, d.z) || 1
  const k = Math.sqrt(1 - LOWEST ** 2) / flat
  return new Vector3(d.x * k, LOWEST, d.z * k)
}

/** The middle of the map, moved by less than a texel so that its texels stay where they are on the ground:
 * the edges of the shadows would crawl otherwise. `at` is the rider, in metres from some fixed point */
export function steady(middle: Vector3, at: Vector3, dir: Vector3, texel = SPAN / TEXELS): Vector3 {
  const z = dir.clone().normalize()
  const x = new Vector3(0, 1, 0).cross(z).normalize()
  const y = z.clone().cross(x)
  const there = middle.clone().add(at)
  const out = middle.clone()
  for (const axis of [x, y]) {
    const v = there.dot(axis)
    out.addScaledVector(axis, Math.round(v / texel) * texel - v)
  }
  return out
}

export class Shadows {
  constructor(private sun: DirectionalLight, private start: LngLat) {
    sun.castShadow = true
    const { shadow } = sun
    shadow.mapSize.set(TEXELS, TEXELS)
    Object.assign(shadow.camera, { left: -SPAN / 2, right: SPAN / 2, top: SPAN / 2, bottom: -SPAN / 2, near: 1, far: OFF * 2 })
    shadow.camera.updateProjectionMatrix()
    shadow.camera.layers.enable(CASTERS)
    shadow.radius = 1.6
    shadow.bias = -0.0006
    shadow.normalBias = 0.06
    lightUniforms.uShadowMatrix.value = shadow.matrix
  }

  /** Points it at the road ahead. `dir`: to the light */
  aim([lng, lat]: LngLat, altitude: number, heading: [number, number], dir: Vector3, inside: boolean) {
    // In metres from the start, for the shadows to lie still as all of it moves past
    const at = new Vector3((lng - this.start[0]) * LAT_M * Math.cos((lat * Math.PI) / 180), altitude, -(lat - this.start[1]) * LAT_M)
    const d = raised(dir)
    const middle = steady(new Vector3(heading[0] * LEAD, 0, -heading[1] * LEAD), at, d)
    this.sun.position.copy(middle).addScaledVector(d, OFF)
    this.sun.target.position.copy(middle)
    // Underground there's no sun. It's only hidden, as switching it off would have every shader made anew
    this.sun.shadow.autoUpdate = !inside
    this.sun.shadow.intensity = inside ? 0 : 1
    const map = this.sun.shadow.map
    lightUniforms.uShadowMap.value = map?.depthTexture ?? null
    lightUniforms.uShadowOn.value = map && !inside ? 1 : 0
  }

  dispose() {
    this.sun.shadow.map?.depthTexture?.dispose()
    this.sun.dispose()
    lightUniforms.uShadowMap.value = null
    lightUniforms.uShadowOn.value = 0
  }
}
