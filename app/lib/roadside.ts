// What goes by close at hand. In town: pavements, planting, poles and wires, vending machines.
// Out of it: grass, flowers, marker posts and stone walls. All made up, to suit the ground,
// the streets and the buildings that are there
import { AdditiveBlending, BoxGeometry, BufferGeometry, CanvasTexture, Color, CylinderGeometry, DoubleSide, Float32BufferAttribute, Group, IcosahedronGeometry, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3, type InstancedMesh, type Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { Grove, LEVELS, crown, spray, type Foliage, type Levels } from './foliage'
import { onLight } from './light'
import { nearestOn, type Line, type XY } from './crossroads'
import { sampleElevation } from './dem'
import type { LngLat } from './geo'
import { kerbs, pavementRoom } from './pavement'
import { PART, Ribbon, type Look, type Vec3 } from './ribbon'
import { instanced } from './sideStreets'
import type { Carriageway } from './carriageway'
import { N, breathe, tilesRound, vectorTile } from './tiles'
import type { Region } from './region'
import { patchAt, pick, type Plant } from './verge'

const SIDES = [-1, 1] as const
type Side = (typeof SIDES)[number]
const SIGHT = 18
const POLE_ROWS = 15 // 30 m
const TOWN = 0.3

export interface VergeRow {
  /** Counted from the start of the course, so what stands there doesn't depend on the stretch */
  row: number
  at: XY
  heading: XY
  half: number
  /** As in KINDS */
  kind: number
  height: number
  /** In a tunnel or on a bridge: nothing to stand on */
  off: boolean
  /** A junction opens here, on the left or the right */
  open: [boolean, boolean]
  /** Metres to the nearest junction's edge */
  gap: number
}

/** A steady pseudo-random number in 0..1 */
export const chance = (a: number, b = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7 + 7.3) * 43758.5453
  return x - Math.floor(x)
}

/** Metres from p along the unit vector d to the first of these edges */
export function clearance(edges: [XY, XY][], p: XY, d: XY, reach: number): number {
  let least = Infinity
  for (const [a, b] of edges) {
    if (Math.min(a[0], b[0]) > p[0] + reach || Math.max(a[0], b[0]) < p[0] - reach || Math.min(a[1], b[1]) > p[1] + reach || Math.max(a[1], b[1]) < p[1] - reach) continue
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
    const det = d[1] * ex - d[0] * ey
    if (Math.abs(det) < 1e-9) continue
    const [qx, qy] = [a[0] - p[0], a[1] - p[1]]
    const t = (qy * ex - qx * ey) / det
    const u = (d[0] * qy - d[1] * qx) / det
    if (t >= 0 && t < least && u >= 0 && u <= 1) least = t
  }
  return least <= reach ? least : Infinity
}

/** The walls of the buildings near the road, in local metres */
async function walls(rows: VergeRow[], toLocal: (p: LngLat) => XY, toLngLat: (p: XY) => LngLat): Promise<[XY, XY][]> {
  const xs = rows.map((r) => r.at[0])
  const ys = rows.map((r) => r.at[1])
  const box = [Math.min(...xs) - 30, Math.min(...ys) - 30, Math.max(...xs) + 30, Math.max(...ys) + 30] as const
  const out: [XY, XY][] = []
  for (const [x, y] of tilesRound(rows.flatMap((r) => [[-30, -30], [-30, 30], [30, -30], [30, 30]].map(([e, n]) => toLngLat([r.at[0] + e!, r.at[1] + n!]))))) {
    const layer = (await vectorTile(x, y)).layers.building
    if (!layer) continue
    await breathe()
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      if (f.properties.hide_3d) continue
      for (const ring of f.loadGeometry()) {
        const pts = ring.map((p) => toLocal([((x + p.x / layer.extent) / N) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + p.y / layer.extent)) / N))) * 180) / Math.PI]))
        for (let j = 1; j < pts.length; j++) {
          const [a, b] = [pts[j - 1]!, pts[j]!]
          if (Math.max(a[0], b[0]) > box[0] && Math.max(a[1], b[1]) > box[1] && Math.min(a[0], b[0]) < box[2] && Math.min(a[1], b[1]) < box[3]) out.push([a, b])
        }
      }
    }
  }
  return out
}

/** Blades from one root, darker at the foot; one unit high */
function tuft(blades: number, spread: number, thick: number, foot: string, tip: string, plume?: string) {
  const position: number[] = []
  const color: number[] = []
  const put = (p: number[], c: string) => {
    position.push(...p)
    color.push(...new Color(c).toArray())
  }
  for (let i = 0; i < blades; i++) {
    const a = chance(i, blades) * Math.PI * 2
    const [cx, cz] = [Math.cos(a), Math.sin(a)]
    const lean = spread * (0.35 + chance(i, 3))
    const h = 0.65 + chance(i, 5) * 0.35
    const root = [cx * spread * 0.25, 0, cz * spread * 0.25] as const
    const top = [root[0] + cx * lean, h, root[2] + cz * lean]
    put([root[0] - cz * thick, 0, root[2] + cx * thick], foot)
    put([root[0] + cz * thick, 0, root[2] - cx * thick], foot)
    put(top, tip)
    if (!plume) continue
    for (const [px, pz] of [[-cz, cx], [cx, cz]] as const) {
      const low = [root[0] + cx * lean * 0.68, h * 0.7, root[2] + cz * lean * 0.68]
      const mid = [root[0] + cx * lean * 0.9, h * 0.9, root[2] + cz * lean * 0.9]
      const end = [top[0]! + cx * 0.08, h * 1.1, top[2]! + cz * 0.08]
      const w = 0.035
      put(low, plume); put([mid[0]! - px * w, mid[1]!, mid[2]! - pz * w], plume); put([mid[0]! + px * w, mid[1]!, mid[2]! + pz * w], plume)
      put([mid[0]! - px * w, mid[1]!, mid[2]! - pz * w], plume); put(end, plume); put([mid[0]! + px * w, mid[1]!, mid[2]! + pz * w], plume)
    }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('color', new Float32BufferAttribute(color, 3))
  // Lit as the ground is, whichever way a blade faces
  g.setAttribute('normal', new Float32BufferAttribute(position.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3))
  return g
}

function vendingFront() {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 232
  const x = c.getContext('2d')!
  x.fillStyle = '#eef3ff'
  x.fillRect(0, 0, 128, 232)
  x.fillStyle = '#ffffff'
  x.fillRect(8, 10, 112, 118)
  const drinks = ['#e23b4e', '#2f7de0', '#f3b62b', '#3aa55d', '#7a4a2b', '#f07fb0', '#20263f', '#67c7e8']
  for (let r = 0; r < 3; r++) {
    for (let i = 0; i < 7; i++) {
      x.fillStyle = drinks[Math.floor(chance(r, i) * drinks.length)]!
      x.fillRect(12 + i * 15, 15 + r * 38, 10, 24)
      x.fillStyle = '#ffffffb0'
      x.fillRect(14 + i * 15, 22 + r * 38, 6, 7)
      x.fillStyle = r === 2 ? '#e23b4e' : '#2f7de0'
      x.fillRect(12 + i * 15, 42 + r * 38, 10, 4)
    }
  }
  x.fillStyle = '#39405f'
  x.fillRect(84, 138, 32, 34)
  x.fillStyle = '#35f0d8'
  x.fillRect(89, 143, 22, 8)
  x.fillStyle = '#20243c'
  x.fillRect(14, 188, 86, 28)
  const t = new CanvasTexture(c)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

function pool() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const x = c.getContext('2d')!
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32)
  g.addColorStop(0, '#9fb4ff')
  g.addColorStop(1, '#000000')
  x.fillStyle = g
  x.fillRect(0, 0, 64, 64)
  return new CanvasTexture(c)
}

const white = (g: BufferGeometry, color: string) => {
  const c = new Color(color).toArray()
  g.setAttribute('color', new Float32BufferAttribute(Array.from({ length: g.attributes.position!.count }, () => c).flat(), 3))
  return g.index ? g.toNonIndexed() : g
}

const merged = (parts: BufferGeometry[]) =>
  mergeGeometries(parts.map((g) => {
    g.deleteAttribute('uv')
    return g
  }))

/** Three canes, and apart from them their leaves */
const CANES = [0, 1, 2].map((i) => {
  const [x, z] = [Math.cos(i * 2.2) * 0.45, Math.sin(i * 2.2) * 0.45]
  const h = 6.2 + chance(i, 91) * 2
  return { i, x, z, h }
})
const canes = () => merged(CANES.map(({ i, x, z, h }) => white(new CylinderGeometry(0.035, 0.055, h, 6).translate(x, h / 2, z), i % 2 ? '#7fa65a' : '#5f8f55')))
const bambooLeaves = (n: number) =>
  spray(CANES.flatMap(({ i, x, z, h }) => Array.from({ length: n }, (_, j) => {
    // Drooping, longest two thirds up
    const t = 0.36 + (j / (n - 1)) * 0.64
    return { at: new Vector3(x, h * t, z), turn: j * 2.4 + i * 1.1, long: (0.7 + Math.sin(Math.min(1, (t - 0.3) * 1.35) * Math.PI)) * (22 / n) ** 0.35, shade: 0.7 + (j % 3) * 0.15 }
  })))

/** Hydrangea heads over a bush, of so many cards each */
const blossom = (cards: number) =>
  mergeGeometries(Array.from({ length: 11 }, (_, i) => {
    const y = 0.12 + chance(i, 14) * 0.36
    const r = Math.sqrt(Math.max(0, 0.29 - y * y)) + 0.02
    return crown(cards, 0.75, i).scale(0.3, 0.3, 0.3).translate(Math.cos(i * 2.4) * r, y, Math.sin(i * 2.4) * r)
  }))

const BAMBOO = new Color('#6fb56a')

const sunflower = () => {
  const petals = Array.from({ length: 10 }, (_, i) => white(new PlaneGeometry(0.1, 0.17).translate(0, 0.17, 0).rotateZ((i * Math.PI) / 5), '#ffc21f'))
  const head = merged([...petals, white(new CylinderGeometry(0.11, 0.11, 0.04, 10).rotateX(Math.PI / 2), '#5a3218')]).rotateX(-0.25).translate(0, 1.02, 0.05)
  const leaves = [0.35, 0.6].map((y, i) => white(new PlaneGeometry(0.34, 0.14).rotateX(-1.1).translate(i ? 0.18 : -0.18, y, 0), '#3f8f58'))
  return merged([head, white(new CylinderGeometry(0.018, 0.025, 1, 5).translate(0, 0.5, 0), '#3b7f4c'), ...leaves])
}

export class Roadside {
  private front = vendingFront()
  private light = pool()
  private geometry = {
    grass: tuft(11, 0.55, 0.04, '#1b4a45', '#7fd0a0'),
    pampas: tuft(6, 0.3, 0.012, '#24443c', '#8f8f6a', '#ffd9c0'),
    flower: mergeGeometries([
      tuft(5, 0.4, 0.02, '#0d2a2b', '#3f8468'),
      ...[0, 1, 2, 3].map((i) => white(new IcosahedronGeometry(0.11, 0).translate(Math.cos(i * 1.9) * 0.3, 0.75 + chance(i) * 0.25, Math.sin(i * 1.9) * 0.3), '#ffffff')).map((g) => {
        g.deleteAttribute('uv')
        return g
      }),
    ]),
    sasa: tuft(9, 0.6, 0.085, '#1c5140', '#a5cf86'),
    fern: tuft(12, 1.05, 0.075, '#1d4a34', '#74b86a'),
    cosmos: merged([
      tuft(5, 0.3, 0.014, '#1c4a38', '#5fa070'),
      ...[0, 1, 2, 3, 4].map((i) => white(new CylinderGeometry(0.1, 0.03, 0.045, 7).rotateX(0.5).translate(Math.cos(i * 2.4) * 0.26, 0.8 + chance(i, 12) * 0.3, Math.sin(i * 2.4) * 0.26), '#ffffff')),
    ]),
    sunflower: sunflower(),
    bamboo: canes(),
    rock: new IcosahedronGeometry(0.5, 0).scale(1, 0.62, 0.8),
    trunk: new CylinderGeometry(0.07, 0.11, 3.6, 7).translate(0, 1.8, 0),
    pole: mergeGeometries([
      new CylinderGeometry(0.11, 0.17, 9.6, 10).translate(0, 4.8, 0),
      new BoxGeometry(1.7, 0.09, 0.09).translate(0, 8.7, 0),
      new BoxGeometry(1.3, 0.08, 0.08).translate(0, 7.9, 0),
      ...[-0.75, 0, 0.75].map((x) => new CylinderGeometry(0.045, 0.06, 0.2, 8).translate(x, 8.84, 0)),
    ]),
    drum: new CylinderGeometry(0.27, 0.27, 0.85, 14).translate(0.42, 7.2, 0),
    post: new CylinderGeometry(0.045, 0.045, 0.85, 8).translate(0, 0.42, 0),
    glint: new CylinderGeometry(0.05, 0.05, 0.13, 8).translate(0, 0.72, 0),
    box: new BoxGeometry(1, 1.83, 0.7).translate(0, 0.915, -0.35),
    // Flush with the pavement and down into the ground, which may lie well below it
    base: new BoxGeometry(1, 1.7, 1).translate(0, -0.85 + 0.07, -0.4),
    face: new PlaneGeometry(0.94, 1.72).translate(0, 0.93, 0.012),
    glow: new PlaneGeometry(4.4, 4.4).rotateX(-Math.PI / 2).translate(0, 0.03, 1.1),
  }
  private leaves = {
    bamboo: [22, 11, 6].map(bambooLeaves) as Levels,
    blossom: [8, 4, 3].map(blossom) as Levels,
    bush: LEVELS.bush(),
    crown: LEVELS.tree(),
  }
  private material = {
    blades: new MeshLambertMaterial({ vertexColors: true, side: DoubleSide, emissive: '#16343a', emissiveIntensity: 0.55 }),
    rock: new MeshStandardMaterial({ roughness: 0.95, flatShading: true, emissive: '#10302c', emissiveIntensity: 0.5 }),
    wood: new MeshStandardMaterial({ color: '#4a3a55', roughness: 0.9 }),
    concrete: new MeshStandardMaterial({ color: '#8d879f', roughness: 0.9 }),
    white: new MeshStandardMaterial({ color: '#e8e6f5', roughness: 0.6, emissive: '#8a86a8', emissiveIntensity: 0.3 }),
    glint: new MeshStandardMaterial({ color: '#ffb27a', emissive: '#ff8a4c', emissiveIntensity: 1.8 }),
    body: new MeshStandardMaterial({ roughness: 0.4, emissive: '#30305a', emissiveIntensity: 0.4 }),
    face: new MeshBasicMaterial({ map: this.front }),
    glow: new MeshBasicMaterial({ map: this.light, transparent: true, opacity: 0.13, blending: AdditiveBlending, fog: false, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    wire: new LineBasicMaterial({ color: '#0c0d1c' }),
  }

  constructor(private foliage: Foliage) {}

  private unlight = onLight((l) => {
    this.material.glow.opacity = 0.13 * (1 - l.day)
    // Lit up at dusk; by day the sun does it
    this.material.blades.emissiveIntensity = 0.55 * (l.dusk + l.night * 0.6)
    this.material.rock.emissiveIntensity = 0.5 * (l.dusk + l.night * 0.5)
    this.material.glint.emissiveIntensity = 1.8 - 1.4 * l.day
  })

  /** `corner`: the rows where another street comes in. `from`..`to` is this stretch's own part of `rows`; `elsewhere` is the rest of the course near by; `surface` tells what's road; `look` colours its ribbon */
  async build(rows: VergeRow[], from: number, to: number, lines: Line[], elsewhere: Line[], surface: Carriageway, corner: boolean[], region: Region, look: (i: number) => Look, road: Material, toLocal: (p: LngLat) => XY, toLngLat: (p: XY) => LngLat, stopped: () => boolean): Promise<{ group: Group; groves: Grove[]; walk: number[][]; town: boolean[] } | undefined> {
    const edges = await walls(rows, toLocal, toLngLat)
    if (stopped()) return
    const outward = (i: number, side: Side): XY => [rows[i]!.heading[1] * side, -rows[i]!.heading[0] * side]
    /** `x` metres out from the road's edge */
    const spot = (i: number, side: Side, x: number): XY => {
      const [e, n] = outward(i, side)
      const { at, half } = rows[i]!
      return [at[0] + e * (half + x), at[1] + n * (half + x)]
    }
    const place = (i: number, side: Side, x: number, y: number): Vec3 => {
      const [e, n] = spot(i, side, x)
      return [e, rows[i]!.height + y, -n]
    }
    const beside = [...lines, ...elsewhere].map((l) => ({ l, half: l.profile.width / 2 }))
    const onStreet = (p: XY, m: number, but?: XY) =>
      beside.some(({ l, half }) => {
        const r = half + m
        if (p[0] < l.bounds[0] - r || p[1] < l.bounds[1] - r || p[0] > l.bounds[2] + r || p[1] > l.bounds[3] + r) return false
        return nearestOn(l, p).d < r && !(but && nearestOn(l, but).d < 3)
      })

    // Both sides at every row: how far to the first wall, whether another street is in the way,
    // and how the ground lies
    const ground = await sampleElevation(rows.flatMap((_, i) => SIDES.map((side) => toLngLat(spot(i, side, 2.2)))), 0)
    if (stopped()) return
    await breathe()
    const clear = SIDES.map((side) => rows.map((_, i) => clearance(edges, spot(i, side, 0), outward(i, side), SIGHT)))
    const taken = SIDES.map((side) => rows.map((r, i) => onStreet(spot(i, side, 1), 0.8, r.at)))
    const rise = SIDES.map((_, k) => rows.map((r, i) => ground[i * 2 + k]! - r.height))
    const town = rows.map((_, i) => {
      let hits = 0
      let n = 0
      for (let j = Math.max(0, i - 20); j <= Math.min(rows.length - 1, i + 20); j++) {
        for (const k of [0, 1] as const) {
          n++
          if (clear[k]![j]! < SIGHT) hits++
        }
      }
      return hits / n > TOWN
    })
    const free = (i: number, k: 0 | 1) => !rows[i]!.off && !rows[i]!.open[k] && !taken[k]![i]
    /** Width of the pavement, 0 for none */
    const walk = ([0, 1] as const).map((k) => {
      const raw = rows.map((r, i) => (town[i] && r.kind > 0 && free(i, k) && Math.abs(rise[k]![i]!) < 1.1 ? pavementRoom(rows, i, SIDES[k], Math.min(r.kind > 1 ? 2.6 : 1.3, clear[k]![i]! - 0.1), lines, elsewhere) : 0))
      return raw.map((w, i) => {
        if (w <= 0) return 0
        let sum = 0
        let n = 0
        for (let j = Math.max(0, i - 3); j <= Math.min(raw.length - 1, i + 3); j++) {
          if (raw[j]! <= 0) continue
          sum += raw[j]!
          n++
        }
        const even = Math.min(w, sum / n)
        return even > 0.5 ? even : 0
      })
    })
    const kerbed = walk.map((w) => kerbs(w, (i) => (rows[i]!.kind > 1 ? 0.15 : 0)))

    const ribbon = new Ribbon()
    const stands: Record<Exclude<Plant, 'hydrangea' | 'tree'> | 'blossom' | 'bush' | 'crown' | 'trunk' | 'pole' | 'drum' | 'post' | 'machine' | 'base', { m: Matrix4; c?: Color }[]> = { grass: [], pampas: [], flower: [], cosmos: [], sasa: [], fern: [], sunflower: [], bamboo: [], rock: [], blossom: [], bush: [], crown: [], trunk: [], pole: [], drum: [], post: [], machine: [], base: [] }
    const upright = (p: Vec3, turn: number, sx: number, sy = sx, sz = sx) => new Matrix4().makeRotationY(turn).scale(new Vector3(sx, sy, sz)).setPosition(...p)
    /** Facing the road, with its back to whatever is behind */
    const facing = (i: number, side: Side, p: Vec3) => {
      const [e, n] = outward(i, side)
      const z = new Vector3(-e, 0, n)
      const y = new Vector3(0, 1, 0)
      return new Matrix4().makeBasis(new Vector3().crossVectors(y, z), y, z).setPosition(...p)
    }
    const green = (seed: number) => {
      const pink = chance(seed, 41) < 0.16
      return pink ? new Color().setHSL(0.93, 0.6, 0.56 + chance(seed, 43) * 0.1) : new Color().setHSL(0.4 + chance(seed, 42) * 0.08, 0.38, 0.2 + chance(seed, 43) * 0.1)
    }
    const bush = (i: number, side: Side, x: number, y: number, seed: number) =>
      stands.bush.push({ m: upright(place(i, side, x, y + 0.28), chance(seed) * 6, 1 + chance(seed, 1) * 0.3, 0.75 + chance(seed, 2) * 0.25, 0.8), c: green(seed) })

    const tufts: { i: number; side: Side; p: XY; seed: number; plant: Plant }[] = []
    for (const k of [0, 1] as const) {
      await breathe()
      const side = SIDES[k]
      const width = walk[k]!
      const kerb = (i: number) => kerbed[k]![i]!
      // At the corners `sideStreets.ts` lays it, round into the other street
      const paved = (i: number) => width[i]! > 0 && !corner[i]
      const detail = (i: number): Look => ({ ...look(i), half: width[i]! })
      const n = (i: number): Vec3 => {
        const [e, m] = outward(i, side)
        return [e, 0, -m]
      }
      const toRoad = (i: number): Vec3 => n(i).map((v) => -v) as Vec3
      ribbon.strip(from, to, (i) => ({ a: place(i, side, 0, kerb(i)), b: place(i, side, width[i]!, kerb(i)), ua: 0, ub: width[i]!, n: [0, 1, 0] }), detail, PART.pavement, paved)
      ribbon.strip(from, to, (i) => ({ a: place(i, side, 0, kerb(i)), b: place(i, side, 0, -0.1), ua: 0, ub: 0.25, n: toRoad(i) }), detail, PART.pavement, (i) => paved(i) && kerb(i) > 0)
      ribbon.strip(from, to, (i) => ({ a: place(i, side, width[i]!, kerb(i)), b: place(i, side, width[i]!, -1.4), ua: 0, ub: 1.5, n: n(i) }), look, PART.side, paved)

      // Where the hillside comes down to the road, a wall holds it back
      const wall = rows.map((_, i) => {
        let sum = 0
        let c = 0
        for (let j = Math.max(0, i - 3); j <= Math.min(rows.length - 1, i + 3); j++, c++) sum += rise[k]![j]!
        const h = sum / c
        return !width[i] && !(corner[i] && town[i]) && free(i, k) && h > 0.7 && clear[k]![i]! > 2.5 ? Math.min(3.2, h + 0.25) : 0
      })
      const held = (i: number) => wall[i]! > 0
      ribbon.strip(from, to, (i) => ({ a: place(i, side, 0.5, wall[i]!), b: place(i, side, 0.4, -0.3), ua: 0, ub: wall[i]! + 0.3, n: toRoad(i) }), look, PART.wall, held)
      ribbon.strip(from, to, (i) => ({ a: place(i, side, 0.5, wall[i]!), b: place(i, side, 1, wall[i]!), ua: 0, ub: 0.5, n: [0, 1, 0] }), look, PART.wall, held)

      for (let i = from; i < to; i++) {
        const r = rows[i]!
        const seed = r.row * 2 + k
        if (r.off) continue
        const w = width[i]!
        if (w > 2 && r.kind > 1 && r.gap > 7 && !(corner[i] && onStreet(spot(i, side, 0.6), 3, r.at))) {
          // Planting along the kerb, a tree every so often, with gaps to cross by
          if (chance(Math.floor(r.row / 9), k + 5) < 0.62 && r.row % 9 > 0) for (const d of [0, 1]) bush(i, side, 0.55, kerb(i), seed * 3 + d)
          if (r.row % 12 === 6) {
            stands.trunk.push({ m: upright(place(i, side, 0.6, 0), 0, 1) })
            for (const [dx, y, size] of [[0, 4.5, 2.7], [0.3, 5.4, 2.1]] as const) stands.crown.push({ m: upright(place(i, side, 0.75 + dx, y), chance(seed, dx) * 6, size, size * 0.8, size), c: new Color().setHSL(0.41 + chance(seed, 9) * 0.06, 0.4, 0.21 + chance(seed, 8) * 0.07) })
          }
        }
        if (region.machines && w > 0 && !corner[i] && r.gap > 6 && chance(seed, 17) < 0.045) {
          const x = Math.min(clear[k]![i]!, w + 0.8) - 0.75
          if (x > (r.kind > 1 ? 1 : 0.15)) {
            const pair = chance(seed, 18) < 0.5 ? 2 : 1
            const stand = facing(i, side, place(i, side, x, kerb(i)))
            stands.base.push({ m: stand.clone().multiply(new Matrix4().makeTranslation((pair - 1) * 0.53, 0, 0)).scale(new Vector3(pair * 1.06 + 0.16, 1, 1)) })
            for (let q = 0; q < pair; q++) {
              const m = stand.clone()
              m.multiply(new Matrix4().makeTranslation(q * 1.06, 0.07, 0))
              stands.machine.push({ m, c: new Color(['#f2f4ff', '#d8344a', '#2f6fd0'][Math.floor(chance(seed, 19 + q) * 3)]!) })
            }
          }
        }
        // Between the two halves of a divided road
        if (taken[k]![i] && !r.open[k] && r.gap > 6 && surface(spot(i, side, 0.9)).d > 0.5 && r.row % 14 > 1) for (const d of [0, 1]) bush(i, side, 0.9, -0.05, seed * 3 + d)
        if (!town[i] && r.row % 10 === 0 && free(i, k) && surface(spot(i, side, 0.2)).d > 0.1) stands.post.push({ m: upright(place(i, side, 0.2, 0), 0, 1) })
        if (!r.open[k]) {
          const patch = patchAt(r.row, k)
          for (let q = 0; q < 13; q++) {
            if (chance(seed, 80 + q) > patch.density) continue
            const wild = pick(patch, chance(seed, 95 + q))
            const plant = region.instead[wild] ?? wild
            const tall = plant === 'tree' || plant === 'bamboo'
            const stout = plant === 'hydrangea' || plant === 'rock' ? 0.55 : 0
            const x = (w ? w + 0.3 : held(i) ? 1 : 0.35) + stout + (tall ? 2.6 + chance(seed, 60 + q) * 6 : chance(seed, 60 + q) ** 1.8 * 5.5)
            // Grown trees want room, and fewer of them
            if (x > clear[k]![i]! - (tall ? 1.8 : 0.2 + stout) || (tall && (town[i] || r.row % 2))) continue
            const p = spot(i, side, x)
            tufts.push({ i, side, plant, seed: seed * 14 + q, p: [p[0] + (chance(seed, 70 + q) - 0.5) * 2 * r.heading[0], p[1] + (chance(seed, 70 + q) - 0.5) * 2 * r.heading[1]] })
          }
        }
      }
    }

    const lie = await sampleElevation(tufts.map((t) => toLngLat(t.p)), 0)
    await breathe()
    if (stopped()) return
    tufts.forEach(({ i, side, p, seed, plant }, t) => {
      const y = lie[t]!
      const tall = plant === 'tree' || plant === 'bamboo'
      if (y < rows[i]!.height - (tall ? 6 : 2.5)) return
      const { d, other } = surface(p)
      // Off the pavement too, which goes on into the other streets
      if (d < (town[i] && (corner[i] || other) ? (rows[i]!.kind > 1 || other ? 3 : 1.6) : tall ? 1.8 : 0.3)) return
      const turn = chance(seed, 32) * 6.3
      const at: Vec3 = [p[0], y - 0.05, -p[1]]
      const tint = 0.75 + chance(seed, 33) * 0.6
      const r = chance(seed, 34)
      const shade = new Color(tint, tint, tint * (0.85 + chance(seed, 35) * 0.3))
      const stand = (m: Matrix4, c: Color) => stands[plant as keyof typeof stands].push({ m, c })
      const one = (...of: string[]) => new Color(of[Math.floor(chance(seed, 36) * of.length)]!)
      switch (plant) {
        case 'pampas': return stand(upright(at, turn, 1.3 + r * 0.8), shade)
        case 'flower': return stand(upright(at, turn, 0.45 + r * 0.2), one('#ff8fc0', '#ffe27a', '#c9b8ff'))
        case 'cosmos': return stand(upright(at, turn, 0.75 + r * 0.45), one('#ff7fb5', '#ff7fb5', '#ffd3e6', '#ffffff', '#d8447f'))
        case 'sasa': return stand(upright(at, turn, 0.8 + r * 0.5, 0.5 + r * 0.5), shade)
        case 'fern': return stand(upright(at, turn, 0.6 + r * 0.5, 0.35 + r * 0.25), shade)
        case 'rock': return stand(upright(at, turn, 0.5 + r * r * 1.3), new Color().setHSL(0.7, 0.08, 0.26 + chance(seed, 37) * 0.14))
        case 'bamboo': return stand(upright(at, turn, 0.85 + r * 0.4), shade)
        // They face the way most of the light comes from, as a field of them does
        case 'sunflower': return stand(upright(at, Math.atan2(-rows[i]!.heading[1] * side, rows[i]!.heading[0] * side) + (chance(seed, 38) - 0.5) * 0.9, 1.15 + r * 0.5), new Color(tint * 0.2 + 0.85, tint * 0.2 + 0.85, 0.95))
        case 'hydrangea': {
          const size = 1 + r * 0.6
          stands.bush.push({ m: upright([at[0], at[1] + size * 0.3, at[2]], turn, size, size * 0.8), c: new Color().setHSL(0.38, 0.4, 0.2 + chance(seed, 37) * 0.06) })
          // One bush next to another tends to the same colour
          const hue = [0.62, 0.7, 0.78, 0.9][Math.floor(chance(Math.floor(rows[i]!.row / 9), 39) * 4)]!
          return void stands.blossom.push({ m: upright([at[0], at[1] + size * 0.3, at[2]], turn, size, size * 0.8), c: new Color().setHSL(hue + r * 0.04, 0.6, 0.66) })
        }
        case 'tree': {
          const size = 1 + r * 0.7
          const c = one('#e2542f', '#f0a02c', '#e9c53a', '#2f7d58', '#3c8a50', '#f29fc0')
          stands.trunk.push({ m: upright(at, turn, size) })
          for (const [dx, h, w] of [[0, 4.1, 3], [0.7, 4.9, 2.1], [-0.6, 5, 1.9]] as const) stands.crown.push({ m: upright([at[0] + dx * size, at[1] + h * size, at[2] + dx * 0.5], chance(seed, h) * 6, w * size, w * size * 0.8), c: c.clone().offsetHSL(0, 0, (chance(seed, w) - 0.5) * 0.08) })
          return
        }
        default: {
          const size = 0.35 + r * 0.45
          stand(upright(at, turn, size * 1.4, size, size * 1.4), shade)
        }
      }
    })

    // Poles down the right, and the wires from each to the next, whichever stretch that's in
    const carries = (i: number) => region.poles && rows[i]!.row % POLE_ROWS === 0 && town[i] && rows[i]!.kind < 3 && !rows[i]!.off && !rows[i]!.open[1] && walk[1]![i]! > 0 && surface(spot(i, 1, walk[1]![i]! - 0.25)).d > 0.2
    const foot = (i: number) => (rows[i]!.kind > 1 ? walk[1]![i]! - 0.25 : 0.3)
    const wires: number[] = []
    const strung = rows.map((_, i) => i).filter(carries)
    strung.forEach((i, j) => {
      if (i < from || i >= to) return
      const turn = Math.atan2(-rows[i]!.heading[0], rows[i]!.heading[1])
      stands.pole.push({ m: upright(place(i, 1, foot(i), 0), turn, 1) })
      if (chance(rows[i]!.row, 23) < 0.4) stands.drum.push({ m: upright(place(i, 1, foot(i), 0), turn, 1) })
      const next = strung[j + 1]
      if (next === undefined || next - i > POLE_ROWS * 2) return
      for (const [x, y, sag] of [[-0.75, 8.92, 0.5], [0, 8.92, 0.55], [0.75, 8.92, 0.5], [-0.5, 7.95, 0.6], [0.5, 7.95, 0.65], [0.12, 6.5, 0.8], [0.12, 6.25, 0.85]] as const) {
        const a = place(i, 1, foot(i) + x, y)
        const b = place(next, 1, foot(next) + x, y)
        const at = (t: number) => a.map((v, q) => v + (b[q]! - v) * t - (q === 1 ? sag * 4 * t * (1 - t) : 0))
        for (let q = 0; q < 8; q++) wires.push(...at(q / 8), ...at((q + 1) / 8))
      }
    })

    await breathe()
    if (stopped()) return
    const group = new Group()
    const paving = ribbon.geometry()
    if (paving) group.add(new Mesh(paving, road))
    const g = this.geometry
    const m = this.material
    const add = (geometry: BufferGeometry, material: Material, at: { m: Matrix4; c?: Color }[]): InstancedMesh | undefined => {
      if (!at.length) return
      const mesh = instanced(geometry, material, at.map((a) => a.m))
      if (at[0]!.c) at.forEach((a, i) => mesh.setColorAt(i, a.c!))
      group.add(mesh)
      // Of the grass, the shadows would only flicker
      mesh.receiveShadow = true
      mesh.castShadow = [g.trunk, g.pole, g.drum, g.box, g.post, g.rock, g.sunflower, g.bamboo].includes(geometry)
      return mesh
    }
    const plain = (at: { m: Matrix4 }[]) => at.map(({ m }) => ({ m }))
    add(g.grass, m.blades, stands.grass)
    add(g.pampas, m.blades, stands.pampas)
    for (const k of ['flower', 'cosmos', 'sasa', 'fern', 'sunflower', 'bamboo'] as const) add(g[k], m.blades, stands[k])
    const f = this.foliage
    const groves: Grove[] = []
    for (const [levels, material, near, at] of [
      [this.leaves.bamboo, f.bamboo, 45, stands.bamboo.map(({ m, c }) => ({ m, c: BAMBOO.clone().multiply(c!) }))],
      [this.leaves.blossom, f.florets, 22, stands.blossom],
      [this.leaves.bush, f.broad, 28, stands.bush],
      [this.leaves.crown, f.broad, 50, stands.crown],
    ] as const) {
      if (!at.length) continue
      const grove = new Grove(levels, material, near, at.length)
      grove.plant(at)
      group.add(...grove.parts)
      groves.push(grove)
    }
    add(g.rock, m.rock, stands.rock)
    add(g.trunk, m.wood, stands.trunk)
    add(g.pole, m.concrete, stands.pole)
    add(g.drum, m.concrete, stands.drum)
    add(g.post, m.white, stands.post)
    add(g.glint, m.glint, stands.post)
    add(g.base, m.concrete, stands.base)
    add(g.box, m.body, stands.machine)
    add(g.face, m.face, plain(stands.machine))
    const glow = add(g.glow, m.glow, plain(stands.machine))
    if (glow) glow.renderOrder = 5
    if (wires.length) {
      const w = new BufferGeometry()
      w.setAttribute('position', new Float32BufferAttribute(wires, 3))
      group.add(new LineSegments(w, m.wire))
    }
    return { group, groves, walk, town }
  }

  dispose() {
    this.unlight()
    for (const o of [...Object.values(this.geometry), ...Object.values(this.leaves).flat(), ...Object.values(this.material), this.front, this.light]) o.dispose()
  }
}
