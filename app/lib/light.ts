// The light of the scene, and the one place it's set: dusk as the app was drawn, day, night, or between. Every
// shader of ours shares these uniforms
import { Color, Vector3 } from 'three'
import { haze } from './haze'

/** Shares of each, adding up to 1 */
export interface Light {
  dusk: number
  day: number
  night: number
  /** Where the sun is: east, up, south */
  sun: [number, number, number]
}
/** Low, from the west-north-west; and high, from the south */
export const DUSK: Light = { dusk: 1, day: 0, night: 0, sun: [-0.9, 0.35, -0.25] }
export const DAY: Light = { dusk: 0, day: 1, night: 0, sun: [-0.45, 0.75, 0.5] }
export const NIGHT: Light = { dusk: 0, day: 0, night: 1, sun: DUSK.sun }
const MOON = new Vector3(0.45, 0.8, 0.4)

/** Without a night of their own, colours are dusk's, gone dark and blue */
export type Shades = [dusk: string, day: string, night?: string]
const DARKER = [0.5, 0.56, 0.68]
export function blend(l: Light, shades: Shades): string {
  const [dusk, day, night] = shades
  const mixed = [1, 3, 5].map((at, i) => {
    const of = (c: string) => parseInt(c.slice(at, at + 2), 16)
    return Math.round(of(dusk) * l.dusk + of(day) * l.day + (night ? of(night) : of(dusk) * DARKER[i]!) * l.night)
  })
  return `#${mixed.map((v) => v.toString(16).padStart(2, '0')).join('')}`
}
export const between = (l: Light, values: [dusk: number, day: number, night: number]) => l.dusk * values[0] + l.day * values[1] + l.night * values[2]

const FOG: Shades = ['#4a3058', '#b4cfe2', '#11152f']
/** What shows at the end of a tunnel */
export const OUTSIDE: Shades = ['#ff9a78', '#e6f3ff', '#26305e']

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

/** `near` is how close the haze comes: 0 for hardly, 1 for a few hundred metres, and beyond */
export function setLight(l: Light, near = 0) {
  haze.value = 1900 * 0.34 ** near
  current = l
  const u = lightUniforms
  u.uDusk.value = l.dusk
  u.uLamp.value = 1 - l.day
  const mix = (c: Color, day: [number, number, number], night: [number, number, number]) =>
    c.setRGB(day[0] * l.day + night[0] * l.night, day[1] * l.day + night[1] * l.night, day[2] * l.day + night[2] * l.night)
  mix(u.uAmbient.value, [0.4, 0.46, 0.58], [0.1, 0.115, 0.21])
  mix(u.uUp.value, [0.16, 0.17, 0.18], [0.04, 0.05, 0.09])
  mix(u.uSun.value, [1.0, 0.92, 0.76], [0.1, 0.13, 0.22])
  // By night it's the moon
  u.uSunDir.value.set(...l.sun).normalize().lerp(MOON, l.night).normalize()
  mix(u.uGlance.value, [0.3, 0.38, 0.46], [0.07, 0.09, 0.18]).add(new Color(0.42, 0.2, 0.26).multiplyScalar(l.dusk))
  u.uFog.value.set(blend(l, FOG))
  u.uLight.value.set(blend(l, OUTSIDE))
  for (const f of listeners) f(l)
}
