// Rivers, streams and lakes near the rider: a moving surface over the map's flat blue, which
// fades into it further off. The current follows OpenStreetMap's waterways, drawn downstream
import { BufferGeometry, DataTexture, DoubleSide, Float32BufferAttribute, Group, LinearFilter, LinearMipmapLinearFilter, Mesh, RedFormat, RepeatWrapping, ShaderMaterial, Vector3 } from 'three'
import { sampleElevation } from './dem'
import { contains } from './footprints'
import type { LngLat } from './geo'
import { haze } from './haze'
import { LIGHT_GLSL, lightUniforms } from './light'
import { N, vectorTile } from './tiles'
import { bank, flowAt, pieces, ribbon, type Pt } from './waterShape'

const NEAR = 1
const CELL_M = 20
const BANK_M = 2.2
/** Metres over the ground: the elevation model lies on the water, give or take */
const RISE = 0.35
const FLOW_M = 250
const WIDTHS: Record<string, number> = { river: 7, canal: 5, stream: 2.4, ditch: 1.2, drain: 1.2 }

const mercator = ([lng, lat]: LngLat): Pt => [(lng + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
const metresAt = (y: number) => 40_075_016.686 * Math.cos((latOf(y) * Math.PI) / 180)

const vertexShader = /* glsl */ `
attribute vec2 aFlow;
attribute vec2 aEdge;
uniform vec3 uCamera;
varying vec2 vAt;
varying vec2 vFlow;
varying vec2 vEdge;
varying vec3 vFrom;
void main() {
  vAt = position.xz;
  vFlow = aFlow;
  vEdge = aEdge;
  vec4 world = modelMatrix * vec4(position, 1.0);
  vFrom = world.xyz - uCamera;
  gl_Position = projectionMatrix * viewMatrix * world;
}`

const fragmentShader = /* glsl */ `
uniform float uTime;
uniform float uHaze;
uniform vec3 uFog;
uniform sampler2D uNoise;
varying vec2 vAt;
varying vec2 vFlow;
varying vec2 vEdge; // how near the bank; how steep
varying vec3 vFrom;
${LIGHT_GLSL}

// Noise drawn out along the current, about 0.5
float streaks(vec2 p, vec2 along, float cell) {
  float sum = 0.0;
  for (int i = -3; i <= 3; i++) sum += texture2D(uNoise, (p + along * float(i) * cell * 1.3) / (cell * 128.0)).r;
  return sum / 7.0;
}
// Carried along, then let go before the bends pull it apart: two of them, by turns
float carried(vec2 p, vec2 along, float cell, float speed) {
  float t = uTime * speed / (cell * 6.0);
  float a = fract(t);
  float b = fract(t + 0.5);
  float w = abs(a * 2.0 - 1.0);
  return mix(streaks(p - along * (a - 0.5) * cell * 6.0, along, cell), streaks(p - along * (b - 0.5) * cell * 6.0 + 37.0, along, cell), w);
}

void main() {
  float d = length(vFrom);
  float still = 1.0 - smoothstep(0.0, 0.5, length(vFlow));
  vec2 along = still > 0.99 ? vec2(0.8, 0.6) : normalize(vFlow);
  float speed = mix(2.6 + 5.0 * vEdge.y, 0.5, still);

  float fine = carried(vAt, along, 0.55, speed) - 0.5;
  float broad = carried(vAt, along, 2.6, speed * 0.8) - 0.5;
  float slow = texture2D(uNoise, vAt / 5200.0 + uTime * 0.00004).r - 0.5;
  fine *= 1.0 - smoothstep(60.0, 220.0, d);

  // Ripples tilt the surface across the current
  vec2 side = vec2(-along.y, along.x);
  vec3 n = normalize(vec3(side.x * (fine + broad) * 1.3, 1.0, side.y * (fine + broad) * 1.3));
  vec3 eye = normalize(-vFrom);
  float glance = pow(1.0 - max(0.0, dot(n, eye)), 4.0);

  vec3 deep = mix(vec3(0.035, 0.20, 0.32), vec3(0.06, 0.33, 0.40), clamp(0.5 + broad * 3.0 + slow * 1.2, 0.0, 1.0));
  vec3 color = lit(deep, n, vec3(0.42, 0.44, 0.75), vec3(0.10, 0.10, 0.2), vec3(0.5, 0.25, 0.2)) * 1.25;
  color = mix(color, uFog, glance * 0.6);

  // Lines of light on the current, and white water by the bank and where it's steep
  vec3 white = lit(vec3(0.9, 0.96, 1.0), vec3(0.0, 1.0, 0.0), vec3(0.42, 0.40, 0.62), vec3(0.1), vec3(0.4, 0.25, 0.2));
  float line = smoothstep(0.055, 0.13, broad) * 0.42 + smoothstep(0.06, 0.16, fine) * 0.5;
  float foam = smoothstep(0.55, 0.95, vEdge.x + (fine + broad) * 1.6) * 0.75 + vEdge.y * smoothstep(-0.05, 0.1, fine + broad);
  color = mix(color, white, clamp(line * mix(1.0, 0.45, still) + foam, 0.0, 0.92));

  // The sun's glitter
  float glint = pow(max(0.0, dot(n, normalize(eye + uSunDir))), 90.0);
  color += (uSun + vec3(0.9, 0.45, 0.3) * uDusk) * glint * 0.7;

  color = mix(color, uFog, 0.88 * (1.0 - exp(-pow(d / uHaze, 1.5))));
  gl_FragColor = vec4(color, 0.95 * (1.0 - smoothstep(350.0, 1100.0, d)));
  #include <colorspace_fragment>
}`

/** Smooth noise that repeats, one value to a cell and a few texels across it */
function noise(): DataTexture {
  const size = 512
  const cells = 128
  const value = Float32Array.from({ length: cells * cells }, (_, i) => Math.abs(Math.sin(i * 127.1 + 311.7) * 43758.5453) % 1)
  const at = (x: number, y: number) => value[(y % cells) * cells + (x % cells)]!
  const ease = (t: number) => t * t * (3 - 2 * t)
  const data = new Uint8Array(size * size)
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [u, v] = [(x * cells) / size, (y * cells) / size]
      const [i, j] = [Math.floor(u), Math.floor(v)]
      const [a, b] = [ease(u - i), ease(v - j)]
      data[y * size + x] = 255 * ((at(i, j) * (1 - a) + at(i + 1, j) * a) * (1 - b) + (at(i, j + 1) * (1 - a) + at(i + 1, j + 1) * a) * b)
    }
  }
  const t = new DataTexture(data, size, size, RedFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

interface Tile { x: number; y: number; metres: number; mesh?: Mesh<BufferGeometry>; dropped?: boolean }

export class Water {
  readonly group = new Group()
  private tiles = new Map<string, Tile>()
  private queue: Promise<void> = Promise.resolve()
  private material = new ShaderMaterial({
    vertexShader,
    fragmentShader,
    side: DoubleSide,
    transparent: true,
    depthWrite: false,
    uniforms: { ...lightUniforms, uTime: { value: 0 }, uHaze: haze, uCamera: { value: new Vector3() }, uNoise: { value: noise() } },
  })

  update(at: LngLat) {
    const [cx, cy] = mercator(at).map((v) => Math.floor(v * N)) as Pt
    for (const [key, t] of this.tiles) {
      if (Math.max(Math.abs(t.x - cx), Math.abs(t.y - cy)) <= NEAR + 1) continue
      this.tiles.delete(key)
      this.drop(t)
    }
    const wanted: Tile[] = []
    for (let dx = -NEAR; dx <= NEAR; dx++) {
      for (let dy = -NEAR; dy <= NEAR; dy++) {
        if (!this.tiles.has(`${cx + dx}/${cy + dy}`)) wanted.push({ x: cx + dx, y: cy + dy, metres: metresAt((cy + dy + 0.5) / N) / N })
      }
    }
    wanted.sort((a, b) => Math.hypot(a.x - cx, a.y - cy) - Math.hypot(b.x - cx, b.y - cy))
    for (const t of wanted) {
      const key = `${t.x}/${t.y}`
      this.tiles.set(key, t)
      this.queue = this.queue.then(async () => {
        if (t.dropped) return
        try {
          await this.build(t)
        } catch (e) {
          console.warn('Water failed to load', key, e)
          if (this.tiles.get(key) === t) this.tiles.delete(key) // asked for again on the next update
        }
      })
    }
  }

  private drop(t: Tile) {
    t.dropped = true
    if (!t.mesh) return
    this.group.remove(t.mesh)
    t.mesh.geometry.dispose()
  }

  private async build(t: Tile) {
    const { water, waterway } = (await vectorTile(t.x, t.y)).layers
    const size = t.metres

    const lines: { cls: string; line: Pt[] }[] = []
    for (let i = 0; i < (waterway?.length ?? 0); i++) {
      const f = waterway!.feature(i)
      if (f.type !== 2 || f.properties.brunnel === 'tunnel') continue
      const k = size / waterway!.extent
      for (const l of f.loadGeometry()) lines.push({ cls: String(f.properties.class), line: l.map((p): Pt => [p.x * k, p.y * k]) })
    }
    const flows = lines.map((l) => l.line)

    const points: Pt[] = []
    const edge: number[] = []
    const areas: Pt[][] = []
    for (let i = 0; i < (water?.length ?? 0); i++) {
      const f = water!.feature(i)
      if (f.type !== 3 || f.properties.brunnel === 'tunnel' || f.properties.class === 'swimming_pool') continue
      const k = size / water!.extent
      const polygons: Pt[][][] = []
      for (const ring of f.loadGeometry()) {
        const r = ring.slice(0, -1).map((p): Pt => [p.x * k, p.y * k])
        if (r.length < 3) continue
        // Outlines go round one way, holes the other
        if (r.reduce((sum, p, j) => sum + r.at(j - 1)![0] * p[1] - p[0] * r.at(j - 1)![1], 0) > 0) polygons.push([r])
        else polygons.at(-1)?.push(r)
      }
      for (const rings of polygons) {
        areas.push(rings[0]!)
        const inner = pieces(rings, size, CELL_M)
        points.push(...inner)
        for (let j = 0; j < inner.length; j++) edge.push(0)
        for (const r of rings) {
          const b = bank(r, size, BANK_M)
          b.points.forEach((p, j) => {
            points.push(p)
            edge.push(b.edge[j]!)
          })
        }
        await pause()
        if (t.dropped) return
      }
    }
    const streams = points.length
    for (const { cls, line } of lines) {
      const width = WIDTHS[cls]
      if (!width) continue
      const band = ribbon(line, width, 8)
      for (let i = 0; i < band.points.length; i += 3) {
        const three = band.points.slice(i, i + 3)
        const mid: Pt = [(three[0]![0] + three[1]![0] + three[2]![0]) / 3, (three[0]![1] + three[1]![1] + three[2]![1]) / 3]
        if (mid.some((v) => v < 0 || v > size) || areas.some((a) => contains(a, mid, 0))) continue
        points.push(...three)
        edge.push(...band.edge.slice(i, i + 3))
      }
    }
    if (!points.length) return

    const ground = await sampleElevation(points.map((p): LngLat => [((t.x + p[0] / size) / N) * 360 - 180, latOf((t.y + p[1] / size) / N)]), 0)
    if (t.dropped) return
    const position: number[] = []
    const flow: number[] = []
    const edges: number[] = []
    const known = new Map<string, Pt>()
    let since = performance.now()
    for (let i = 0; i < points.length; i += 3) {
      const heights = ground.slice(i, i + 3)
      const long = Math.max(...[0, 1, 2].map((k) => Math.hypot(points[i + k]![0] - points[i + ((k + 1) % 3)]![0], points[i + k]![1] - points[i + ((k + 1) % 3)]![1])))
      // Only a stream's own fall: an area's edges reach up the banks
      const steep = i < streams ? 0 : Math.max(0, Math.min(1, ((Math.max(...heights) - Math.min(...heights)) / long - 0.05) * 4))
      for (let k = 0; k < 3; k++) {
        const p = points[i + k]!
        const key = `${p[0].toFixed(1)}/${p[1].toFixed(1)}`
        let f = known.get(key)
        if (!f) known.set(key, (f = flowAt(p, flows, FLOW_M)))
        position.push(p[0], heights[k]! + RISE + (edge[i + k]! || i >= streams ? 0.03 : 0), p[1])
        flow.push(...f)
        edges.push(edge[i + k]!, steep)
      }
      // A few milliseconds a frame, so the ride doesn't stutter
      if (performance.now() - since > 5) {
        await pause()
        if (t.dropped) return
        since = performance.now()
      }
    }
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(position, 3))
    g.setAttribute('aFlow', new Float32BufferAttribute(flow, 2))
    g.setAttribute('aEdge', new Float32BufferAttribute(edges, 2))
    t.mesh = new Mesh(g, this.material)
    t.mesh.frustumCulled = false
    // Under everything else that's see-through
    t.mesh.renderOrder = -1
    this.group.add(t.mesh)
  }

  follow(at: LngLat, altitude: number, camera: [number, number, number], seconds: number) {
    this.material.uniforms.uCamera!.value.set(...camera)
    this.material.uniforms.uTime!.value = seconds
    const [mx, my] = mercator(at)
    const metres = metresAt(my)
    for (const t of this.tiles.values()) {
      if (!t.mesh) continue
      t.mesh.position.set((t.x / N - mx) * metres, -altitude, (t.y / N - my) * metres)
      t.mesh.scale.set(metres / N / t.metres, 1, metres / N / t.metres)
    }
  }

  dispose() {
    for (const t of this.tiles.values()) this.drop(t)
    this.tiles.clear()
    this.material.uniforms.uNoise!.value.dispose()
    this.material.dispose()
  }
}

const pause = () => new Promise((r) => setTimeout(r))
