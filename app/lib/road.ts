// The course as a road: built a stretch at a time ahead of the rider, on the same ground as `ground.ts`
import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, LineSegments, Matrix4, Mesh, MeshStandardMaterial, Quaternion, SphereGeometry, Vector3 } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { DECK, buildBridge, runsOf, type BridgeParts } from './bridge'
import type { Foliage, Grove } from './foliage'
import { onLight } from './light'
import { gradeColor, tunnelAt, valueAt, type Course } from './course'
import { KINDS, amidst, findNodes, freeOf, makeLine, mouthAt, mouthFrom, type Line, type Node } from './crossroads'
import { sampleElevation } from './dem'
import { offset, type LngLat } from './geo'
import { EASE, ROW, pathAt, pathHeading, roadHeights, type Profile } from './roadPath'
import { NO_PAINT, PART, Ribbon, type Look, type Vec3 } from './ribbon'
import type { Region } from './region'
import { Roadside, type VergeRow } from './roadside'
import { LAMP_GAP, paved, roadMaterial } from './roadShader'
import { SIDE_REACH, buildSideStreets, instanced, sideGroup, type Kerbs } from './sideStreets'
import { nearestRow, type Spine } from './spine'
import { breathe } from './tiles'
import { linesAround, localTo, segmentsOf, streetAt } from './streets'
import { carriageways, type Carriageway } from './carriageway'
import { buildTunnel, tunnelMaterials } from './tunnel'

const ROWS = 200 // in a stretch: 400 m
const PAD = EASE + 6 // rows more at each end, so heights and widths meet
const AHEAD = 4
const BEHIND = 1
const LAT_M = 111_195

interface Stretch {
  first: number
  group?: Group
  anchor?: LngLat
  heights: number[]
  widths: number[]
  dropped?: boolean
  groves?: Grove[]
  /** Streets round it, in metres from the anchor */
  surface?: Carriageway
}

export class Road {
  readonly group = new Group()
  private material
  /** For the streets round about: where roads overlap, the bigger lies on top, and ours over all */
  private sideMaterials
  private tunnel = tunnelMaterials()
  private stretches = new Map<number, Stretch>()
  private queue: Promise<void> = Promise.resolve()
  private sideQueue: Promise<void> = Promise.resolve()
  private readonly last: number
  private pole = mergeGeometries([
    new CylinderGeometry(0.05, 0.08, 5.6, 8).translate(0, 2.8, 0),
    new CylinderGeometry(0.035, 0.035, 1.7, 6).rotateZ(Math.PI / 2).translate(0.8, 5.55, 0),
  ])
  private head = new SphereGeometry(0.2, 12, 8).scale(1.7, 0.55, 0.9).translate(1.6, 5.48, 0)
  /** A lantern on a post, as in Britain */
  private post = mergeGeometries([
    new CylinderGeometry(0.1, 0.13, 0.9, 8).translate(0, 0.45, 0),
    new CylinderGeometry(0.045, 0.06, 3.7, 8).translate(0, 2.7, 0),
    new CylinderGeometry(0.03, 0.03, 0.7, 6).rotateZ(Math.PI / 2).translate(0, 4.25, 0),
    new CylinderGeometry(0.04, 0.27, 0.22, 4).translate(0, 5.2, 0),
  ])
  private lantern = new CylinderGeometry(0.23, 0.14, 0.52, 4).translate(0, 4.82, 0)
  private black = new MeshStandardMaterial({ color: '#15181c', roughness: 0.45 })
  private roadside: Roadside
  private dark = new MeshStandardMaterial({ color: '#4b4870', roughness: 0.6 })
  private bulb = new MeshStandardMaterial({ color: '#ffe0b0', emissive: '#ffc070', emissiveIntensity: 2.5 })
  private box = new BoxGeometry(1, 1, 1)
  private concrete = new MeshStandardMaterial({ color: '#77738f', roughness: 0.95 })

  private unlight = onLight((l) => (this.bulb.emissiveIntensity = 2.5 * (1 - l.day)))

  constructor(private course: Course, private loop: boolean, foliage: Foliage, private region: Promise<Region>) {
    void region.then((r) => Object.assign(this.material.uniforms, paved(r)))
    this.roadside = new Roadside(foliage)
    this.material = roadMaterial(course.length)
    this.sideMaterials = KINDS.map((_, i) => {
      const m = this.material.clone()
      m.uniforms = this.material.uniforms
      m.polygonOffset = true
      m.polygonOffsetFactor = m.polygonOffsetUnits = KINDS.length - i
      return m
    })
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
      else if (o instanceof Mesh || o instanceof LineSegments) o.geometry.dispose()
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
  widthAt = (s: number) => this.look(s, 'widths')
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
    const local = localTo(anchor)

    const ways = await linesAround(rows.map((r) => r.p), local, SIDE_REACH)
    await breathe()
    const streets = segmentsOf(ways)
    const found = rows.map((r) => streetAt(streets, local(r.p), r.h))
    // Most common within 20 m, so a crossing doesn't widen the road for a moment
    const profiles = found.map((_, i): Profile => {
      const votes = new Map<Profile['width'], { n: number; p: Profile }>()
      for (let k = Math.max(0, i - 5); k <= Math.min(found.length - 1, i + 5); k++) {
        const p = found[k]?.profile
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
    await breathe()
    const across = rows.map((_, i) => ground.slice(i * 5, i * 5 + 5))
    const inside = rows.map((r) => !!tunnelAt(c, r.s))
    const heights = roadHeights(across, rows.map((r) => valueAt(c, c.ele, r.s)), inside).map((h) => h + 0.12)

    const drop = (i: number, side = 0) => heights[i]! - across[i]![side < 0 ? 0 : side > 0 ? 4 : 2]!
    // A bridge is where the map says so, or where the ground is far below
    const bridges = runsOf(rows.map((_, i) => !inside[i] && (found[i]?.brunnel === 'bridge' || drop(i) > 5)), 5, 5)
    const bridge = rows.map((_, i) => bridges.some(([a, b]) => i >= a && i <= b))

    const spine: Spine = {
      at: rows.map((r) => local(r.p)),
      heading: rows.map((r) => r.h),
      height: heights,
      half: widths.map((w) => w / 2),
      s: rows.map((r) => r.s),
      level: rows.map((_, i) => !inside[i] && !bridge[i]),
      own: (i) => rows[i]!.s >= st.first * ROW && (rows[i]!.s < (st.first + ROWS) * ROW || rows[i]!.s >= c.length),
    }
    // Motorways don't meet the streets, and footpaths don't break the paint
    const lines = ways.filter((w) => w.cls !== 'motorway' && w.cls !== 'path')
    const nodes = findNodes(lines)
    const mouths = nodes.flatMap((n) => {
      const { row, d } = nearestRow(spine, n.at)
      return d < 4 && spine.level[row] ? (mouthAt(n, rows[row]!.s, rows[row]!.h, profiles[row]!.kind) ?? []) : []
    })
    const mouth = rows.map((r) => mouthFrom(mouths, r.s))
    const passes = this.elsewhere(rows[0]!.s, rows.at(-1)!.s, rows.map((r) => r.p), Math.max(...widths), local)
    spine.next = this.elsewhere(rows[0]!.s, rows.at(-1)!.s, rows.map((r) => r.p), Math.max(...widths), local, SIDE_REACH, ROWS * ROW)
    const others = [...lines, ...passes]
    const met = rows.map((_, i) => (spine.level[i] ? freeOf(spine.at[i]!, spine.heading[i]!, spine.half[i]!, others, 2.6) : undefined))
    const open = (i: number, side: number) => !!met[i] && met[i]!.free[side < 0 ? 0 : 2] < 0.4
    // Wherever another street comes in, and some way either side
    const corner = rows.map((_, i) => spine.level[i]! && met.slice(Math.max(0, i - 5), i + 6).some((m) => m?.met))

    // Motorways aren't laid, but they're painted on the ground
    const surface = await carriageways(spine, ways.filter((w) => w.cls !== 'path'), passes, breathe)
    if (st.dropped) return
    const color = new Color()
    const last = rows.length - 1 - PAD
    const lit = profiles.map((p, i) => (inside[i] ? 2 : p.kind === 'path' ? 0 : 1)) // 2: by the tunnel's lamps
    const pos = (i: number, x: number, y: number): Vec3 => {
      const [e, n] = local(right(i, x))
      return [e, heights[i]! + y, -n]
    }
    const look = (i: number): Look => {
      color.set(gradeColor(valueAt(c, c.grade, rows[i]!.s)))
      return { s: rows[i]!.s, half: widths[i]! / 2, kind: KINDS.indexOf(profiles[i]!.kind), lit: lit[i]!, slope: [color.r, color.g, color.b], mouth: mouth[i]!, free: amidst(mouths, rows[i]!.s) ? NO_PAINT : met[i]?.free }
    }
    const ribbon = new Ribbon()
    ribbon.strip(PAD, last, (i) => {
      const w = widths[i]! / 2
      return { a: pos(i, -w, 0), b: pos(i, w, 0), ua: -w, ub: w, n: [0, 1, 0] }
    }, look, PART.top)
    for (const side of [-1, 1]) {
      const w = (i: number) => (side * widths[i]!) / 2
      const out = (i: number): Vec3 => [side * rows[i]!.h[1], 0, side * rows[i]!.h[0]]
      ribbon.strip(PAD, last, (i) => {
        // A bank down to the ground; on a bridge, just the deck's edge
        const deep = bridge[i] ? DECK : drop(i, side) + 1.5
        return { a: pos(i, w(i), 0), b: pos(i, w(i), -deep), ua: 0, ub: deep, n: out(i) }
      }, look, PART.side, (i) => !inside[i])
      const rail = (i: number) => {
        if (inside[i] || bridge[i] || open(i, side) || profiles[i]!.kind === 'path') return false
        for (let k = -3; k <= 3; k++) if (drop(Math.max(0, Math.min(rows.length - 1, i + k)), side) > 1.4) return true
        return false
      }
      ribbon.strip(PAD, last, (i) => ({ a: pos(i, w(i), 0.72), b: pos(i, w(i), 0.4), ua: 0, ub: 0.32, n: out(i) }), look, PART.rail, rail)
    }
    const parts: BridgeParts = { posts: [], piers: [] }
    for (const [a, b] of bridges) {
      const from = Math.max(a, PAD)
      const on = rows.slice(from, Math.min(b, last) + 1).map((r, k) => ({ s: r.s, heading: r.h, half: widths[from + k]! / 2, drop: drop(from + k), at: (x: number, y: number) => pos(from + k, x, y) }))
      buildBridge(ribbon, on, (k) => look(from + k), parts, (k) => mouth[from + k]![0] < 0)
    }

    await breathe()
    if (st.dropped) return
    const group = new Group()
    group.add(new Mesh(ribbon.geometry(), this.material))
    this.addBridge(group, parts)

    // Lamps down the left, where the shader lights the road
    const region = await this.region
    if (st.dropped) return
    const lamps: Matrix4[] = []
    const up = new Vector3(0, 1, 0)
    const stand = (i: number, m: number) => {
      const [x, z] = local(right(i, m))
      return new Matrix4().compose(new Vector3(x, heights[i]!, -z), new Quaternion().setFromAxisAngle(up, Math.atan2(rows[i]!.h[0], rows[i]!.h[1]) * -1), new Vector3(1, 1, 1))
    }
    for (let i = PAD; i < last; i++) {
      if (inside[i] || mouth[i]![0] < 0) continue
      const row = from + i
      if (row % (LAMP_GAP / ROW) !== LAMP_GAP / ROW / 2 || !lit[i]) continue
      const out = -widths[i]! / 2 - (bridge[i] ? 0.15 : 0.35)
      const foot = local(right(i, out))
      if (bridge[i] || (surface(foot).d > 0.15 && (met[i]?.free[0] ?? 9) > 0.6)) lamps.push(stand(i, out))
    }
    for (const [geometry, material, at] of region.lamp === 'lantern' ? [[this.post, this.black, lamps], [this.lantern, this.bulb, lamps]] as const : [[this.pole, this.dark, lamps], [this.head, this.bulb, lamps]] as const) {
      if (!at.length) continue
      const mesh = instanced(geometry, material, at)
      mesh.name = 'outside'
      mesh.castShadow = true
      group.add(mesh)
    }
    for (let a = PAD; a <= last; a++) {
      if (!inside[a]) continue
      let b = a
      while (b < last && inside[b + 1]) b++
      const sections = Array.from({ length: b - a + 1 }, (_, k) => {
        const i = a + k
        return {
          s: rows[i]!.s,
          half: widths[i]! / 2 + 0.9,
          heading: rows[i]!.h,
          at: (x: number, y: number) => pos(i, x, y),
        }
      })
      group.add(buildTunnel(sections, { start: !inside[a - 1] || rows[a]!.s === 0, end: !inside[b + 1] || rows[b]!.s === c.length }, this.tunnel))
      a = b
    }
    group.traverse((o) => (o.frustumCulled = false)) // the shader lifts what's far off

    st.anchor = anchor
    st.heights = heights.slice(PAD, last + 1)
    st.widths = widths.slice(PAD, last + 1)
    st.group = group
    st.surface = surface
    this.group.add(group)
    const verge = rows.map((r, i): VergeRow => ({
      row: from + i, at: spine.at[i]!, heading: r.h, half: spine.half[i]!, kind: KINDS.indexOf(profiles[i]!.kind), height: heights[i]!,
      off: inside[i]! || bridge[i]!, open: [open(i, -1), open(i, 1)], gap: mouth[i]![0],
    }))
    const furnish = () => this.roadside.build(verge, PAD, last, lines, passes, surface, corner, region, look, this.sideMaterials[0]!, local, ([e, n]) => offset(anchor, e, n), () => !!st.dropped)
    this.sideQueue = this.sideQueue.then(async () => {
      const verge = await furnish()
      this.beside(st, verge?.group)
      st.groves = verge?.groves
      const kind = (i: number) => KINDS.indexOf(profiles[i]!.kind)
      const kerbs = verge && {
        corner, kind, passes, span: [PAD, last] as [number, number],
        // As wide as it is further along, and as usual where there's none
        walk: rows.map((_, i): [number, number] => [0, 1].map((k) => {
          if (!verge.town[i] || !kind(i)) return 0
          for (let d = 0; d < 12; d++) for (const j of [i - d, i + d]) if (verge.walk[k]![j]) return verge.walk[k]![j]!
          return kind(i) > 1 ? 2.6 : 1.3
        }) as [number, number]),
      }
      await this.surround(st, lines, nodes, spine, kerbs)
    }).catch((e) => console.warn('Roadside failed to load', e))
  }

  /** The course where it comes by again, outside from..to but no more than `most` along it: the end of a loop at its start, or a second pass */
  private elsewhere(from: number, to: number, near: LngLat[], width: number, local: (p: LngLat) => [number, number], reach = 50, most = Infinity): Line[] {
    const { points, step, length } = this.course
    const at = near.map(local)
    const box = [0, 1].map((k) => [Math.min(...at.map((p) => p[k]!)) - reach, Math.max(...at.map((p) => p[k]!)) + reach] as const)
    const runs: [number, number][][] = []
    let open = false
    points.forEach((p, i) => {
      const [e, n] = local(p)
      const s = i * step
      const off = Math.min(...[0, ...(this.loop ? [-length, length] : [])].map((turn) => Math.max(from - s - turn, s + turn - to)))
      const on = (s < from || s > to) && off < most && e > box[0]![0] && e < box[0]![1] && n > box[1]![0] && n < box[1]![1]
      if (on && !open) runs.push([])
      if (on) runs.at(-1)!.push([e, n])
      open = on
    })
    return runs.filter((r) => r.length > 1).map((r) => makeLine(r, { kind: 'lane', width }))
  }

  private async surround(st: Stretch, lines: Line[], nodes: Node[], spine: Spine, kerbs?: Kerbs) {
    const anchor = st.anchor!
    const side = await buildSideStreets(lines, nodes, spine, kerbs, ([e, n]) => offset(anchor, e, n), () => !!st.dropped)
    if (!side || st.dropped) return
    const around = sideGroup(side, this.sideMaterials)
    this.addBridge(around, side.bridge)
    this.beside(st, around)
  }

  /** Adds what the inside of a tunnel has no need of */
  private beside(st: Stretch, around: Group | undefined) {
    if (!around || !st.group || st.dropped) return
    around.name = 'outside'
    around.traverse((o) => (o.frustumCulled = false))
    st.group.add(around)
  }

  private addBridge(group: Group, { posts, piers }: BridgeParts) {
    for (const [material, at] of [[this.dark, posts], [this.concrete, piers]] as const) {
      if (!at.length) continue
      const mesh = instanced(this.box, material, at)
      mesh.castShadow = mesh.receiveShadow = true
      group.add(mesh)
    }
  }

  /** Whether a road runs here or within `room` metres, so nothing is planted on it */
  covers(p: LngLat, room = 1.5): boolean {
    for (const { surface, anchor } of this.stretches.values()) if (surface && surface(localTo(anchor!)(p)).d < room) return true
    return false
  }

  follow(at: LngLat, altitude: number, camera: [number, number, number], inside: boolean) {
    this.material.uniforms.uCamera!.value.set(...camera)
    this.material.uniforms.uInside!.value = inside ? 1 : 0
    this.tunnel.uniforms.uCamera.value.set(...camera)
    this.group.traverse((o) => {
      if (o.name === 'outside') o.visible = !inside
    })
    const lngM = LAT_M * Math.cos((at[1] * Math.PI) / 180)
    for (const st of this.stretches.values()) {
      if (!st.group) continue
      const p = st.group.position.set((st.anchor![0] - at[0]) * lngM, -altitude, -(st.anchor![1] - at[1]) * LAT_M)
      for (const g of st.groves ?? []) g.view(-p.x, -p.z)
    }
  }

  dispose() {
    this.unlight()
    for (const st of this.stretches.values()) this.drop(st)
    this.stretches.clear()
    for (const o of [this.material.uniforms.uAsphalt!.value, this.material.uniforms.uPaving!.value, this.material, ...this.sideMaterials, this.box, this.concrete, this.pole, this.head, this.post, this.lantern, this.black, this.dark, this.bulb, this.roadside, this.tunnel.inner, this.tunnel.outer, this.tunnel.mark, this.tunnel.mask, this.tunnel.daylight]) o.dispose()
  }
}
