// The sky behind it all: haze at the horizon, the sun or the moon, and stars by night
import { BackSide, Color, Mesh, ShaderMaterial, SphereGeometry } from 'three'
import { blend, lightUniforms, onLight, type Shades } from './light'

const UP: Shades = ['#141a44', '#3f8ddd', '#050918']
const LOW: Shades = ['#f0776c', '#cfe6f6', '#27336b']

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Round the camera wherever it is, and behind everything
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`

const fragmentShader = /* glsl */ `
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uFog;
uniform vec3 uSunDir;
uniform float uDusk;
uniform float uNight;
varying vec3 vDir;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  vec3 dir = normalize(vDir);
  float h = max(0.0, dir.y);
  vec3 color = mix(uHorizon, uZenith, pow(smoothstep(0.0, 0.62, h), 0.62));
  float near = max(0.0, dot(dir, uSunDir));
  vec3 warm = mix(mix(vec3(1.0, 0.95, 0.82), vec3(1.0, 0.55, 0.30), uDusk), vec3(0.75, 0.82, 1.0), uNight);
  color += warm * (pow(near, 6.0) * 0.10 + pow(near, 90.0) * 0.35) * (1.0 - 0.75 * uNight);
  color = mix(color, warm * 1.5, smoothstep(0.99975, 0.99988, near));
  vec3 cell = floor(dir * 190.0);
  float star = step(0.9975, hash(cell)) * smoothstep(0.5, 0.1, length(fract(dir * 190.0) - 0.5));
  color += star * smoothstep(0.05, 0.3, h) * (uNight + 0.25 * uDusk) * (0.4 + 0.6 * hash(cell + 7.0));
  // Into the haze of the ground, and nothing else below the horizon
  color = mix(uFog, color, smoothstep(-0.01, 0.11, dir.y));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

export class Sky {
  private material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: BackSide,
    depthWrite: false,
    uniforms: { ...lightUniforms, uZenith: { value: new Color() }, uHorizon: { value: new Color() }, uNight: { value: 0 } },
  })
  readonly mesh = new Mesh(new SphereGeometry(1, 32, 24), this.material)
  private unlight = onLight((l) => {
    this.material.uniforms.uZenith!.value.set(blend(l, UP))
    this.material.uniforms.uHorizon!.value.set(blend(l, LOW))
    this.material.uniforms.uNight!.value = l.night
  })

  constructor() {
    this.mesh.frustumCulled = false
    // Last of what's solid, so that only what's left of the screen is filled
    this.mesh.renderOrder = 1
  }

  dispose() {
    this.unlight()
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
