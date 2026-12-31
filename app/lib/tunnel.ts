// A tunnel round the road. MapLibre's ground can't have holes, so from outside each mouth first
// wipes the depth behind it, and what's inside shows through; once the camera is in, the map
// isn't seen at all (riderLayer draws the whole view)
import { haze } from './haze'
import { AlwaysDepth, BufferGeometry, EqualStencilFunc, ReplaceStencilOp, Color, DoubleSide, Float32BufferAttribute, Group, Mesh, ShaderMaterial, Vector3 } from 'three'

const vertexShader = /* glsl */ `
attribute vec3 aTube; // metres up from the road, metres along the course, side (-1 left, 1 right)
varying vec3 vTube;
varying vec3 vNormal2;
varying vec3 vFromRider;
void main() {
  vTube = aTube;
  vNormal2 = normal;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vFromRider = p.xyz;
  p.y += max(0.0, length(p.xz) - 80.0) * 0.006; // as the road is lifted
  gl_Position = projectionMatrix * viewMatrix * p;
}`

const common = /* glsl */ `
uniform vec3 uCamera;
uniform vec3 uFog;
uniform float uHaze;
varying vec3 vTube;
varying vec3 vNormal2;
varying vec3 vFromRider;
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
float band(float x, float a, float b, float w) {
  return smoothstep(a - w, a + w, x) * (1.0 - smoothstep(b - w, b + w, x));
}`

export const LIGHT_GAP = 8

const inner = /* glsl */ `${common}
void main() {
  float h = vTube.x;
  float s = vTube.y;
  vec2 px = max(fwidth(vTube.xy), vec2(0.0005));
  float near = 1.0 - smoothstep(0.05, 0.25, max(px.x, px.y));

  // Sprayed concrete, stained along the joints; glazed panels up to head height
  float joint = band(fract(s / 12.0), 0.0, 0.012, px.y / 12.0);
  vec3 base = vec3(0.34, 0.32, 0.32) * (0.62 + 0.5 * noise(vec2(h * 1.3, s * 0.35))) * (0.85 + 0.3 * noise(vec2(h * 0.5, s * 4.0)));
  base *= 1.0 - 0.55 * joint;
  float panels = band(h, 0.35, 2.5, px.x);
  vec2 cell = vec2(h / 0.43, s / 1.2);
  float grout = band(fract(cell.x), 0.04, 0.96, px.x / 0.43) * band(fract(cell.y), 0.015, 0.985, px.y / 1.2);
  vec3 tile = vec3(0.74, 0.72, 0.66) * (0.86 + 0.14 * hash(floor(cell))) * mix(1.0, 0.55 + 0.45 * grout, near);
  tile *= 0.55 + 0.45 * smoothstep(0.2, 1.5, h + 0.5 * noise(vec2(s * 0.6, 3.0)));
  tile = mix(tile, vec3(0.10, 0.42, 0.36), band(h, 1.55, 1.72, px.x));
  base = mix(base, tile, panels);
  if (h < 0.05) base = vec3(0.20, 0.19, 0.20);

  // Sodium lamps down both shoulders of the vault
  vec3 sodium = vec3(1.0, 0.56, 0.20);
  float along = (fract(s / ${LIGHT_GAP.toFixed(1)}) - 0.5) * ${LIGHT_GAP.toFixed(1)};
  float up = h - 3.7;
  float pool = exp(-(along * along * 0.12 + up * up * 0.10));
  vec3 color = base * sodium * (0.34 + 1.35 * pool);
  float lamp = band(along, -0.75, 0.75, px.y) * band(up, -0.10, 0.10, px.x);
  color += lamp * vec3(1.0, 0.80, 0.48) * 1.6 + sodium * 0.30 * exp(-length(vec2(along * 0.7, up)) * 2.4);

  // The way out, every 50 m on the left: a green sign with somebody running
  float exitAt = (fract(s / 50.0) - 0.5) * 50.0;
  if (vTube.z < 0.0) {
    float sign = band(exitAt, -0.55, 0.55, px.y) * band(h, 2.62, 3.02, px.x);
    vec2 m = vec2(exitAt, h - 2.82);
    float man = max(1.0 - smoothstep(0.035, 0.05, length(m - vec2(0.03, 0.12))), band(abs(m.x + m.y * 0.5), -1.0, 0.04, 0.01) * band(m.y, -0.14, 0.07, 0.01));
    float arrow = band(m.x, 0.18, 0.42, 0.01) * band(m.y, -0.02, 0.02, 0.01);
    color = mix(color, mix(vec3(0.02, 0.62, 0.30), vec3(0.95), max(man, arrow)), sign);
  }

  color = mix(color, vec3(0.36, 0.16, 0.055), 1.0 - exp(-length(vFromRider) / 260.0));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

const outer = /* glsl */ `${common}
void main() {
  vec2 px = max(fwidth(vTube.xy), vec2(0.0005));
  vec3 n = normalize(vNormal2);
  // Shuttered concrete, streaked by rain
  vec2 c = vec2(vTube.x / 0.9, vTube.y / 1.8);
  float seam = band(fract(c.x), 0.025, 0.975, px.x / 0.9) * band(fract(c.y), 0.015, 0.985, px.y / 1.8);
  vec3 base = vec3(0.40, 0.38, 0.45) * (0.7 + 0.35 * noise(vec2(vTube.x * 0.4, vTube.y * 2.5))) * mix(1.0, 0.62 + 0.38 * seam, 1.0 - smoothstep(0.1, 0.4, max(px.x, px.y)));
  float sun = max(0.0, dot(n, normalize(vec3(-0.9, 0.35, -0.25))));
  vec3 color = base * (vec3(0.20, 0.19, 0.34) + vec3(0.62, 0.30, 0.24) * sun);
  // Lamplight spilling out round the mouth
  color += base * vec3(1.0, 0.50, 0.18) * 0.9 * vTube.z;
  color = mix(color, uFog, 0.88 * (1.0 - exp(-pow(length(vFromRider) / uHaze, 1.5))));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

const mask = /* glsl */ `${common}
void main() {
  if (dot(uCamera - vFromRider, vNormal2) < 0.0) discard; // seen from inside
  gl_FragDepth = 1.0;
  gl_FragColor = vec4(0.22, 0.095, 0.03, 1.0);
  #include <colorspace_fragment>
}`

export const DAYLIGHT = '#ff9a78'
const daylight = /* glsl */ `${common}
uniform vec3 uLight;
void main() {
  if (dot(uCamera - vFromRider, vNormal2) > 0.0) discard; // seen from outside
  vec3 color = mix(uLight * 1.25, uLight * vec3(0.62, 0.42, 0.72), smoothstep(0.0, 6.0, vTube.x));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

export function tunnelMaterials() {
  const uniforms = { uCamera: { value: new Vector3() }, uFog: { value: new Color('#4a3058') }, uHaze: haze, uLight: { value: new Color(DAYLIGHT) } }
  const make = (fragmentShader: string, options = {}) => new ShaderMaterial({ vertexShader, fragmentShader, side: DoubleSide, uniforms, ...options })
  return {
    uniforms,
    inner: make(inner),
    outer: make(outer),
    // The depth test judges the depth a shader writes, so wiping it takes two passes: mark where
    // the mouth can be seen, then set the far depth there whatever was in it
    mark: make(mask.replace('gl_FragDepth = 1.0;', ''), { colorWrite: false, depthWrite: false, stencilWrite: true, stencilRef: 1, stencilZPass: ReplaceStencilOp }),
    mask: make(mask, { depthFunc: AlwaysDepth, stencilWrite: true, stencilRef: 1, stencilFunc: EqualStencilFunc }),
    // Leaves no depth, so a rider already out in it still shows, dark against the light
    daylight: make(daylight, { depthWrite: false }),
  }
}
export type TunnelMaterials = ReturnType<typeof tunnelMaterials>

/** The bore's outline from the left foot over the top to the right: metres right, metres up */
export function arch(half: number, out = 0): [number, number][] {
  const wall = 2.8
  const rise = Math.min(half * 0.9, 3)
  const pts: [number, number][] = []
  for (const y of [0, 0.35, 1.4, 2.5]) pts.push([-half - out, y])
  const N = 14
  for (let i = 0; i <= N; i++) {
    const a = Math.PI * (1 - i / N)
    pts.push([Math.cos(a) * (half + out), wall + Math.sin(a) * (rise + out)])
  }
  for (const y of [2.5, 1.4, 0.35, 0]) pts.push([half + out, y])
  return pts
}

export interface Section {
  s: number
  /** Half the bore's width */
  half: number
  /** Local position of a point `x` metres right of the middle and `y` up from the road */
  at: (x: number, y: number) => [number, number, number]
  /** East/north */
  heading: [number, number]
}

class Faces {
  position: number[] = []
  normal: number[] = []
  tube: number[] = []
  quad(p: [number, number, number][], n: [number, number, number][], t: [number, number, number][]) {
    for (const i of [0, 1, 2, 0, 2, 3]) this.one(p[i]!, n[i]!, t[i]!)
  }
  one(p: [number, number, number], n: [number, number, number], t: [number, number, number]) {
    this.position.push(...p)
    this.normal.push(...n)
    this.tube.push(...t)
  }
  mesh(material: ShaderMaterial, order: number) {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('aTube', new Float32BufferAttribute(this.tube, 3))
    const m = new Mesh(g, material)
    m.renderOrder = order
    return m
  }
}

/** One stretch of a tunnel; `mouths` says which of its ends are out in the open */
export function buildTunnel(sections: Section[], mouths: { start: boolean; end: boolean }, materials: TunnelMaterials): Group {
  const group = new Group()
  if (sections.length < 2) return group
  const bore = new Faces()
  const shell = new Faces()
  for (let i = 1; i < sections.length; i++) {
    const [a, b] = [sections[i - 1]!, sections[i]!]
    for (const [faces, out] of [[bore, 0], [shell, 0.5]] as const) {
      const pa = arch(a.half, out)
      const pb = arch(b.half, out)
      const facing = (c: Section, [x, y]: [number, number]): [number, number, number] => {
        const up = Math.max(0, y - 2.5)
        const l = Math.hypot(x, up) || 1
        return [(c.heading[1] * x) / l, up / l, (c.heading[0] * x) / l]
      }
      for (let j = 1; j < pa.length; j++) {
        const corners = [[a, pa[j - 1]!], [a, pa[j]!], [b, pb[j]!], [b, pb[j - 1]!]] as const
        faces.quad(
          corners.map(([c, p]) => c.at(p[0], p[1])),
          corners.map(([c, p]) => facing(c, p)),
          corners.map(([c, p]) => [p[1], c.s, out ? 0 : Math.sign((pa[j]![0] + pa[j - 1]![0]) / 2)]),
        )
      }
    }
    const floor = [[a, -a.half], [a, a.half], [b, b.half], [b, -b.half]] as const
    bore.quad(floor.map(([c, x]) => c.at(x, -0.03)), floor.map(() => [0, 1, 0]), floor.map(([c]) => [0, c.s, 1]))
  }

  const front = new Faces()
  const hole = new Faces()
  const light = new Faces()
  for (const [c, open, sign] of [[sections[0]!, mouths.start, -1], [sections.at(-1)!, mouths.end, 1]] as const) {
    if (!open) continue
    const n: [number, number, number] = [c.heading[0] * sign, 0, -c.heading[1] * sign]
    const push = (p: [number, number, number], d: number): [number, number, number] => [p[0] + n[0] * d, p[1], p[2] + n[2] * d]
    const pts = arch(c.half)
    // The headwall: from the bore's edge out to a square frame
    const W = c.half + 2.2
    const top = pts.reduce((m, p) => Math.max(m, p[1]), 0) + 1.6
    const frame = pts.map(([x, y]): [number, number] => {
      if (y <= 2.8) return [Math.sign(x) * W, y]
      const k = Math.min(W / Math.max(Math.abs(x), 1e-6), (top - 2.8) / Math.max(y - 2.8, 1e-6))
      return [x * k, 2.8 + (y - 2.8) * k]
    })
    pts[0]![1] = frame[0]![1] = pts.at(-1)![1] = frame.at(-1)![1] = -2
    for (let j = 1; j < pts.length; j++) {
      const corners = [[pts[j - 1]!, 1], [pts[j]!, 1], [frame[j]!, 0], [frame[j - 1]!, 0]] as const
      front.quad(corners.map(([p]) => push(c.at(p[0], p[1]), 0.02)), corners.map(() => n), corners.map(([p, glow]) => [p[1], p[0], glow]))
      // Its top and sides, back into the hill
      const back = [frame[j - 1]!, frame[j]!, frame[j]!, frame[j - 1]!]
      const mid = frame[j]!
      const side: [number, number, number] = Math.abs(mid[0]) >= W - 0.01 ? [c.heading[1] * Math.sign(mid[0]), 0, c.heading[0] * Math.sign(mid[0])] : [0, 1, 0]
      front.quad(back.map((p, k) => push(c.at(p[0], p[1]), k < 2 ? 0.02 : -1.2)), back.map(() => side), back.map((p, k) => [p[1], k < 2 ? 0 : 1.2, 0]))
    }
    const rim = arch(c.half)
    for (let j = 1; j < rim.length; j++) {
      for (const [faces, d] of [[hole, 0.06], [light, 0]] as const) {
        for (const p of [[0, 0] as [number, number], rim[j - 1]!, rim[j]!]) faces.one(push(c.at(p[0], p[1]), d), n, [p[1], c.s, 0])
      }
    }
  }
  group.add(bore.mesh(materials.inner, -3))
  const outside = new Group()
  outside.name = 'outside' // nothing the inside needs
  outside.add(shell.mesh(materials.outer, -1))
  if (hole.position.length) {
    outside.add(front.mesh(materials.outer, -1), hole.mesh(materials.mark, -6), hole.mesh(materials.mask, -5))
    group.add(light.mesh(materials.daylight, -4))
  }
  group.add(outside)
  return group
}
