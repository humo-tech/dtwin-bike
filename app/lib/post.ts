// What's done to the finished picture: corners and the feet of things darkened (ambient occlusion), worked out from
// the depths alone at half the size, so that nothing has to be drawn twice
import { BufferGeometry, Camera, DepthStencilFormat, DepthTexture, Float32BufferAttribute, HalfFloatType, LinearFilter, Mesh, NearestFilter, NoBlending, RGFormat, Scene, ShaderMaterial, UnsignedInt248Type, Vector2, Vector4, WebGLRenderTarget, type PerspectiveCamera, type Texture, type WebGLRenderer } from 'three'

/** Smooth edges cost a third of a frame where the pixels are so fine that they hardly show */
const samplesAt = (ratio: number) => (ratio >= 1.9 ? 0 : 4)

const vertexShader = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`

/** How much of the sky each place sees, and how far off it is */
const occlusion = /* glsl */ `
uniform sampler2D uDepth;
uniform vec4 uLens; // near, far, half the view's width and height a metre away
const float REACH = 1.5; // metres
const int TAPS = 12;
float away(ivec2 p) {
  float d = texelFetch(uDepth, clamp(p, ivec2(0), textureSize(uDepth, 0) - 1), 0).r;
  return uLens.x * uLens.y / (uLens.y - d * (uLens.y - uLens.x));
}
vec3 place(ivec2 p) {
  return vec3(((vec2(p) + 0.5) / vec2(textureSize(uDepth, 0)) * 2.0 - 1.0) * uLens.zw, -1.0) * away(p);
}
vec3 nearer(vec3 a, vec3 b) { return abs(a.z) < abs(b.z) ? a : b; }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy) * 2;
  vec3 p = place(at);
  float z = -p.z;
  float shown = 1.0 - smoothstep(70.0, 150.0, z);
  gl_FragColor = vec4(1.0, z, 0.0, 1.0);
  if (shown <= 0.0) return;
  float wide = min(180.0, REACH * float(textureSize(uDepth, 0).y) / (2.0 * uLens.w * z));
  if (wide < 2.0) return;
  // The surface, from whichever neighbours are on it
  vec3 n = normalize(cross(nearer(place(at + ivec2(1, 0)) - p, p - place(at - ivec2(1, 0))), nearer(place(at + ivec2(0, 1)) - p, p - place(at - ivec2(0, 1)))));
  // Turned otherwise at each of four by four places, which the blur then takes together
  ivec2 cell = ivec2(gl_FragCoord.xy) & 3;
  float turn = float((cell.x * 4 + cell.y * 7 + cell.x * cell.y * 5) & 15) / 16.0;
  float sum = 0.0;
  for (int i = 0; i < TAPS; i++) {
    float t = (float(i) + 0.3 + 0.7 * turn) / float(TAPS);
    float a = (float(i) * 0.381966 + turn) * 6.28318;
    vec3 v = place(at + ivec2(vec2(cos(a), sin(a)) * t * wide)) - p;
    float vv = dot(v, v);
    float over = max(0.0, REACH * REACH - vv) / (REACH * REACH);
    sum += over * over * max(0.0, dot(v, n) - 0.015 - 0.0025 * z) / sqrt(vv + 0.0004);
  }
  float ao = clamp(1.0 - sum * 4.2 / float(TAPS), 0.12, 1.0);
  gl_FragColor.r = mix(1.0, ao, shown);
}`

/** Four by four, leaving out what's nearer or further */
const blur = /* glsl */ `
uniform sampler2D uFrom;
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  float z = texelFetch(uFrom, at, 0).g;
  vec2 sum = vec2(0.0);
  for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) {
    vec2 s = texelFetch(uFrom, clamp(at + ivec2(x, y), ivec2(0), textureSize(uFrom, 0) - 1), 0).rg;
    sum += vec2(s.r, 1.0) * max(0.001, 1.0 - abs(s.g - z) / (0.15 + 0.03 * z));
  }
  gl_FragColor = vec4(sum.x / sum.y, z, 0.0, 1.0);
}`

const finish = /* glsl */ `
uniform sampler2D uPicture;
uniform sampler2D uOcclusion;
varying vec2 vUv;
void main() {
  vec3 color = texture2D(uPicture, vUv).rgb * texture2D(uOcclusion, vUv).r;
  // The curve takes some of the colour out: put in first what it will take
  color = max(vec3(0.0), mix(vec3(dot(color, vec3(0.2126, 0.7152, 0.0722))), color, 1.16));
  // A little darker towards the corners, as through a lens; the middle is left alone
  vec2 off = vUv - 0.5;
  color *= 1.0 - 0.38 * smoothstep(0.15, 1.0, dot(off, off) * 2.0);
  gl_FragColor = vec4(color, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`

export class Post {
  private scene = new Scene()
  private eye = new Camera()
  private mesh: Mesh<BufferGeometry, ShaderMaterial>
  private picture = new WebGLRenderTarget(1, 1, { type: HalfFloatType, stencilBuffer: true, depthTexture: new DepthTexture(1, 1, UnsignedInt248Type) })
  private half = [0, 1].map(() => new WebGLRenderTarget(1, 1, { type: HalfFloatType, format: RGFormat, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter }))
  private size = new Vector2()
  private occlusion
  private blur
  private finish

  constructor() {
    const depth = this.picture.depthTexture!
    depth.format = DepthStencilFormat
    depth.minFilter = depth.magFilter = NearestFilter
    const make = (fragmentShader: string, from: Record<string, Texture>) =>
      new ShaderMaterial({ vertexShader, fragmentShader, depthTest: false, depthWrite: false, blending: NoBlending, uniforms: { uLens: { value: new Vector4() }, ...Object.fromEntries(Object.entries(from).map(([k, value]) => [k, { value }])) } })
    this.occlusion = make(occlusion, { uDepth: depth })
    this.blur = make(blur, { uFrom: this.half[0]!.texture })
    this.finish = make(finish, { uPicture: this.picture.texture, uOcclusion: this.half[1]!.texture })
    // One triangle over the whole screen
    this.mesh = new Mesh(new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)), this.finish)
    this.mesh.frustumCulled = false
    this.scene.add(this.mesh)
  }

  private pass(renderer: WebGLRenderer, material: ShaderMaterial, to: WebGLRenderTarget | null) {
    this.mesh.material = material
    renderer.setRenderTarget(to)
    renderer.render(this.scene, this.eye)
  }

  render(renderer: WebGLRenderer, scene: Scene, camera: PerspectiveCamera) {
    const { x: w, y: h } = renderer.getDrawingBufferSize(this.size)
    if (this.picture.width !== w || this.picture.height !== h) {
      this.picture.samples = samplesAt(renderer.getPixelRatio())
      this.picture.setSize(w, h)
      for (const t of this.half) t.setSize(Math.ceil(w / 2), Math.ceil(h / 2))
    }
    renderer.setRenderTarget(this.picture)
    renderer.render(scene, camera)
    const up = Math.tan((camera.fov * Math.PI) / 360)
    this.occlusion.uniforms.uLens!.value.set(camera.near, camera.far, up * camera.aspect, up)
    this.pass(renderer, this.occlusion, this.half[0]!)
    this.pass(renderer, this.blur, this.half[1]!)
    this.pass(renderer, this.finish, null)
  }

  dispose() {
    this.picture.depthTexture?.dispose()
    for (const t of [this.picture, ...this.half, this.occlusion, this.blur, this.finish, this.mesh.geometry]) t.dispose()
  }
}
