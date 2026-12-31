// The light of the scene, and the one place it's set: dusk as the app was drawn, or day. Every
// shader of ours shares these uniforms; the map's colours are in map.ts
import { Color, Vector3 } from 'three'

/** Shares of each, adding up to 1 */
export interface Light {
  dusk: number
  day: number
  /** Where the sun is: east, up, south */
  sun: [number, number, number]
}
/** Low, from the west-north-west; and high, from the south */
export const DUSK: Light = { dusk: 1, day: 0, sun: [-0.9, 0.35, -0.25] }
export const DAY: Light = { dusk: 0, day: 1, sun: [-0.45, 0.75, 0.5] }

type Shades = [dusk: string, day: string]
export function blend(l: Light, shades: Shades): string {
  const share = [l.dusk, l.day]
  const mixed = [1, 3, 5].map((at) => Math.round(shades.reduce((sum, c, i) => sum + parseInt(c.slice(at, at + 2), 16) * share[i]!, 0)))
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}
export const between = (l: Light, values: [dusk: number, day: number]) => l.dusk * values[0] + l.day * values[1]

const FOG: Shades = ['#4a3058', '#b4cfe2']
/** What shows at the end of a tunnel */
export const OUTSIDE: Shades = ['#ff9a78', '#e6f3ff']

export const lightUniforms = {
  /** How much of a shader's own dusk is left */
  uDusk: { value: 1 },
  /** Lamps and lit windows: 1 on, 0 off */
  uLamp: { value: 1 },
  uAmbient: { value: new Color(0, 0, 0) },
  uUp: { value: new Color(0, 0, 0) },
  uSun: { value: new Color(0, 0, 0) },
  uSunDir: { value: new Vector3(...DUSK.sun).normalize() },
  /** The sky, off a road seen at a glancing angle */
  uGlance: { value: new Color(0.42, 0.2, 0.26) },
  uFog: { value: new Color(FOG[0]) },
  uLight: { value: new Color(OUTSIDE[0]) },
}

/** For a fragment shader: `lit` takes the shader's own dusk, and adds whatever else shines */
export const LIGHT_GLSL = /* glsl */ `
uniform float uDusk;
uniform float uLamp;
uniform vec3 uAmbient;
uniform vec3 uUp;
uniform vec3 uSun;
uniform vec3 uSunDir;
vec3 lit(vec3 base, vec3 n, vec3 ambient, vec3 up, vec3 sunset) {
  float sun = max(0.0, dot(n, uSunDir));
  float sky = max(0.0, n.y);
  return base * ((ambient + up * sky + sunset * sun) * uDusk + uAmbient + uUp * sky + uSun * sun);
}`

const listeners = new Set<(l: Light) => void>()
let current = DUSK
export const lightNow = () => current

/** For what has materials of its own to turn up or down. Returns its stop */
export function onLight(f: (l: Light) => void): () => void {
  listeners.add(f)
  f(current)
  return () => listeners.delete(f)
}

export function setLight(l: Light) {
  current = l
  const u = lightUniforms
  u.uDusk.value = l.dusk
  u.uLamp.value = 1 - l.day
  u.uAmbient.value.setRGB(0.4, 0.46, 0.58).multiplyScalar(l.day)
  u.uUp.value.setRGB(0.16, 0.17, 0.18).multiplyScalar(l.day)
  u.uSun.value.setRGB(1.0, 0.92, 0.76).multiplyScalar(l.day)
  u.uSunDir.value.set(...l.sun).normalize()
  u.uGlance.value.setRGB(0.42, 0.2, 0.26).multiplyScalar(l.dusk).add(new Color(0.3, 0.38, 0.46).multiplyScalar(l.day))
  u.uFog.value.set(blend(l, FOG))
  u.uLight.value.set(blend(l, OUTSIDE))
  for (const f of listeners) f(l)
}
