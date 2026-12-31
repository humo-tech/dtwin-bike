// Things going by, for a sense of speed: reflector posts along the route, and trees where
// OpenStreetMap has woods. Rebuilt around the rider as they go.
import { Color, ConeGeometry, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3 } from 'three'
import type { Position } from 'geojson'
import { headingAt, pointAt, valueAt, type Course } from './course'
import { offset, type LngLat } from './geo'
import type { maplibregl } from './map'

const BEHIND = 80
const AHEAD = 520
const MAX_TREES = 700
const MAX_POSTS = 80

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
  private trunks = new InstancedMesh(new CylinderGeometry(0.14, 0.2, 1, 5).translate(0, 0.5, 0), new MeshStandardMaterial({ color: '#3a2c48' }), MAX_TREES)
  private posts = new InstancedMesh(new CylinderGeometry(0.05, 0.05, 1, 6).translate(0, 0.5, 0), new MeshStandardMaterial({ color: '#ffb27a', emissive: '#ff8a4c', emissiveIntensity: 1.6 }), MAX_POSTS)

  constructor() {
    for (const m of [this.crowns, this.trunks, this.posts]) {
      m.count = 0
      m.frustumCulled = false // the camera's matrix is MapLibre's, not one Three can cull by
      this.group.add(m)
    }
  }

  rebuild(map: maplibregl.Map, c: Course, s: number) {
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

    let posts = 0
    for (let d = Math.ceil(from / 20) * 20; d <= to; d += 20) {
      for (const w of [-5, 5]) if (posts < MAX_POSTS) this.posts.setMatrixAt(posts++, m.compose(place(side(d, w)), q, new Vector3(1, 1, 1)))
    }
    this.posts.count = posts

    const woods = woodsIn(map)
    let trees = 0
    for (let k = Math.ceil(from / 8); k * 8 <= to; k++) {
      for (let i = 0; i < 10 && trees < MAX_TREES; i++) {
        const seed = k * 10 + i
        const metres = (i % 2 ? 1 : -1) * (9 + hash(seed) ** 1.6 * 85)
        const p = offset(side(k * 8, metres), hash(seed + 0.3) * 6, hash(seed + 0.6) * 6)
        if (!clear(p) || !woods.some((w) => inside(p, w))) continue
        const pos = place(p)
        const h = 6 + hash(seed + 0.1) * 8
        this.trunks.setMatrixAt(trees, m.compose(pos, q, new Vector3(1, h * 0.3, 1)))
        this.crowns.setMatrixAt(trees, m.compose(pos.clone().setY(pos.y + h * 0.2), q, new Vector3(h * 0.24, h * 0.85, h * 0.24)))
        this.crowns.setColorAt(trees++, color.setHSL(0.47 + hash(seed + 0.8) * 0.09, 0.42, 0.2 + hash(seed + 0.9) * 0.12))
      }
    }
    this.crowns.count = this.trunks.count = trees
    for (const mesh of [this.crowns, this.trunks, this.posts]) mesh.instanceMatrix.needsUpdate = true
    if (this.crowns.instanceColor) this.crowns.instanceColor.needsUpdate = true
  }

  /** Moves the group so its anchor is right, seen from `at` */
  follow(at: LngLat, altitude: number) {
    if (!this.anchor) return
    const a = this.anchor
    const metresLat = 111_195
    this.group.position.set((a.at[0] - at[0]) * metresLat * Math.cos((at[1] * Math.PI) / 180), a.altitude - altitude, -(a.at[1] - at[1]) * metresLat)
  }
}
