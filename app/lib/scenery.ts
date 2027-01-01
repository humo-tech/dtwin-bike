// Trees beside the road, where OpenStreetMap has woods. Rebuilt around the rider as they go.
import { Color, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Position } from 'geojson'
import { Grove, LEVELS, type Foliage, type Levels, type Stand } from './foliage'
import { headingAt, pointAt, valueAt, type Course } from './course'
import { offset, type LngLat } from './geo'
import type { Ground } from './ground'
import { breathe, N, tilesRound, vectorTile } from './tiles'

const BEHIND = 80
const AHEAD = 520
const MAX_TREES = 700
/** What planting may take of a frame */
const SLICE_MS = 1.5

/** A steady pseudo-random number in 0..1, so a tree stays put between rebuilds */
const hash = (n: number) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x)
}

type Ring = Position[]
interface Wood { rings: Ring[]; box: [number, number, number, number] }

function inside(p: LngLat, w: Wood): boolean {
  if (p[0] < w.box[0] || p[1] < w.box[1] || p[0] > w.box[2] || p[1] > w.box[3]) return false
  let hit = false
  for (const ring of w.rings) {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const a = ring[i]!
      const b = ring[j]!
      if (a[1]! > p[1] !== b[1]! > p[1] && p[0] < ((b[0]! - a[0]!) * (p[1] - a[1]!)) / (b[1]! - a[1]!) + a[0]!) hit = !hit
    }
  }
  return hit
}

/** The woods of the tiles round these points, a few shapes at a time */
async function woodsIn(points: LngLat[]): Promise<Wood[]> {
  const out: Wood[] = []
  for (const [x, y] of tilesRound(points)) {
    const layer = (await vectorTile(x, y)).layers.landcover
    let since = performance.now()
    for (let i = 0; i < (layer?.length ?? 0); i++) {
      const f = layer!.feature(i)
      if (f.type !== 3 || f.properties.class !== 'wood') continue
      const { extent } = layer!
      const rings = f.loadGeometry().map((ring) =>
        ring.map((p): Position => [((x + p.x / extent) / N) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + p.y / extent)) / N))) * 180) / Math.PI]),
      )
      const box: Wood['box'] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const [lng, lat] of rings.flat()) {
        box[0] = Math.min(box[0], lng!)
        box[1] = Math.min(box[1], lat!)
        box[2] = Math.max(box[2], lng!)
        box[3] = Math.max(box[3], lat!)
      }
      out.push({ rings, box })
      if (performance.now() - since > SLICE_MS) {
        await breathe()
        since = performance.now()
      }
    }
  }
  return out
}

const beside = (c: Course, d: number, metres: number): LngLat => {
  const [e, n] = headingAt(c, d)
  return offset(pointAt(c, d), n * metres, -e * metres)
}

export class Scenery {
  readonly group = new Group()
  /** Where the group's origin is */
  anchor?: { at: LngLat; altitude: number }
  private crowns: Grove
  private rounds: Grove
  private work?: Generator<void, void>
  private looking = false
  private trunks = new InstancedMesh(new CylinderGeometry(0.14, 0.2, 1, 5).translate(0, 0.5, 0), new MeshStandardMaterial({ color: '#3a2c48' }), MAX_TREES)

  constructor(foliage: Foliage) {
    this.crowns = new Grove(LEVELS.conifer(), foliage.needles, 60, MAX_TREES)
    this.rounds = new Grove(LEVELS.tree().map((g) => g.scale(2, 2, 2).translate(0, 1, 0)) as Levels, foliage.broad, 60, MAX_TREES)
    this.trunks.count = 0
    this.trunks.castShadow = this.trunks.receiveShadow = true
    this.trunks.frustumCulled = false // they're moved about, and always near
    this.group.add(this.trunks, ...this.crowns.parts, ...this.rounds.parts)
  }

  /** Starts planting afresh; `follow` carries it on a little every frame, since all at once would hold one up */
  rebuild(ground: Ground, c: Course, s: number, onStreet: (p: LngLat) => boolean) {
    if (this.work || this.looking) return
    this.looking = true
    const points: LngLat[] = []
    for (let d = Math.max(0, s - BEHIND); d <= Math.min(c.length, s + AHEAD); d += 50) points.push(...[-90, 90].map((m) => beside(c, d, m)))
    woodsIn(points)
      .then((woods) => (this.work = this.planting(ground, woods, c, s, onStreet)), (e) => console.warn('Could not look up the woods', e))
      .finally(() => (this.looking = false))
  }

  private* planting(ground: Ground, woods: Wood[], c: Course, s: number, onStreet: (p: LngLat) => boolean): Generator<void, void> {
    const at = pointAt(c, s)
    const altitude = ground.heightAt(at) ?? valueAt(c, c.ele, s)
    const metresLat = 111_195
    const metresLng = metresLat * Math.cos((at[1] * Math.PI) / 180)
    const place = (p: LngLat) => new Vector3((p[0] - at[0]) * metresLng, (ground.heightAt(p) ?? altitude) - altitude, -(p[1] - at[1]) * metresLat)

    const from = Math.max(0, s - BEHIND)
    const to = Math.min(c.length, s + AHEAD)
    const road: LngLat[] = []
    for (let d = from; d <= to; d += 10) road.push(pointAt(c, d))
    const clear = (p: LngLat) => road.every((r) => Math.hypot((r[0] - p[0]) * metresLng, (r[1] - p[1]) * metresLat) > 8)

    const q = new Quaternion()
    const trunks: Matrix4[] = []
    const cones: Stand[] = []
    const rounds: Stand[] = []
    for (let k = Math.ceil(from / 8); k * 8 <= to; k++) {
      yield
      const bore = c.tunnels?.some(([a, b]) => k * 8 > a - 12 && k * 8 < b + 12)
      for (let i = 0; i < 10 && trunks.length < MAX_TREES; i++) {
        const seed = k * 10 + i
        const metres = (i % 2 ? 1 : -1) * (9 + hash(seed) ** 1.6 * 85)
        if (bore && Math.abs(metres) < 18) continue // they'd stand in it
        const p = offset(beside(c, k * 8, metres), hash(seed + 0.3) * 6, hash(seed + 0.6) * 6)
        if (!clear(p) || !woods.some((w) => inside(p, w)) || onStreet(p)) continue
        const pos = place(p)
        const h = 6 + hash(seed + 0.1) * 8
        trunks.push(new Matrix4().compose(pos, q, new Vector3(1, h * 0.3, 1)))
        // Cedars here, broad leaves there, by the hundred metres, and some of each everywhere
        const broad = (Math.sin(k / 9) + Math.sin(k / 23 + 1)) * 0.28 + 0.45 + (i % 2 ? 0.12 : -0.12)
        if (hash(seed + 0.4) > broad) {
          cones.push({
            m: new Matrix4().compose(pos.clone().setY(pos.y + h * 0.2), q, new Vector3(h * 0.24, h * 0.85, h * 0.24)),
            c: new Color().setHSL(0.41 + hash(seed + 0.8) * 0.09, 0.42, 0.2 + hash(seed + 0.9) * 0.12),
          })
        } else {
          const w = h * (0.26 + hash(seed + 0.5) * 0.1)
          const turned = hash(seed + 0.7) < 0.22
          rounds.push({
            m: new Matrix4().compose(pos.clone().setY(pos.y + h * 0.22), q, new Vector3(w, h * 0.33, w)),
            c: turned ? new Color().setHSL(0.03 + hash(seed + 0.8) * 0.09, 0.6, 0.42) : new Color().setHSL(0.33 + hash(seed + 0.8) * 0.1, 0.38, 0.22 + hash(seed + 0.9) * 0.12),
          })
        }
      }
    }
    yield
    // All of it at once, as the trees are placed from the new anchor
    this.anchor = { at, altitude }
    trunks.forEach((m, i) => this.trunks.setMatrixAt(i, m))
    this.trunks.count = trunks.length
    this.trunks.instanceMatrix.needsUpdate = true
    this.crowns.plant(cones)
    this.rounds.plant(rounds)
  }

  /** Moves the group so its anchor is right, seen from `at` */
  follow(at: LngLat, altitude: number) {
    const until = performance.now() + SLICE_MS
    while (this.work && performance.now() < until) if (this.work.next().done) this.work = undefined
    if (!this.anchor) return
    const a = this.anchor
    const metresLat = 111_195
    this.group.position.set((a.at[0] - at[0]) * metresLat * Math.cos((at[1] * Math.PI) / 180), a.altitude - altitude, -(a.at[1] - at[1]) * metresLat)
    for (const g of [this.crowns, this.rounds]) g.view(-this.group.position.x, -this.group.position.z)
  }
}
