// Trees beside the road, where OpenStreetMap has woods. Rebuilt around the rider as they go.
import { Color, ConeGeometry, CylinderGeometry, Group, IcosahedronGeometry, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Position } from 'geojson'
import { headingAt, pointAt, valueAt, type Course } from './course'
import { offset, type LngLat } from './geo'
import type { maplibregl } from './map'

const BEHIND = 80
const AHEAD = 520
const MAX_TREES = 700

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

function woodsIn(map: maplibregl.Map): Wood[] {
  const out: Wood[] = []
  for (const f of map.querySourceFeatures('osm', { sourceLayer: 'landcover', filter: ['==', ['get', 'class'], 'wood'] })) {
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []
    for (const rings of polygons) {
      const box: Wood['box'] = [Infinity, Infinity, -Infinity, -Infinity]
      for (const [x, y] of rings[0]!) {
        box[0] = Math.min(box[0], x!)
        box[1] = Math.min(box[1], y!)
        box[2] = Math.max(box[2], x!)
        box[3] = Math.max(box[3], y!)
      }
      out.push({ rings, box })
    }
  }
  return out
}

export class Scenery {
  readonly group = new Group()
  /** Where the group's origin is */
  anchor?: { at: LngLat; altitude: number }
  private crowns = new InstancedMesh(new ConeGeometry(1, 1, 7).translate(0, 0.5, 0), new MeshStandardMaterial({ roughness: 0.9, flatShading: true }), MAX_TREES)
  private rounds = new InstancedMesh(new IcosahedronGeometry(1, 1).translate(0, 1, 0), new MeshStandardMaterial({ roughness: 0.9, flatShading: true }), MAX_TREES)
  private trunks = new InstancedMesh(new CylinderGeometry(0.14, 0.2, 1, 5).translate(0, 0.5, 0), new MeshStandardMaterial({ color: '#3a2c48' }), MAX_TREES)

  constructor() {
    for (const m of [this.crowns, this.rounds, this.trunks]) {
      m.count = 0
      m.frustumCulled = false // the camera's matrix is MapLibre's, not one Three can cull by
      this.group.add(m)
    }
  }

  rebuild(map: maplibregl.Map, c: Course, s: number, onStreet: (p: LngLat) => boolean) {
    const at = pointAt(c, s)
    const altitude = map.queryTerrainElevation(at) ?? valueAt(c, c.ele, s)
    this.anchor = { at, altitude }
    const metresLat = 111_195
    const metresLng = metresLat * Math.cos((at[1] * Math.PI) / 180)
    const place = (p: LngLat) => new Vector3((p[0] - at[0]) * metresLng, (map.queryTerrainElevation(p) ?? altitude) - altitude, -(p[1] - at[1]) * metresLat)

    const from = Math.max(0, s - BEHIND)
    const to = Math.min(c.length, s + AHEAD)
    const road: LngLat[] = []
    for (let d = from; d <= to; d += 10) road.push(pointAt(c, d))
    const clear = (p: LngLat) => road.every((r) => Math.hypot((r[0] - p[0]) * metresLng, (r[1] - p[1]) * metresLat) > 8)

    const m = new Matrix4()
    const q = new Quaternion()
    const color = new Color()
    const side = (d: number, metres: number): LngLat => {
      const [e, n] = headingAt(c, d)
      return offset(pointAt(c, d), n * metres, -e * metres)
    }

    const woods = woodsIn(map)
    let trees = 0
    let cones = 0
    let rounds = 0
    for (let k = Math.ceil(from / 8); k * 8 <= to; k++) {
      const bore = c.tunnels?.some(([a, b]) => k * 8 > a - 12 && k * 8 < b + 12)
      for (let i = 0; i < 10 && trees < MAX_TREES; i++) {
        const seed = k * 10 + i
        const metres = (i % 2 ? 1 : -1) * (9 + hash(seed) ** 1.6 * 85)
        if (bore && Math.abs(metres) < 18) continue // they'd stand in it
        const p = offset(side(k * 8, metres), hash(seed + 0.3) * 6, hash(seed + 0.6) * 6)
        if (!clear(p) || !woods.some((w) => inside(p, w)) || onStreet(p)) continue
        const pos = place(p)
        const h = 6 + hash(seed + 0.1) * 8
        this.trunks.setMatrixAt(trees, m.compose(pos, q, new Vector3(1, h * 0.3, 1)))
        // Cedars here, broad leaves there, by the hundred metres, and some of each everywhere
        const broad = (Math.sin(k / 9) + Math.sin(k / 23 + 1)) * 0.28 + 0.45 + (i % 2 ? 0.12 : -0.12)
        if (hash(seed + 0.4) > broad) {
          this.crowns.setMatrixAt(cones, m.compose(pos.clone().setY(pos.y + h * 0.2), q, new Vector3(h * 0.24, h * 0.85, h * 0.24)))
          this.crowns.setColorAt(cones++, color.setHSL(0.47 + hash(seed + 0.8) * 0.09, 0.42, 0.2 + hash(seed + 0.9) * 0.12))
        } else {
          const w = h * (0.26 + hash(seed + 0.5) * 0.1)
          this.rounds.setMatrixAt(rounds, m.compose(pos.clone().setY(pos.y + h * 0.22), q, new Vector3(w, h * 0.33, w)))
          const turned = hash(seed + 0.7) < 0.22
          this.rounds.setColorAt(rounds++, turned ? color.setHSL(0.03 + hash(seed + 0.8) * 0.09, 0.6, 0.42) : color.setHSL(0.33 + hash(seed + 0.8) * 0.1, 0.38, 0.22 + hash(seed + 0.9) * 0.12))
        }
        trees++
      }
    }
    this.trunks.count = trees
    this.crowns.count = cones
    this.rounds.count = rounds
    for (const mesh of [this.crowns, this.rounds, this.trunks]) mesh.instanceMatrix.needsUpdate = true
    for (const mesh of [this.crowns, this.rounds]) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true
  }

  /** Moves the group so its anchor is right, seen from `at` */
  follow(at: LngLat, altitude: number) {
    if (!this.anchor) return
    const a = this.anchor
    const metresLat = 111_195
    this.group.position.set((a.at[0] - at[0]) * metresLat * Math.cos((at[1] * Math.PI) / 180), a.altitude - altitude, -(a.at[1] - at[1]) * metresLat)
  }
}
