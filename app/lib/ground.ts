// The ground, as far as one sees: squares of it, small near the rider and ever bigger further off. A worker makes
// them (`ground.worker.ts`); until the four parts of a square are there, the square itself is shown
import { BufferAttribute, BufferGeometry, DoubleSide, Group, LinearMipmapLinearFilter, Mesh, ShaderMaterial, Sphere, SRGBColorSpace, Texture, Vector3 } from 'three'
import type { Course } from './course'
import type { LngLat } from './geo'
import { heightIn, triangles, type Shape } from './groundMesh'
import type { Name, Square } from './groundPaint'
import type { Made } from './ground.worker'
import { haze } from './haze'
import { LIGHT_GLSL, lightUniforms } from './light'

const COARSE = 10 // 30 km or so across
const FINE = 16 // 500 m
/** A square is split when the rider is nearer to it than this, in its own widths */
const SPLIT = 1.1
const AT_ONCE = 6
const RETRY_MS = 5000
const LONG_MS = 6000

const mercator = ([lng, lat]: LngLat): [number, number] => [(lng + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]
/** Metres the whole world would be across, at the scale of this y */
const worldAt = (y: number) => 40_075_016.686 / Math.cosh(Math.PI * (1 - 2 * y))

const vertexShader = /* glsl */ `
varying vec2 vUv;
varying vec3 vNormal2;
varying vec3 vFromRider;
void main() {
  vUv = position.xz;
  vNormal2 = normal;
  vec4 p = modelMatrix * vec4(position, 1.0);
  vFromRider = p.xyz;
  gl_Position = projectionMatrix * viewMatrix * p;
}`

const fragmentShader = /* glsl */ `${LIGHT_GLSL}
uniform sampler2D uPicture;
uniform float uMetres;
uniform vec3 uFog;
uniform float uHaze;
varying vec2 vUv;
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
void main() {
  float d = length(vFromRider);
  vec3 n = normalize(vNormal2);
  // Tufts and bare spots, which the picture is too coarse for
  vec2 at = vUv * uMetres;
  float close = 1.0 - smoothstep(20.0, 130.0, d);
  float mid = 1.0 - smoothstep(250.0, 1200.0, d);
  float rough = (noise(at * 3.1) + noise(at * 9.7) - 1.0) * 0.16 * close + (noise(at * 0.35) - 0.5) * 0.2 * mid + (noise(at * 0.06) - 0.5) * 0.14 * mid;
  vec3 base = texture2D(uPicture, vUv).rgb * 0.74 * (1.0 + rough);
  // Steep ground is barer
  base = mix(base, vec3(0.24, 0.22, 0.17), smoothstep(0.35, 0.7, 1.0 - n.y) * 0.6);
  shade = sunlit(vFromRider, n);
  vec3 color = lit(base, n, vec3(0.09, 0.10, 0.21), vec3(0.03, 0.03, 0.07), vec3(0.34, 0.16, 0.14));
  color = mix(color, uFog, 0.96 * (1.0 - exp(-pow(d / uHaze, 1.5))));
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`

interface Piece extends Square {
  key: string
  metres: number
  mesh?: Mesh<BufferGeometry, ShaderMaterial>
  shape?: Shape
  names: Name[]
  asked?: boolean
  failedAt?: number
  /** When it was last wanted */
  used: number
}

export class Ground {
  readonly group = new Group()
  /** Once there's ground under the rider */
  readonly ready: Promise<void>
  private found!: () => void
  private worker = new Worker(new URL('./ground.worker.ts', import.meta.url), { type: 'module' })
  private pieces = new Map<string, Piece>()
  private index = new Map<number, BufferAttribute>()
  private asking = 0
  private turn = 0
  private since = performance.now()
  private at: [number, number] = [0, 0]

  constructor(course: Course) {
    this.ready = new Promise((done) => (this.found = done))
    this.worker.postMessage({ course: course.points.map(mercator) })
    this.worker.onmessage = ({ data }: MessageEvent<{ id: string; made?: Made; error?: string }>) => {
      this.asking--
      const p = this.pieces.get(data.id)
      if (!p) return data.made?.image.close()
      p.asked = false
      if (data.made) this.put(p, data.made)
      else {
        console.warn('Ground failed to load', p.key, data.error)
        p.failedAt = performance.now()
      }
    }
  }

  private put(p: Piece, { shape, image, names }: Made) {
    const g = new BufferGeometry()
    g.setAttribute('position', new BufferAttribute(shape.position, 3))
    g.setAttribute('normal', new BufferAttribute(shape.normal, 4, true))
    let index = this.index.get(shape.n)
    if (!index) this.index.set(shape.n, (index = new BufferAttribute(triangles(shape.n), 1)))
    g.setIndex(index)
    const picture = new Texture(image)
    picture.colorSpace = SRGBColorSpace
    picture.flipY = false
    picture.minFilter = LinearMipmapLinearFilter
    picture.anisotropy = 8
    picture.needsUpdate = true
    picture.onUpdate = () => image.close()
    p.mesh = new Mesh(g, new ShaderMaterial({ vertexShader, fragmentShader, side: DoubleSide, uniforms: { ...lightUniforms, uHaze: haze, uPicture: { value: picture }, uMetres: { value: p.metres } } }))
    // Before the tunnels' mouths, which are cut through it (`tunnel.ts`)
    p.mesh.renderOrder = -10
    p.shape = shape
    p.names = names
    let [low, high] = [Infinity, -Infinity]
    for (let i = 1; i < shape.position.length; i += 3) {
      low = Math.min(low, shape.position[i]!)
      high = Math.max(high, shape.position[i]!)
    }
    // Its own units aren't the same each way: the biggest scale counts for all
    g.boundingSphere = new Sphere(new Vector3(0.5, (low + high) / 2, 0.5), Math.hypot(0.71, (high - low) / 2 / p.metres))
    this.group.add(p.mesh)
  }

  private piece(z: number, x: number, y: number): Piece {
    const key = `${z}/${x}/${y}`
    let p = this.pieces.get(key)
    if (!p) this.pieces.set(key, (p = { z, x, y, key, metres: worldAt((y + 0.5) / 2 ** z) / 2 ** z, names: [], used: 0 }))
    return p
  }

  /** How far the rider is from a square, in its widths */
  private away({ z, x, y }: Square) {
    const [mx, my] = [this.at[0] * 2 ** z, this.at[1] * 2 ** z]
    return Math.hypot(Math.max(0, x - mx, mx - x - 1), Math.max(0, y - my, my - y - 1))
  }

  /** Asks for what's missing, nearest first, and shows the best there is */
  follow(at: LngLat, altitude: number) {
    this.at = mercator(at)
    this.turn++
    const wanted: Piece[] = []
    const visit = (p: Piece): boolean => {
      p.used = this.turn
      if (!p.mesh) wanted.push(p)
      const parts = p.z < FINE && this.away(p) < SPLIT ? [0, 1, 2, 3].map((i) => this.piece(p.z + 1, p.x * 2 + (i & 1), p.y * 2 + (i >> 1))) : []
      const there = parts.map(visit)
      const split = parts.length > 0 && there.every(Boolean)
      // What's below it is hidden until all four are there; if this one is late itself, they're better than nothing
      if (!split && p.mesh) for (const q of parts) this.hide(q)
      if (p.mesh) p.mesh.visible = !split
      return !!p.mesh || split
    }
    const n = 2 ** COARSE
    const [cx, cy] = this.at.map((v) => Math.floor(v * n)) as [number, number]
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (cy + dy >= 0 && cy + dy < n) visit(this.piece(COARSE, (cx + dx + n) % n, cy + dy))

    const world = worldAt(this.at[1])
    for (const [key, p] of this.pieces) {
      // Kept for a while, or riding along an edge would have them made again and again
      if (p.used < this.turn - 600) {
        this.drop(p)
        this.pieces.delete(key)
        continue
      }
      if (!p.mesh) continue
      if (p.used !== this.turn) p.mesh.visible = false
      if (!p.mesh.visible) continue
      const size = world / 2 ** p.z
      p.mesh.position.set((p.x - this.at[0] * 2 ** p.z) * size, -altitude, (p.y - this.at[1] * 2 ** p.z) * size)
      p.mesh.scale.set(size, 1, size)
    }

    const now = performance.now()
    // Big ones first, then from the rider outwards
    const order = (p: Piece) => this.away(p) * 4 - (p.z === COARSE ? 10 : 0) - p.z * 0.1
    for (const p of wanted.sort((a, b) => order(a) - order(b))) {
      if (this.asking >= AT_ONCE) break
      if (p.asked || (p.failedAt && now - p.failedAt < RETRY_MS)) continue
      p.asked = true
      this.asking++
      this.worker.postMessage({ id: p.key, square: { z: p.z, x: p.x, y: p.y }, metres: p.metres })
    }
    // Coarser ground will do to set off on, if the rest is long in coming
    if (this.fine(this.at) || (now - this.since > LONG_MS && this.heightAt(at) !== undefined)) this.found()
  }

  private hide(p: Piece) {
    if (p.mesh) p.mesh.visible = false
    if (p.z === FINE) return
    for (let i = 0; i < 4; i++) {
      const q = this.pieces.get(`${p.z + 1}/${p.x * 2 + (i & 1)}/${p.y * 2 + (i >> 1)}`)
      if (q) this.hide(q)
    }
  }

  private fine([mx, my]: [number, number], z = FINE) {
    return this.pieces.get(`${z}/${Math.floor(mx * 2 ** z)}/${Math.floor(my * 2 ** z)}`)?.shape
  }

  /** Metres above the sea, from the finest there is */
  heightAt(p: LngLat): number | undefined {
    const m = mercator(p)
    for (let z = FINE; z >= COARSE; z--) {
      const s = this.fine(m, z)
      if (s) return heightIn(s, (m[0] * 2 ** z) % 1, (m[1] * 2 ** z) % 1)
    }
  }

  /** The names of the land round about */
  names(): Name[] {
    return [...this.pieces.values()].flatMap((p) => p.names)
  }

  private drop(p: Piece) {
    if (!p.mesh) return
    this.group.remove(p.mesh)
    // The triangles are shared: left in, they'd be thrown away for all
    p.mesh.geometry.setIndex(null)
    p.mesh.geometry.dispose()
    p.mesh.material.uniforms.uPicture!.value.dispose()
    p.mesh.material.dispose()
    p.mesh = undefined
  }

  dispose() {
    this.worker.terminate()
    for (const p of this.pieces.values()) this.drop(p)
    this.pieces.clear()
  }
}
