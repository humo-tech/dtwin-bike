// The light of the scene, and the one place it's set: dusk as the app was drawn, day, night, or between. Every
// shader of ours shares these uniforms
import { Color, Matrix4, Vector3, type DepthTexture } from 'three'
import { fog, haze, HAZE_GLSL, setHaze } from './haze'
import type { Region } from './region'

/** Shares of each, adding up to 1 */
export interface Light {
  dusk: number
  day: number
  night: number
  /** How much of the day is early morning, 0 to 1 */
  dawn?: number
  /** Where the sun is: east, up, south */
  sun: [number, number, number]
}
/** Low, from the west-north-west; and high, from the south */
export const DUSK: Light = { dusk: 1, day: 0, night: 0, sun: [-0.9, 0.35, -0.25] }
export const DAY: Light = { dusk: 0, day: 1, night: 0, sun: [-0.5, 0.8, 0.45] }
/** An hour or so after sunrise: a day whose sun is low in the east, and golden */
export const MORNING: Light = { dusk: 0, day: 1, night: 0, dawn: 1, sun: [0.86, 0.36, 0.36] }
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

const ZENITH: Shades = ['#141a44', '#2a78d4', '#050918']
/** The haze has this colour too, so that the land ends in the sky without a seam */
const HORIZON: Shades = ['#f0776c', '#9fd0f8', '#27336b']
/** Early in the morning, whatever the country */
const EARLY = { zenith: new Color('#2f86ea'), horizon: new Color('#a9cdf2'), sun: [1.85, 1.32, 0.8], ambient: [0.2, 0.23, 0.38] } as const
/** What shows at the end of a tunnel */
export const OUTSIDE: Shades = ['#ff9a78', '#e6f3ff', '#26305e']

/** The layer of what's there only to cast shadows, simpler than what's seen */
export const CASTERS = 1

export const lightUniforms = {
  /** How much of a shader's own dusk is left */
  uDusk: { value: 1 },
  /** Lamps and lit windows: 1 on, 0 off */
  uLamp: { value: 1 },
  uAmbient: { value: new Color(0, 0, 0) },
  uUp: { value: new Color(0, 0, 0) },
  uSun: { value: new Color(0, 0, 0) },
  uSunDir: { value: new Vector3(...DUSK.sun).normalize() },
  /** The sky overhead, and low down */
  uZenith: { value: new Color(ZENITH[0]) },
  uHorizon: { value: new Color(HORIZON[0]) },
  uHaze: haze,
  uLight: { value: new Color(OUTSIDE[0]) },
  /** What the sun sees, from `shadows.ts`; not there yet, or in a tunnel, `uShadowOn` is 0 */
  uShadowMap: { value: null as DepthTexture | null },
  uShadowMatrix: { value: new Matrix4() },
  uShadowOn: { value: 0 },
}

/** For a fragment shader: `lit` takes the shader's own dusk, and adds whatever else shines. Where shadows fall,
 * set `shade` to `sunlit` of the place first, in metres from the rider */
export const LIGHT_GLSL = /* glsl */ `${HAZE_GLSL}
uniform float uDusk;
uniform float uLamp;
uniform vec3 uAmbient;
uniform vec3 uUp;
uniform vec3 uSun;
uniform vec3 uSunDir;
uniform highp sampler2DShadow uShadowMap;
uniform mat4 uShadowMatrix;
uniform float uShadowOn;
uniform vec3 uZenith;
uniform vec3 uHorizon;
float shade = 1.0;
vec3 skyAt(vec3 dir) {
  return mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.62, dir.y), 0.62));
}
// The sky, mirrored in something like glass: hardly, seen straight on, and much at a glancing angle
vec3 mirrored(vec3 n, vec3 eye) {
  vec3 to = reflect(-eye, n);
  return skyAt(to) * smoothstep(-0.15, 0.12, to.y) * (0.05 + 0.95 * pow(1.0 - clamp(dot(n, eye), 0.0, 1.0), 5.0));
}
float sunlit(vec3 p, vec3 n) {
  if (uShadowOn < 0.5) return 1.0;
  // Off the surface by more, the more the light only grazes it: it would shade itself in stripes
  vec3 q = (uShadowMatrix * vec4(p + n * (0.08 + 0.3 * (1.0 - clamp(dot(n, uSunDir), 0.0, 1.0))), 1.0)).xyz;
  // It ends softly, where nobody will notice
  vec2 off = abs(q.xy - 0.5) * 2.0;
  float end = smoothstep(0.86, 0.99, max(off.x, off.y));
  if (end >= 1.0 || q.z >= 1.0) return 1.0;
  q.z -= 0.0008;
  vec2 texel = 1.3 / vec2(textureSize(uShadowMap, 0));
  float sum = 0.0;
  for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) sum += texture(uShadowMap, q + vec3(vec2(x, y) * texel, 0.0));
  return mix(sum / 9.0, 1.0, end);
}
vec3 lit(vec3 base, vec3 n, vec3 ambient, vec3 up, vec3 sunset) {
  float sun = max(0.0, dot(n, uSunDir)) * shade;
  float sky = max(0.0, n.y);
  return base * ((ambient + up * sky + sunset * sun) * uDusk + uAmbient + uUp * sky + uSun * sun);
}`

const listeners = new Set<(l: Light) => void>()
let current = DUSK
let nearness = 0
export const lightNow = () => current

/** For what has materials of its own to turn up or down. Returns its stop */
export function onLight(f: (l: Light) => void): () => void {
  listeners.add(f)
  f(current)
  return () => listeners.delete(f)
}

let air: Region['air'] = {}
/** The sky by day, as it is where one rides */
export function setAir(of: Region['air']) {
  air = of
  setLight(current, nearness)
}

/** `near` is how close the haze comes, as `setHaze` has it */
export function setLight(l: Light, near = 0) {
  setHaze(near)
  current = l
  nearness = near
  const u = lightUniforms
  u.uDusk.value = l.dusk
  u.uLamp.value = 1 - l.day
  const dawn = (l.dawn ?? 0) * l.day
  const early = (day: [number, number, number], then: readonly [number, number, number]) => day.map((v, i) => v + (then[i]! - v) * (l.dawn ?? 0)) as [number, number, number]
  const mix = (c: Color, day: [number, number, number], night: [number, number, number]) =>
    c.setRGB(day[0] * l.day + night[0] * l.night, day[1] * l.day + night[1] * l.night, day[2] * l.day + night[2] * l.night)
  mix(u.uAmbient.value, early([0.2, 0.25, 0.37], EARLY.ambient), [0.1, 0.115, 0.21])
  mix(u.uUp.value, [0.16, 0.17, 0.18], [0.04, 0.05, 0.09])
  mix(u.uSun.value, early([1.5, 1.37, 1.1], EARLY.sun), [0.1, 0.13, 0.22])
  // By night it's the moon
  u.uSunDir.value.set(...l.sun).normalize().lerp(MOON, l.night).normalize()
  u.uZenith.value.set(blend(l, [ZENITH[0], air.zenith ?? ZENITH[1], ZENITH[2]]))
  u.uHorizon.value.set(blend(l, [HORIZON[0], air.horizon ?? HORIZON[1], HORIZON[2]]))
  u.uZenith.value.lerp(EARLY.zenith, dawn)
  u.uHorizon.value.lerp(EARLY.horizon, dawn)
  fog.color.copy(u.uHorizon.value)
  u.uLight.value.set(blend(l, OUTSIDE))
  for (const f of listeners) f(l)
}
