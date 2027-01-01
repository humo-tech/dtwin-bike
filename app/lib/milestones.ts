// Balloons over the road at every kilometre ridden: a bunch on either side, an arch at every
// fifth, and at every tenth a golden one with hot-air balloons and confetti
import { BufferGeometry, CanvasTexture, Color, DoubleSide, Float32BufferAttribute, Group, InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Quaternion, SphereGeometry, SRGBColorSpace, Vector3, CylinderGeometry, BoxGeometry } from 'three'
import type { Course } from './course'
import type { LngLat } from './geo'
import { pathAt, pathHeading } from './roadPath'
import type { Road } from './road'

const LAT_M = 111_195
const AHEAD = 450
const BEHIND = 60
const CONFETTI = 260
const COLORS = ['#ff4f8b', '#35f0d8', '#ffc247', '#8f7bff', '#ff8a4c']
const GOLD = ['#ffd76a', '#fff3cf', '#ffb52e']

export type Tier = 1 | 2 | 3
export const tierOf = (km: number): Tier => (km % 10 === 0 ? 3 : km % 5 === 0 ? 2 : 1)

/** The kilometres round here, by distance ridden, and where on the course each one falls */
export function marksNear(odo: number, s: number, length: number, loop: boolean, inTunnel: (s: number) => boolean = () => false): { km: number; s: number }[] {
  const out: { km: number; s: number }[] = []
  for (let km = Math.max(1, Math.ceil((odo - BEHIND) / 1000)); km * 1000 <= odo + AHEAD; km++) {
    let at = s + km * 1000 - odo
    if (loop) at = ((at % length) + length) % length
    if (at >= 0 && at <= length && !inTunnel(at)) out.push({ km, s: at })
  }
  return out
}

interface Balloon { p: Vector3; r: number; color: string; /** Flies off as you pass, at this many m/s */ rise: number }
interface Mark {
  km: number
  group: Group
  at: LngLat
  height: number
  mesh: InstancedMesh
  balloons: Balloon[]
  confetti?: { mesh: InstancedMesh; bits: { p: Vector3; v: Vector3; axis: Vector3; spin: number }[] }
  strings?: LineSegments
  floats: Group[]
  /** When it went off, in seconds */
  gone?: number
  drop: () => void
}

function sign(km: number, tier: Tier): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 160
  const g = canvas.getContext('2d')!
  g.fillStyle = tier === 3 ? '#ffc93c' : tier === 2 ? '#ff4f8b' : '#14122e'
  g.fillRect(0, 0, 512, 160)
  g.strokeStyle = tier === 1 ? '#35f0d8' : '#fff'
  g.lineWidth = 10
  g.strokeRect(9, 9, 494, 142)
  g.fillStyle = tier === 3 ? '#2a1640' : '#fff'
  g.font = '800 112px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(`${km} km`, 256, 86)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  return t
}

export class Milestones {
  readonly group = new Group()
  private marks = new Map<number, Mark>()
  private ball = new SphereGeometry(1, 16, 12).scale(1, 1.18, 1)
  private skin = new MeshStandardMaterial({ roughness: 0.28 })
  private string = new LineBasicMaterial({ color: '#cfc8f5', transparent: true, opacity: 0.6 })
  private dark = new MeshStandardMaterial({ color: '#4b4870', roughness: 0.6 })
  private paper = new MeshBasicMaterial({ side: DoubleSide })
  private flake = new PlaneGeometry(0.16, 0.1)

  constructor(private course: Course, private loop: boolean, private calm: boolean) {
    // Each glows a little in its own colour, or the dusk greys them
    this.skin.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += vColor.rgb * 0.4;')
    }
  }

  /** `now` in seconds */
  update(odo: number, s: number, road: Road, now: number) {
    const c = this.course
    const wanted = marksNear(odo, s, c.length, this.loop, (at) => !!c.tunnels?.some(([a, b]) => at > a - 15 && at < b + 15))
    for (const w of wanted) {
      if (this.marks.has(w.km)) continue
      const height = road.heightAt(w.s)
      const width = road.widthAt(w.s)
      if (height !== undefined && width !== undefined) this.marks.set(w.km, this.build(w.km, w.s, height, width))
    }
    for (const [km, m] of this.marks) {
      if (!wanted.some((w) => w.km === km)) {
        this.group.remove(m.group)
        m.drop()
        this.marks.delete(km)
        continue
      }
      // Just before the rider gets there, so the chase camera sees it
      if (m.gone === undefined && odo > km * 1000 - (tierOf(km) === 3 ? 28 : 16)) m.gone = now
      this.animate(m, now)
    }
  }

  private animate(m: Mark, now: number) {
    const t = m.gone === undefined ? 0 : now - m.gone
    const matrix = new Matrix4()
    const q = new Quaternion()
    m.balloons.forEach((b, i) => {
      const sway = Math.sin(now * 1.3 + i) * 0.05
      const up = b.rise * t
      matrix.compose(new Vector3(b.p.x + sway + Math.sin(t * 0.9 + i) * up * 0.12, b.p.y + up, b.p.z + up * 0.1), q, new Vector3(b.r, b.r, b.r))
      m.mesh.setMatrixAt(i, matrix)
    })
    m.mesh.instanceMatrix.needsUpdate = true
    if (m.strings) m.strings.visible = !t
    m.floats.forEach((f, i) => (f.position.y = f.userData.y + Math.sin(now * 0.4 + i * 2) * 1.2))
    if (!m.confetti) return
    m.confetti.mesh.visible = t > 0 && t < 9
    if (!m.confetti.mesh.visible) return
    m.confetti.bits.forEach((b, i) => {
      // Shot out, stopped by the air, then fluttering down
      const flown = (1 - Math.exp(-1.6 * t)) / 1.6
      const y = b.p.y + b.v.y * flown - 1.3 * Math.max(0, t - 0.5)
      q.setFromAxisAngle(b.axis, b.spin * t)
      matrix.compose(new Vector3(b.p.x + b.v.x * flown + Math.sin(t * 2 + i) * 0.3, y, b.p.z + b.v.z * flown), q, new Vector3().setScalar(y > 0.05 ? 1 : 0))
      m.confetti!.mesh.setMatrixAt(i, matrix)
    })
    m.confetti.mesh.instanceMatrix.needsUpdate = true
  }

  private build(km: number, s: number, height: number, width: number): Mark {
    const tier = tierOf(km)
    const group = new Group()
    const balloons: Balloon[] = []
    const strings: number[] = []
    const own: { dispose: () => void }[] = []
    const side = width / 2 + (tier === 1 ? 0.9 : 1.6)
    const palette = tier === 3 ? GOLD : COLORS
    const add = (x: number, y: number, z: number, r: number, i: number, rise = 0) => balloons.push({ p: new Vector3(x, y, z), r, color: palette[i % palette.length]!, rise })
    const mesh = <T extends BufferGeometry>(g: T, m: MeshStandardMaterial | MeshBasicMaterial, x: number, y: number, z = 0) => {
      const o = new Mesh(g, m)
      own.push(g)
      o.position.set(x, y, z)
      o.frustumCulled = false
      group.add(o)
      return o
    }

    const texture = sign(km, tier)
    const face = new MeshBasicMaterial({ map: texture })
    own.push(texture, face)
    const board = (w: number, x: number, y: number) => {
      mesh(new BoxGeometry(w + 0.12, w * 0.3125 + 0.12, 0.1), this.dark, x, y, -0.06)
      mesh(new PlaneGeometry(w, w * 0.3125), face, x, y, 0.01)
    }

    if (tier === 1) {
      for (const way of [-1, 1]) {
        for (let i = 0; i < 9; i++) {
          const a = i * 2.4
          const r = 0.12 + 0.2 * Math.sqrt(i)
          const p = [way * side + Math.cos(a) * r, 2.1 + (i % 3) * 0.42 - r * 0.3, Math.sin(a) * r] as const
          add(...p, 0.34, i, 2 + (i % 4) * 0.5)
          strings.push(way * side, 0.1, 0, p[0], p[1] - 0.4, p[2])
        }
      }
      mesh(new CylinderGeometry(0.04, 0.05, 1.5, 6), this.dark, side + 1.3, 0.75)
      board(1.7, side + 1.3, 1.5)
    } else {
      // Four balloons to a ring, each ring turned from the last, along half an ellipse
      const arch = (top: number, out: number, z: number, r: number) => {
        const turn = Math.PI / Math.round((Math.PI * Math.sqrt((out * out + top * top) / 2)) / (r * 1.45))
        let k = 0
        for (let a = 0; a <= Math.PI + 0.001; a += turn, k++) {
          for (let j = 0; j < 4; j++) {
            const b = (j * Math.PI) / 2 + (k % 2) * (Math.PI / 4)
            const d = Math.cos(b) * r * 0.95
            add(Math.cos(a) * (out + d), Math.max(r, Math.sin(a) * (top + d)), z + Math.sin(b) * r * 0.95, r, j + Math.floor(k / 2), (k * 4 + j) % 7 === 0 ? 1.8 + (k % 3) * 0.6 : 0)
          }
        }
      }
      if (tier === 2) {
        arch(6.4, side, 0, 0.36)
        board(4.2, 0, 7.7)
      } else {
        arch(7.6, side + 0.4, 0, 0.44)
        arch(8.8, side + 1.6, -2.2, 0.44)
        board(6, 0, 9.3)
      }
    }

    const instanced = new InstancedMesh(this.ball, this.skin, balloons.length)
    const color = new Color()
    balloons.forEach((b, i) => instanced.setColorAt(i, color.set(b.color)))
    instanced.frustumCulled = false
    group.add(instanced)
    own.push(instanced)
    let held: LineSegments | undefined
    if (strings.length) {
      const g = new BufferGeometry().setAttribute('position', new Float32BufferAttribute(strings, 3))
      held = new LineSegments(g, this.string)
      held.frustumCulled = false
      group.add(held)
      own.push(g)
    }

    const floats = tier === 3 ? [[-22, 17, -45], [26, 21, -80], [-38, 27, -130], [60, 24, -150]].map(([x, y, z], i) => this.hotAir(i, x!, y!, z!, own)) : []
    for (const f of floats) group.add(f)

    let confetti: Mark['confetti']
    if (tier === 3 && !this.calm) {
      const m = new InstancedMesh(this.flake, this.paper, CONFETTI)
      m.frustumCulled = false
      m.visible = false
      const any = (a: number, b: number) => a + Math.random() * (b - a)
      const bits = Array.from({ length: CONFETTI }, (_, i) => {
        const way = i % 2 ? 1 : -1
        m.setColorAt(i, color.set([...COLORS, ...GOLD][i % 8]!))
        return { p: new Vector3(way * side, 2.5, 0), v: new Vector3(-way * any(1, 9), any(5, 13), any(-8, 8)), axis: new Vector3(any(-1, 1), any(-1, 1), any(-1, 1)).normalize(), spin: any(4, 11) }
      })
      group.add(m)
      own.push(m)
      confetti = { mesh: m, bits }
    }

    const h = pathHeading(this.course, s)
    group.rotation.y = Math.atan2(-h[0], h[1])
    group.traverse((o) => (o.castShadow = o instanceof Mesh && !(o as InstancedMesh).isInstancedMesh))
    this.group.add(group)
    return { km, group, at: pathAt(this.course, s), height, mesh: instanced, balloons, confetti, strings: held, floats, drop: () => own.forEach((o) => o.dispose()) }
  }

  private hotAir(i: number, x: number, y: number, z: number, own: { dispose: () => void }[]): Group {
    const g = new Group()
    const skin = new MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#ff9d5c', emissiveIntensity: 0.16 })
    // Round above, drawn in to the burner below; in gores of two colours
    const envelope = new SphereGeometry(5, 24, 16).toNonIndexed()
    const p = envelope.attributes.position!
    const colors: number[] = []
    const two = [new Color(COLORS[i % COLORS.length]!), new Color('#fff3e0')]
    for (let v = 0; v < p.count; v += 3) {
      const mid = Math.atan2(p.getZ(v) + p.getZ(v + 1) + p.getZ(v + 2), p.getX(v) + p.getX(v + 1) + p.getX(v + 2))
      const c = two[Math.floor(((mid + Math.PI) / (Math.PI * 2)) * 12 + 0.001) % 2]!
      for (let k = 0; k < 3; k++) colors.push(c.r, c.g, c.b)
    }
    for (let v = 0; v < p.count; v++) {
      const down = Math.max(0, -p.getY(v) / 5)
      p.setXYZ(v, p.getX(v) * (1 - down * 0.25), p.getY(v) * (1 + down * 0.35), p.getZ(v) * (1 - down * 0.25))
    }
    envelope.setAttribute('color', new Float32BufferAttribute(colors, 3))
    envelope.computeVertexNormals()
    const basket = new BoxGeometry(1.5, 1.1, 1.5)
    own.push(skin, envelope, basket)
    for (const [geometry, material, at] of [[envelope, skin, 0], [basket, this.dark, -9.2]] as const) {
      const m = new Mesh(geometry, material)
      m.position.y = at
      m.frustumCulled = false
      g.add(m)
    }
    const ropes = new BufferGeometry().setAttribute('position', new Float32BufferAttribute([-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [a * 0.7, -8.7, b * 0.7, a * 1.1, -6.2, b * 1.1])), 3))
    own.push(ropes)
    const lines = new LineSegments(ropes, this.string)
    lines.frustumCulled = false
    g.add(lines)
    g.position.set(x, y, z)
    g.userData.y = y
    return g
  }

  follow(at: LngLat, altitude: number) {
    const lngM = LAT_M * Math.cos((at[1] * Math.PI) / 180)
    for (const m of this.marks.values()) m.group.position.set((m.at[0] - at[0]) * lngM, m.height - altitude, -(m.at[1] - at[1]) * LAT_M)
  }

  dispose() {
    for (const m of this.marks.values()) m.drop()
    this.marks.clear()
    this.group.clear()
    for (const o of [this.ball, this.skin, this.string, this.dark, this.paper, this.flake]) o.dispose()
  }
}
