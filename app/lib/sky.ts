// The sky behind it all: haze at the horizon, the sun or the moon, and stars by night
// It also lights what stands under it, as the scene's environment
import { BackSide, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three'
import { LIGHT_GLSL, lightUniforms, onLight } from './light'

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  // Round the camera wherever it is, and behind everything
  vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
  gl_Position = p.xyww;
}`

const fragmentShader = /* glsl */ `${LIGHT_GLSL}
uniform float uNight;
uniform float uDawn;
uniform float uLand; // 1 to have the land below, as the light that comes up from it
varying vec3 vDir;
float hash(vec3 p) {
  p = fract(p * 0.3183099 + 0.1);
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
void main() {
  vec3 dir = normalize(vDir);
  float h = max(0.0, dir.y);
  vec3 color = skyAt(dir);
  float near = max(0.0, dot(dir, uSunDir));
  vec3 warm = mix(mix(mix(vec3(1.0, 0.95, 0.82), vec3(1.0, 0.80, 0.48), uDawn), vec3(1.0, 0.55, 0.30), uDusk), vec3(0.75, 0.82, 1.0), uNight);
  color += warm * (pow(near, 6.0) * 0.10 + pow(near, 2.5) * 0.42 * uDawn + pow(near, 90.0) * 0.35) * (1.0 - 0.75 * uNight);
  color = mix(color, warm * 1.5, smoothstep(0.99975, 0.99988, near));
  vec3 cell = floor(dir * 190.0);
  float star = step(0.9975, hash(cell)) * smoothstep(0.5, 0.1, length(fract(dir * 190.0) - 0.5));
  color += star * smoothstep(0.05, 0.3, h) * (uNight + 0.25 * uDusk) * (0.4 + 0.6 * hash(cell + 7.0));
  // Into the haze of the ground, and nothing else below the horizon
  color = mix(uHorizon, color, smoothstep(-0.01, 0.11, dir.y));
  color = mix(color, lit(vec3(0.16, 0.17, 0.12), vec3(0.0, 1.0, 0.0), vec3(0.09, 0.10, 0.21), vec3(0.0), vec3(0.3, 0.16, 0.14)), uLand * smoothstep(0.02, -0.1, dir.y));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

export class Sky {
  private material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: BackSide,
    depthWrite: false,
    uniforms: { ...lightUniforms, uNight: { value: 0 }, uDawn: { value: 0 }, uLand: { value: 0 } },
  })
  readonly mesh = new Mesh(new SphereGeometry(1, 32, 24), this.material)
  private stale = true
  private made?: WebGLRenderTarget
  private unlight = onLight((l) => {
    this.material.uniforms.uNight!.value = l.night
    this.material.uniforms.uDawn!.value = (l.dawn ?? 0) * l.day
    this.stale = true
  })

  constructor() {
    this.mesh.frustumCulled = false
    // Last of what's solid, so that only what's left of the screen is filled
    this.mesh.renderOrder = 1
  }

  /** The sky as a light, for `scene.environment`: blurred once whenever it changes */
  environment(renderer: WebGLRenderer): Texture {
    if (this.stale || !this.made) {
      this.stale = false
      const around = new Scene().add(new Mesh(this.mesh.geometry, this.material))
      const maker = new PMREMGenerator(renderer)
      const old = this.made
      this.material.uniforms.uLand!.value = 1
      this.made = maker.fromScene(around, 0.03, 0.1, 10)
      this.material.uniforms.uLand!.value = 0
      maker.dispose()
      old?.dispose()
    }
    return this.made.texture
  }

  dispose() {
    this.unlight()
    this.made?.dispose()
    this.mesh.geometry.dispose()
    this.material.dispose()
  }
}
