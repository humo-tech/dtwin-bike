// The course as a road, in Three.js: built a stretch at a time ahead of the rider, on the same
// ground the map shows
import { BufferGeometry, Color, CylinderGeometry, Float32BufferAttribute, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { gradeColor, valueAt, type Course } from './course'
import { sampleElevation } from './dem'
import { offset, type LngLat } from './geo'
import { ROW, pathAt, pathHeading, profileOf, roadHeights, type Kind, type Profile } from './roadPath'
import { LAMP_GAP, roadMaterial } from './roadShader'
import { N, vectorTile } from './tiles'

const ROWS = 200 // in a stretch: 400 m
const PAD = 12 // rows more at each end, so heights and widths meet
const AHEAD = 4
const BEHIND = 1
const LAT_M = 111_195
const KINDS: Kind[] = ['path', 'lane', 'street', 'main']

interface Stretch {
  first: number
  group?: Group
  anchor?: LngLat
  heights: number[]
  widths: number[]
  dropped?: boolean
}

interface Street {
  a: [number, number]
  b: [number, number]
  profile: Profile
  bounds: [number, number, number, number]
}

/** The streets of the tiles under these points, in metres from the first */
async function streetsAround(points: LngLat[], toLocal: (p: LngLat) => [number, number]): Promise<Street[]> {
  const keys = new Set(
    points.map(([lng, lat]) => `${Math.floor(((lng + 180) / 360) * N)}/${Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N)}`),
  )
  const local = points.map(toLocal)
  const box = [0, 1].map((k) => [Math.min(...local.map((p) => p[k]!)) - 20, Math.max(...local.map((p) => p[k]!)) + 20] as const)
  const out: Street[] = []
  for (const key of keys) {
    const [x, y] = key.split('/').map(Number) as [number, number]
    const layer = (await vectorTile(x, y)).layers.transportation
    if (!layer) continue
    const lngLat = (px: number, py: number): LngLat => [
      ((x + px / layer.extent) / N) * 360 - 180,
      (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / layer.extent)) / N))) * 180) / Math.PI,
    ]
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      const profile = f.type === 2 ? profileOf(String(f.properties.class), String(f.properties.subclass ?? ''), String(f.properties.surface ?? '')) : undefined
      if (!profile) continue
      for (const line of f.loadGeometry()) {
        const pts = line.map((p) => toLocal(lngLat(p.x, p.y)))
        for (let j = 1; j < pts.length; j++) {
          const a = pts[j - 1]!
          const b = pts[j]!
          const bounds: Street['bounds'] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])]
          if (bounds[2] < box[0]![0] || bounds[0] > box[0]![1] || bounds[3] < box[1]![0] || bounds[1] > box[1]![1]) continue
          out.push({ a, b, profile, bounds })
        }
      }
    }
  }
  return out
}

/** The street the course is on here: the nearest that runs the same way */
function streetAt(streets: Street[], p: [number, number], [e, n]: [number, number]): Profile | undefined {
  let best: Profile | undefined
  let least = 12
  for (const { a, b, profile, bounds } of streets) {
    if (p[0] < bounds[0] - 12 || p[1] < bounds[1] - 12 || p[0] > bounds[2] + 12 || p[1] > bounds[3] + 12) continue
    const dx = b[0] - a[0]
    const dy = b[1] - a[1]
    const l = Math.hypot(dx, dy)
    if (l < 0.01) continue
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (l * l)))
    const askew = 1 - Math.abs((dx * e + dy * n) / l)
    const score = Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t) + askew * 14
    if (score < least) {
      least = score
      best = profile
    }
  }
  return best
}

export class Road {
  readonly group = new Group()
  private material
  private stretches = new Map<number, Stretch>()
  private queue: Promise<void> = Promise.resolve()
  private readonly last: number
  private pole = mergeGeometries([
    new CylinderGeometry(0.05, 0.08, 5.6, 8).translate(0, 2.8, 0),
    new CylinderGeometry(0.035, 0.035, 1.7, 6).rotateZ(Math.PI / 2).translate(0.8, 5.55, 0),
  ])
  private head = new SphereGeometry(0.2, 12, 8).scale(1.7, 0.55, 0.9).translate(1.6, 5.48, 0)
  private post = new CylinderGeometry(0.045, 0.045, 0.8, 6).translate(0, 0.4, 0)
  private dark = new MeshStandardMaterial({ color: '#4b4870', roughness: 0.6 })
  private bulb = new MeshStandardMaterial({ color: '#ffe0b0', emissive: '#ffc070', emissiveIntensity: 2.5 })
  private reflector = new MeshStandardMaterial({ color: '#ffb27a', emissive: '#ff8a4c', emissiveIntensity: 1.6 })

  constructor(private course: Course, private loop: boolean) {
    this.material = roadMaterial(course.length)
    this.last = Math.floor((Math.ceil(course.length / ROW) - 1) / ROWS)
  }

  update(s: number) {
    const here = Math.min(this.last, Math.floor(s / (ROWS * ROW)))
    const wanted = new Set<number>()
    for (const d of [0, 1, -1, 2, 3, 4]) {
      if (d > AHEAD || d < -BEHIND) continue
      const i = this.loop ? (((here + d) % (this.last + 1)) + this.last + 1) % (this.last + 1) : here + d
      if (i >= 0 && i <= this.last) wanted.add(i)
    }
    for (const i of wanted) {
      if (this.stretches.has(i)) continue
      const st: Stretch = { first: i * ROWS, heights: [], widths: [] }
      this.stretches.set(i, st)
      this.queue = this.queue.then(async () => {
        if (st.dropped) return
        try {
          await this.build(st)
        } catch (e) {
          console.warn('Road failed to load', i, e)
          this.stretches.delete(i) // asked for again on the next update
        }
      })
    }
    for (const [i, st] of this.stretches) {
      if (wanted.has(i)) continue
      this.stretches.delete(i)
      this.drop(st)
    }
  }

  private drop(st: Stretch) {
    st.dropped = true
    st.group?.traverse((o) => {
      if (o instanceof InstancedMesh) o.dispose()
      else if (o instanceof Mesh) o.geometry.dispose()
    })
    if (st.group) this.group.remove(st.group)
  }

  private look(s: number, key: 'heights' | 'widths'): number | undefined {
    const row = Math.max(0, s / ROW)
    const st = this.stretches.get(Math.min(this.last, Math.floor(row / ROWS)))
    if (!st?.group) return
    const x = Math.min(st[key].length - 1, row - st.first)
    const i = Math.min(st[key].length - 2, Math.floor(x))
    return st[key][i]! + (st[key][i + 1]! - st[key][i]!) * (x - i)
  }

  /** Metres above the sea; undefined until that stretch is built */
  heightAt = (s: number) => this.look(s, 'heights')
  /** How far left of the middle to ride: in Japan, the left lane's outer half */
  keepLeft = (s: number) => {
    const w = this.look(s, 'widths')
    return w === undefined ? 0 : Math.max(0, w / 2 - 1.4)
  }

  private async build(st: Stretch) {
    const c = this.course
    const end = Math.ceil(c.length / ROW)
    const from = st.first - PAD
    const to = Math.min(end, st.first + ROWS) + PAD
    const sOf = (row: number) => Math.max(0, Math.min(c.length, row * ROW))
    const rows = Array.from({ length: to - from + 1 }, (_, i) => {
      const s = sOf(from + i)
      return { s, p: pathAt(c, s), h: pathHeading(c, s) }
    })
    const anchor = rows[PAD]!.p
    const lngM = LAT_M * Math.cos((anchor[1] * Math.PI) / 180)
    const local = (p: LngLat): [number, number] => [(p[0] - anchor[0]) * lngM, (p[1] - anchor[1]) * LAT_M]

    const streets = await streetsAround(rows.map((r) => r.p), local)
    const found = rows.map((r) => streetAt(streets, local(r.p), r.h))
    // Most common within 20 m, so a crossing doesn't widen the road for a moment
    const profiles = found.map((_, i): Profile => {
      const votes = new Map<Profile['width'], { n: number; p: Profile }>()
      for (let k = Math.max(0, i - 5); k <= Math.min(found.length - 1, i + 5); k++) {
        const p = found[k]
        if (p) votes.set(p.width, { n: (votes.get(p.width)?.n ?? 0) + 1, p })
      }
      return [...votes.values()].sort((a, b) => b.n - a.n)[0]?.p ?? { kind: 'lane', width: 4.6 }
    })
    const widths = profiles.map((_, i) => {
      let sum = 0
      for (let k = -5; k <= 5; k++) sum += profiles[Math.max(0, Math.min(profiles.length - 1, i + k))]!.width
      return sum / 11
    })

    // The ground across the road at every row
    const ACROSS = [-1, -0.5, 0, 0.5, 1]
    const right = (i: number, m: number) => offset(rows[i]!.p, rows[i]!.h[1] * m, -rows[i]!.h[0] * m)
    const ground = await sampleElevation(rows.flatMap((_, i) => ACROSS.map((a) => right(i, (a * widths[i]!) / 2))), 0)
    if (st.dropped) return
    const across = rows.map((_, i) => ground.slice(i * 5, i * 5 + 5))
    const heights = roadHeights(across, rows.map((r) => valueAt(c, c.ele, r.s))).map((h) => h + 0.12)

    const position: number[] = []
    const normal: number[] = []
    const road: number[] = []
    const kinds: number[] = []
    const slope: number[] = []
    const index: number[] = []
    const color = new Color()
    const last = rows.length - 1 - PAD
    const lit = profiles.map((p) => (p.kind === 'path' ? 0 : 1))
    /** A strip between two lines along the road */
    const strip = (
      side: (i: number) => { a: [LngLat, number]; b: [LngLat, number]; ua: number; ub: number; n: [number, number, number] },
      part: number,
      keep: (i: number) => boolean = () => true,
    ) => {
      for (let i = PAD; i <= last; i++) {
        const { a, b, ua, ub, n } = side(i)
        color.set(gradeColor(valueAt(c, c.grade, rows[i]!.s)))
        for (const [[p, y], u] of [[a, ua], [b, ub]] as const) {
          const [x, z] = local(p)
          position.push(x, y, -z)
          normal.push(...n)
          road.push(u, rows[i]!.s)
          kinds.push(widths[i]! / 2, KINDS.indexOf(profiles[i]!.kind), lit[i]!, part)
          slope.push(color.r, color.g, color.b)
        }
        const v = position.length / 3
        if (i > PAD && keep(i - 1) && keep(i)) index.push(v - 4, v - 3, v - 2, v - 3, v - 1, v - 2)
      }
    }
    strip((i) => {
      const w = widths[i]! / 2
      return { a: [right(i, -w), heights[i]!], b: [right(i, w), heights[i]!], ua: -w, ub: w, n: [0, 1, 0] }
    }, 0)
    for (const sign of [-1, 1]) {
      const edge = (i: number) => right(i, (sign * widths[i]!) / 2)
      const drop = (i: number) => heights[i]! - across[i]![sign < 0 ? 0 : 4]!
      const out = (i: number): [number, number, number] => [sign * rows[i]!.h[1], 0, sign * rows[i]!.h[0]]
      strip((i) => {
        // A bank down to the ground; under a bridge, just the deck's edge
        const deep = drop(i) > 5 ? 1.2 : drop(i) + 1.5
        return { a: [edge(i), heights[i]!], b: [edge(i), heights[i]! - deep], ua: 0, ub: deep, n: out(i) }
      }, 1)
      const rail = (i: number) => {
        for (let k = -3; k <= 3; k++) if (drop(Math.max(0, Math.min(rows.length - 1, i + k))) > 1.4 && profiles[i]!.kind !== 'path') return true
        return false
      }
      strip((i) => ({ a: [edge(i), heights[i]! + 0.72], b: [edge(i), heights[i]! + 0.4], ua: 0, ub: 0.32, n: out(i) }), 2, rail)
    }

    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(normal, 3))
    g.setAttribute('aRoad', new Float32BufferAttribute(road, 2))
    g.setAttribute('aKind', new Float32BufferAttribute(kinds, 4))
    g.setAttribute('aSlope', new Float32BufferAttribute(slope, 3))
    g.setIndex(index)
    const group = new Group()
    group.add(new Mesh(g, this.material))

    // Lamps down the left, where the shader lights the road; reflectors down both sides
    const lamps: Matrix4[] = []
    const posts: Matrix4[] = []
    const up = new Vector3(0, 1, 0)
    const stand = (i: number, m: number) => {
      const [x, z] = local(right(i, m))
      return new Matrix4().compose(new Vector3(x, heights[i]!, -z), new Quaternion().setFromAxisAngle(up, Math.atan2(rows[i]!.h[0], rows[i]!.h[1]) * -1), new Vector3(1, 1, 1))
    }
    for (let i = PAD; i < last; i++) {
      const row = from + i
      if (row % (LAMP_GAP / ROW) === LAMP_GAP / ROW / 2 && lit[i]) lamps.push(stand(i, -widths[i]! / 2 - 0.35))
      if (row % 10 === 0) posts.push(stand(i, -widths[i]! / 2 - 0.2), stand(i, widths[i]! / 2 + 0.2))
    }
    for (const [geometry, material, at] of [[this.pole, this.dark, lamps], [this.head, this.bulb, lamps], [this.post, this.reflector, posts]] as const) {
      if (!at.length) continue
      const mesh = new InstancedMesh(geometry, material, at.length)
      at.forEach((m, i) => mesh.setMatrixAt(i, m))
      group.add(mesh)
    }
    group.traverse((o) => (o.frustumCulled = false)) // the camera's matrix is MapLibre's

    st.anchor = anchor
    st.heights = heights.slice(PAD, last + 1)
    st.widths = widths.slice(PAD, last + 1)
    st.group = group
    this.group.add(group)
  }

  follow(at: LngLat, altitude: number, camera: [number, number, number]) {
    this.material.uniforms.uCamera!.value.set(...camera)
    const lngM = LAT_M * Math.cos((at[1] * Math.PI) / 180)
    for (const st of this.stretches.values()) {
      if (st.group) st.group.position.set((st.anchor![0] - at[0]) * lngM, -altitude, -(st.anchor![1] - at[1]) * LAT_M)
    }
  }

  dispose() {
    for (const st of this.stretches.values()) this.drop(st)
    this.stretches.clear()
    for (const o of [this.material, this.pole, this.head, this.post, this.dark, this.bulb, this.reflector]) o.dispose()
  }
}
