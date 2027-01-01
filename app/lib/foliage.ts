// Leaves: cards with a cluster of them painted on, cut out by their alpha, round a dark heart. Every card is
// lit as the crown it belongs to, not as the flat thing it is, so a tree shades softly from top to bottom
import { BufferGeometry, Color, ConeGeometry, DoubleSide, Float32BufferAttribute, IcosahedronGeometry, InstancedBufferAttribute, InstancedMesh, MeshLambertMaterial, Vector3, type DataTexture, type Matrix4 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { HERBS, type Herb } from './herbs'
import { CUT, SIZE, chance, grey, leaf, paint } from './leafPaint'
import { CASTERS, lightUniforms, onLight } from './light'

/** A bunch of broad leaves, the lower ones darker */
const broad = () => paint((x, ink) => {
  const n = 120
  for (let i = 0; i < n; i++) {
    const a = chance(i, 1) * Math.PI * 2
    const r = Math.sqrt(chance(i, 2)) * SIZE * 0.38 * (0.8 + 0.2 * Math.sin(a * 5 + 1))
    const long = 26 + chance(i, 3) * 14
    leaf(x, ink, SIZE / 2 + Math.cos(a) * r, SIZE / 2 + Math.sin(a) * r, a + (chance(i, 4) - 0.5) * 1.9, long, long * 0.3, 130 + (i / n) * 75 + chance(i, 5) * 45, chance(i, 6) * 16)
  }
})

/** A twig from the left edge with needles down both its sides */
const twig = (n: number, long: number, wide: number, lean: number) => paint((x, ink) => {
  x.strokeStyle = ink('#70685c')
  x.lineWidth = 4
  x.beginPath()
  x.moveTo(0, SIZE / 2)
  x.lineTo(SIZE * 0.86, SIZE / 2)
  x.stroke()
  for (let i = 0; i < n; i++) {
    const t = i / (n - 1)
    const side = i % 2 ? 1 : -1
    const l = long * (1 - t * 0.55) * (0.75 + chance(i, 11) * 0.35)
    leaf(x, ink, t * SIZE * 0.84, SIZE / 2, side * lean * (1 - t * 0.75) * (0.8 + chance(i, 12) * 0.4), l, wide, 140 + chance(i, 13) * 100, chance(i, 14) * 12)
  }
})

/** A twig of bamboo from the left edge: its long leaves hang in hands of four or five */
const hands = () => paint((x, ink) => {
  const line = (x0: number, y0: number, x1: number, y1: number, wide: number) => {
    x.strokeStyle = ink('#8a8468')
    x.lineWidth = wide
    x.beginPath()
    x.moveTo(x0, y0)
    x.lineTo(x1, y1)
    x.stroke()
  }
  line(0, SIZE / 2, SIZE * 0.72, SIZE / 2, 3)
  for (let i = 0; i < 9; i++) {
    const t = 0.1 + (i / 8) * 0.64
    const side = i === 8 ? 0 : i % 2 ? 1 : -1
    const [px, py] = [(t + 0.07 * Math.abs(side)) * SIZE, SIZE / 2 + side * (20 + chance(i, 15) * 34)]
    line(t * SIZE, SIZE / 2, px, py, 2)
    for (let k = 0; k < 5; k++) {
      const turn = side * 0.75 + (k - 2) * 0.42 + (chance(i, k + 16) - 0.5) * 0.3
      const long = Math.min(58 + chance(i, k + 22) * 30, (SIZE - 3 - px) / Math.max(0.1, Math.cos(turn)))
      leaf(x, ink, px, py, turn, long, 8.5, 135 + chance(i, k + 28) * 100, chance(i, k + 34) * 16)
    }
  }
})

/** A head of small four-petalled flowers */
const florets = () => paint((x, ink) => {
  for (let i = 0; i < 46; i++) {
    const a = i * 2.4
    const r = Math.sqrt(1 - i / 46) * SIZE * 0.4
    const tone = 195 + chance(i, 21) * 55
    for (let p = 0; p < 4; p++) leaf(x, ink, SIZE / 2 + Math.cos(a) * r, SIZE / 2 + Math.sin(a) * r, i + (p * Math.PI) / 2, 23, 11, tone, 0)
    x.fillStyle = ink('#fffbe0')
    x.beginPath()
    x.arc(SIZE / 2 + Math.cos(a) * r, SIZE / 2 + Math.sin(a) * r, 3, 0, 7)
    x.fill()
  }
})

const UP = new Vector3(0, 1, 0)
/** Cards gathered into one geometry; each has its corner normals given, and a shade */
class Cards {
  private position: number[] = []
  private normal: number[] = []
  private uv: number[] = []
  private color: number[] = []

  /** From `at`, half-sides `u` and `v`; `normal` says how a point is lit */
  add(at: Vector3, u: Vector3, v: Vector3, normal: (p: Vector3) => Vector3, shade: number) {
    const corner = ([a, b]: readonly [number, number]) => {
      const p = at.clone().addScaledVector(u, a).addScaledVector(v, b)
      this.position.push(...p.toArray())
      this.normal.push(...normal(p).normalize().toArray())
      this.uv.push((a + 1) / 2, (b + 1) / 2)
      this.color.push(shade, shade, shade)
    }
    for (const c of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]] as const) corner(c)
  }

  geometry() {
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(this.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(this.normal, 3))
    g.setAttribute('uv', new Float32BufferAttribute(this.uv, 2))
    g.setAttribute('color', new Float32BufferAttribute(this.color, 3))
    return g
  }
}

/** The shade inside, without which the sky would show through. All of it takes the one point of the
 * picture that is surely leaf */
function heart(g: BufferGeometry, shade: number, uv: [number, number] = [0.5, 0.5]) {
  const flat = g.index ? g.toNonIndexed() : g
  const n = flat.attributes.position!.count
  flat.setAttribute('uv', new Float32BufferAttribute(Array.from({ length: n }, () => uv).flat(), 2))
  flat.setAttribute('color', new Float32BufferAttribute(new Array(n * 3).fill(shade), 3))
  return flat
}

/** A round crown or bush of radius 0.5 about the origin */
export function crown(cards: number, size: number, seed = 0): BufferGeometry {
  const c = new Cards()
  for (let i = 0; i < cards; i++) {
    const y = 1 - (2 * (i + 0.5)) / cards
    const a = i * 2.39996 + seed
    const out = new Vector3(Math.cos(a) * Math.sqrt(1 - y * y), y, Math.sin(a) * Math.sqrt(1 - y * y))
    const deep = chance(i, seed + 31)
    const at = out.clone().multiplyScalar(0.5 - size * 0.28 - deep * 0.07)
    // Tipped off the surface, or the outline would be all edges of cards
    const face = out.clone().add(new Vector3(chance(i, seed + 32) - 0.5, chance(i, seed + 33) - 0.5, chance(i, seed + 34) - 0.5).multiplyScalar(2.1)).normalize()
    const u = new Vector3().crossVectors(Math.abs(face.y) > 0.9 ? new Vector3(1, 0, 0) : UP, face).normalize().applyAxisAngle(face, chance(i, seed + 35) * 6.3)
    const v = new Vector3().crossVectors(face, u)
    const half = (size / 2) * (0.85 + chance(i, seed + 36) * 0.3)
    c.add(at, u.multiplyScalar(half), v.multiplyScalar(half), (p) => p.clone().addScaledVector(out, 0.15), (0.72 + 0.28 * ((y + 1) / 2)) * (1 - deep * 0.25))
  }
  const ball = new IcosahedronGeometry(0.5 - size * 0.38, cards < 10 ? 0 : 1)
  ball.setAttribute('normal', new Float32BufferAttribute(Array.from(ball.attributes.position!.array), 3))
  ball.normalizeNormals()
  // The heart first: what it hides needn't be drawn
  return mergeGeometries([heart(ball, 0.5), c.geometry()])
}

/** A conifer's crown, radius 1 at its foot and 1 high: tiers of drooping twigs, `most` in the lowest */
export function conifer(TIERS: number, most: number): BufferGeometry {
  const c = new Cards()
  // With fewer of them, each has more to fill
  const tall = (0.085 * 13) / TIERS
  const broad = (0.42 * 11) / most
  for (let t = 0; t < TIERS; t++) {
    const up = t / TIERS
    const n = Math.round(most * (1 - up * 0.55))
    const r = (1 - up) * 0.95 + 0.06
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + t * 1.3 + chance(i, t + 41) * 0.5
      const out = new Vector3(Math.cos(a), 0, Math.sin(a))
      const along = new Vector3(Math.cos(a) * r, -0.07 - chance(i, t + 42) * 0.05, Math.sin(a) * r).multiplyScalar(0.5)
      // Turned a little about the twig, this way and that, to be seen from the side too
      const tip = (i % 2 ? 1 : -1) * (0.35 + chance(i, t + 43) * 0.5)
      const wide = r * broad
      const across = new Vector3(-Math.sin(a) * Math.cos(tip) * wide, Math.sin(tip) * tall, Math.cos(a) * Math.cos(tip) * wide)
      c.add(new Vector3(0, 0.1 + up * 0.86, 0).add(along), along, across, (p) => new Vector3(p.x, 0.25, p.z).addScaledVector(out, 0.3), 0.72 + up * 0.28)
    }
  }
  return mergeGeometries([heart(new ConeGeometry(0.34, 0.84, 9, 1, true).translate(0, 0.48, 0), 0.5, [0.3, 0.5]), c.geometry()])
}

/** A twig of leaves growing from a cane at `at`, two cards crossed */
export function spray(twigs: { at: Vector3; turn: number; long: number; shade: number }[]): BufferGeometry {
  const c = new Cards()
  for (const { at, turn, long, shade } of twigs) {
    const out = new Vector3(Math.cos(turn), 0, Math.sin(turn))
    const along = out.clone().multiplyScalar(0.9).setY(-0.4).multiplyScalar(long / 2)
    const side = new Vector3(-out.z, 0, out.x)
    for (const tip of [0.5, -0.9]) c.add(at.clone().add(along), along, side.clone().multiplyScalar(Math.cos(tip)).addScaledVector(UP, Math.sin(tip)).multiplyScalar(long * 0.42), () => out.clone().setY(0.7), shade)
  }
  return c.geometry()
}

/** What to draw near, further off and far away: fewer cards, each of them bigger */
export type Levels = [BufferGeometry, BufferGeometry, BufferGeometry]
export const LEVELS = {
  tree: (): Levels => [crown(54, 0.42), crown(22, 0.58), crown(9, 0.74)],
  bush: (): Levels => [crown(26, 0.5), crown(11, 0.66), crown(5, 0.84)],
  conifer: (): Levels => [conifer(13, 11), conifer(8, 8), conifer(5, 6)],
}
export const levelAt = (metres: number, near: number): 0 | 1 | 2 => (metres < near ? 0 : metres < near * 3 ? 1 : 2)
const STEP = 6

export interface Stand { m: Matrix4; c?: Color }
/** Many of one plant, each drawn in the detail its distance asks for */
export class Grove {
  readonly meshes: InstancedMesh[]
  private casters: InstancedMesh[]
  private at = new Float32Array(0)
  private colors = new Float32Array(0)
  private count = 0
  private levels = new Uint8Array(0)
  private seen?: [number, number]

  /** `near`: metres within which every leaf is drawn */
  constructor(levels: Levels, material: MeshLambertMaterial, private near: number, private room: number, casts = true) {
    this.meshes = levels.map((g, l) => {
      const mesh = new InstancedMesh(g, material, room)
      mesh.instanceColor = new InstancedBufferAttribute(new Float32Array(room * 3), 3)
      mesh.count = 0
      mesh.visible = false
      mesh.receiveShadow = true
      mesh.frustumCulled = false // the camera's matrix is MapLibre's, not one Three can cull by
      return mesh
    })
    // The shadows come of the next simpler shape; nobody would see those of the far ones
    this.casters = (casts ? [levels[1], levels[2]] : []).map((g, l) => {
      const mesh = new InstancedMesh(g, material, 0)
      mesh.instanceMatrix = this.meshes[l]!.instanceMatrix
      mesh.layers.set(CASTERS)
      mesh.castShadow = true
      mesh.frustumCulled = false
      return mesh
    })
  }

  get parts() {
    return [...this.meshes, ...this.casters]
  }

  plant(stands: Stand[]) {
    this.count = Math.min(this.room, stands.length)
    this.at = new Float32Array(this.count * 16)
    this.colors = new Float32Array(this.count * 3).fill(1)
    for (let i = 0; i < this.count; i++) {
      stands[i]!.m.toArray(this.at, i * 16)
      stands[i]!.c?.toArray(this.colors, i * 3)
    }
    this.levels = new Uint8Array(this.count).fill(9)
    const seen = this.seen
    this.seen = undefined
    if (seen) this.view(...seen)
  }

  /** Seen from here, in the same metres as the plants: shares them out anew once one has come nearer or gone */
  view(x: number, z: number) {
    if (this.seen && Math.hypot(x - this.seen[0], z - this.seen[1]) < STEP) return
    this.seen = [x, z]
    let changed = false
    for (let i = 0; i < this.count; i++) {
      const l = levelAt(Math.hypot(this.at[i * 16 + 12]! - x, this.at[i * 16 + 14]! - z), this.near)
      if (this.levels[i] !== l) changed = true
      this.levels[i] = l
    }
    if (!changed && this.count) return
    const n = [0, 0, 0]
    for (let i = 0; i < this.count; i++) {
      const l = this.levels[i]!
      const to = n[l]!++
      const mesh = this.meshes[l]!
      // By hand: there are thousands of them, and a view of each would be thrown away at once
      const [matrix, color] = [mesh.instanceMatrix.array, mesh.instanceColor!.array]
      for (let k = 0; k < 16; k++) matrix[to * 16 + k] = this.at[i * 16 + k]!
      for (let k = 0; k < 3; k++) color[to * 3 + k] = this.colors[i * 3 + k]!
    }
    this.meshes.forEach((mesh, l) => {
      mesh.count = n[l]!
      mesh.visible = mesh.count > 0
      const caster = this.casters[l]
      if (caster) Object.assign(caster, { count: mesh.count, visible: mesh.visible })
      for (const a of [mesh.instanceMatrix, mesh.instanceColor!]) {
        // Only what's in use goes to the graphics card
        a.clearUpdateRanges()
        a.addUpdateRange(0, mesh.count * a.itemSize)
        a.needsUpdate = true
      }
    })
  }
}

export class Foliage {
  private kinds: MeshLambertMaterial[] = []
  readonly broad = this.make(broad(), 1.75)
  readonly needles = this.make(twig(64, 104, 6, 1.15), 2.3)
  readonly bamboo = this.make(hands(), 1.35)
  readonly florets = this.make(florets(), 1.5)
  private herbs = new Map<Herb, MeshLambertMaterial>()
  private glow = 0
  private unlight = onLight((l) => {
    // Lit up at dusk; by day the sun does it
    this.glow = 0.5 * (l.dusk + l.night * 0.5)
    for (const m of this.kinds) m.emissiveIntensity = this.glow
  })

  /** Painted when it's first wanted: not every ride has them all */
  herb(kind: Herb): MeshLambertMaterial {
    let m = this.herbs.get(kind)
    if (!m) this.herbs.set(kind, (m = this.make(HERBS[kind].picture(), 1)))
    m.emissiveIntensity = this.glow
    return m
  }

  /** `lift` makes up for what the picture and the shade take away */
  private make(map: DataTexture, lift: number): MeshLambertMaterial {
    const m = new MeshLambertMaterial({ map, color: new Color(lift, lift, lift), vertexColors: true, side: DoubleSide, alphaTest: CUT, emissive: '#10302c' })
    // The back of a card is lit as its front: both are the same side of the tree
    m.onBeforeCompile = (s) => {
      // Shaded by what stands between it and the sun, but not by its own leaves: the crown's roundness does that
      s.uniforms.uSunDir = lightUniforms.uSunDir
      s.vertexShader = `uniform vec3 uSunDir;\n${s.vertexShader.replace('#include <shadowmap_vertex>', `#if defined(USE_SHADOWMAP) && defined(USE_INSTANCING)
        worldPosition.xyz += uSunDir * length(instanceMatrix[0].xyz);
      #endif
      #include <shadowmap_vertex>`)}`
      s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
    }
    this.kinds.push(m)
    return m
  }

  dispose() {
    this.unlight()
    for (const m of this.kinds) {
      m.map!.dispose()
      m.dispose()
    }
  }
}
