import { Fog, ShaderChunk, Vector2 } from 'three'

/** Where the haze begins and where it's thickest, in metres: one value for every shader of ours */
export const haze = { value: new Vector2(120, 700) }

/** The same haze for Three.js's own materials; `setLight` keeps its colour in step, `clearAir` its reach */
export const fog = new Fog(0xffffff, haze.value.x, haze.value.y)

/** `near` is how close it comes: 1 as it's meant to look, 0 for a good deal further off */
export function setHaze(near: number) {
  haze.value.set(120, 700).multiplyScalar(1.7 ** (1 - near))
  clearAir(false)
}

/** None of it inside a tunnel. Our own shaders see to that themselves */
export function clearAir(clear: boolean) {
  fog.near = clear ? 1e6 : haze.value.x
  fog.far = clear ? 2e6 : haze.value.y
}

/** Something always stays of what's far off, or hills would be gone altogether */
const MOST = 0.88
export const HAZE_GLSL = /* glsl */ `
uniform vec2 uHaze;
float hazeAt(float d) { return ${MOST} * smoothstep(uHaze.x, uHaze.y, d); }`

ShaderChunk.fog_vertex = /* glsl */ `#ifdef USE_FOG
  vFogDepth = length(mvPosition.xyz);
#endif`
ShaderChunk.fog_fragment = /* glsl */ `#ifdef USE_FOG
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, ${MOST} * smoothstep(fogNear, fogFar, vFogDepth));
#endif`
