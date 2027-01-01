// Signs at the corners: a yellow diamond some way before, arrow boards round the outside of the bend. In Britain a
// red triangle, and the boards black
import { BoxGeometry, CanvasTexture, CircleGeometry, CylinderGeometry, DoubleSide, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace } from 'three'
import type { BufferGeometry, Material } from 'three'
import type { City } from './city'
import type { Course } from './course'
import type { LngLat } from './geo'
import { between, onLight } from './light'
import { pathAt, pathHeading } from './roadPath'
import type { Region } from './region'
import type { Road } from './road'
import { findTurns, warnAt } from './turns'

const LAT_M = 111_195
const AHEAD = 260
const BEHIND = 50
/** Metres from the edge of the road, which `Road.covers` leaves free from 1.5 on */
const CLEAR = 1.8
/** Boards round a bend are this far apart */
const APART = 9
/** A turn of more degrees than this is drawn as a hairpin */
const HAIRPIN = 130

interface Post {
  s: number
  /** Index of its turn */
  turn: number
  /** 1 if the turn goes left, -1 right */
  way: number
  /** Given for the sign before a turn: how far to go, and whether it's a hairpin */
  metres?: number
  hairpin: boolean
}
interface Placed { group: Group; at: LngLat; height: number }

/** Every sign of the course, in order */
export function postsOf(c: Course): Post[] {
  const inTunnel = (s: number) => !!c.tunnels?.some(([a, b]) => s > a - 10 && s < b + 10)
  const turns = findTurns(c)
  return turns.flatMap((t, turn) => {
    const way = Math.sign(t.angle)
    const hairpin = Math.abs(t.angle) > HAIRPIN
    const warn = warnAt(turns, turn)
    const out: Post[] = warn ? [{ ...warn, turn, way, hairpin }] : []
    const gaps = Math.max(0, Math.round((t.to - t.from) / APART) - 1)
    for (let i = 0; i <= gaps; i++) out.push({ s: gaps ? t.from + ((i + 0.5) / (gaps + 1)) * (t.to - t.from) : (t.from + t.to) / 2, turn, way, hairpin })
    return out.filter((p) => !inTunnel(p.s))
  })
}

function drawn(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  draw(canvas.getContext('2d')!)
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 8
  return t
}

const YELLOW = '#ffcf1a'
const BLACK = '#17151c'

/** Drawn for a left turn; mirrored for a right one */
const mirrored = (g: CanvasRenderingContext2D, way: number, size: number) => {
  if (way > 0) return
  g.translate(size, 0)
  g.scale(-1, 1)
}

const chevron = (way: number, british: boolean) => drawn(256, 256, (g) => {
  mirrored(g, way, 256)
  g.fillStyle = british ? BLACK : YELLOW
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = british ? '#fff' : BLACK
  g.beginPath()
  for (const [x, y] of [[150, 22], [222, 22], [118, 128], [222, 234], [150, 234], [46, 128]] as const) g.lineTo(x, y)
  g.fill()
})

/** A square that hangs on its corner, so the arrow is turned back by an eighth */
const diamond = (way: number, hairpin: boolean) => drawn(256, 256, (g) => {
  g.fillStyle = YELLOW
  g.fillRect(0, 0, 256, 256)
  g.strokeStyle = BLACK
  g.lineWidth = 9
  g.strokeRect(12, 12, 232, 232)
  g.translate(128, 128)
  g.rotate(Math.PI / 4)
  g.translate(-128, -128)
  arrow(g, way, hairpin)
})

/** On a board with three corners, its middle the canvas's */
const triangle = (way: number, hairpin: boolean) => drawn(256, 256, (g) => {
  g.fillStyle = '#c8102e'
  g.fillRect(0, 0, 256, 256)
  g.fillStyle = '#fff'
  g.beginPath()
  for (const [x, y] of [[128, 42], [53, 171], [203, 171]] as const) g.lineTo(x, y)
  g.fill()
  g.translate(128, 128)
  g.scale(0.5, 0.5)
  g.translate(-128, -128)
  g.strokeStyle = BLACK
  arrow(g, way, hairpin)
})

function arrow(g: CanvasRenderingContext2D, way: number, hairpin: boolean) {
  mirrored(g, way, 256)
  g.lineWidth = 27
  g.beginPath()
  if (hairpin) {
    g.moveTo(172, 206)
    g.lineTo(172, 104)
    g.arc(132, 104, 40, 0, Math.PI, true)
    g.lineTo(92, 150)
  } else {
    g.moveTo(164, 206)
    g.lineTo(164, 124)
    g.quadraticCurveTo(164, 100, 140, 100)
    g.lineTo(96, 100)
  }
  g.stroke()
  g.fillStyle = BLACK
  g.beginPath()
  for (const [x, y] of hairpin ? [[56, 146], [128, 146], [92, 196]] : [[100, 62], [100, 138], [46, 100]]) g.lineTo(x!, y!)
  g.fill()
}

const plate = (text: string) => drawn(256, 96, (g) => {
  g.fillStyle = '#fff'
  g.fillRect(0, 0, 256, 96)
  g.strokeStyle = g.fillStyle = BLACK
  g.lineWidth = 6
  g.strokeRect(7, 7, 242, 82)
  g.font = '700 66px system-ui, sans-serif'
  g.textAlign = 'center'
  g.textBaseline = 'middle'
  g.fillText(text, 128, 51, 224)
})

export class CornerSigns {
  readonly group = new Group()
  private posts: Post[]
  /** Those standing; undefined where there was no room */
  private placed = new Map<Post, Placed | undefined>()
  private faces = new Map<string, MeshBasicMaterial>()
  private metal = new MeshStandardMaterial({ color: '#8f93a3', roughness: 0.5 })
  private back = new MeshStandardMaterial({ color: '#8f93a3', roughness: 0.5, side: DoubleSide })
  private pole = new CylinderGeometry(0.045, 0.045, 5.6, 6)
  private board = new PlaneGeometry(1.15, 1.15)
  private backing = new BoxGeometry(1.2, 1.2, 0.05)
  private three = new CircleGeometry(0.78, 3, Math.PI / 2)
  private small = new PlaneGeometry(0.95, 0.356)
  private smallBacking = new BoxGeometry(0.99, 0.396, 0.05)
  private bright = 1
  private unlight: () => void

  /** Not known at once, and nothing is put up before */
  private british?: boolean

  constructor(private course: Course, private loop: boolean, region: Promise<Region>) {
    this.posts = postsOf(course)
    // The first lettering makes the browser find its font, which mid-ride would hold up a frame
    void region.then(({ signs }) => {
      this.british = signs === 'british'
      for (const { metres } of this.posts) if (metres) this.plate(metres)
    })
    // They throw lamplight back, so at night they stay easy to read
    this.unlight = onLight((l) => {
      this.bright = between(l, [0.88, 1, 0.62])
      for (const m of this.faces.values()) m.color.setScalar(this.bright)
    })
  }

  private plate(metres: number) {
    return this.face(`p${metres}`, () => plate(this.british ? `${Math.round((metres * 1.094) / 10) * 10} yds` : `${metres} m`))
  }

  update(s: number, road: Road, city: City) {
    if (this.british === undefined) return
    const { length } = this.course
    for (const post of this.posts) {
      let ahead = post.s - s
      if (this.loop) ahead = ((((ahead + BEHIND) % length) + length) % length) - BEHIND
      const near = ahead > -BEHIND && ahead < AHEAD
      if (near && !this.placed.has(post)) {
        const height = road.heightAt(post.s)
        const width = road.widthAt(post.s)
        const known = city.covers(pathAt(this.course, post.s)) !== undefined
        if (known && height !== undefined && width !== undefined) this.placed.set(post, this.place(post, height, width, road, city))
      } else if (!near && this.placed.has(post)) {
        const old = this.placed.get(post)
        if (old) this.group.remove(old.group)
        this.placed.delete(post)
      }
    }
  }

  private place(post: Post, height: number, width: number, road: Road, city: City): Placed | undefined {
    const c = this.course
    const p = pathAt(c, post.s)
    const [e, n] = pathHeading(c, post.s)
    // Before a turn on the left, where one rides; at it on the outside
    const side = post.metres ? 1 : -post.way
    const lngM = LAT_M * Math.cos((p[1] * Math.PI) / 180)
    const spot = (out: number): LngLat => [p[0] + (-n * side * out) / lngM, p[1] + (e * side * out) / LAT_M]
    // With a street in the way, on to its far corner
    let out = width / 2 + CLEAR
    const most = post.metres ? out + 2 : out + 16
    while (out <= most && road.covers(spot(out), 0.3)) out += 0.5
    if (out > most) return
    // Between the street and a house front there may be less room than one would like
    const back = [0, 0.7, 1.3].find((b) => !city.covers(spot(out - b)))
    if (back === undefined) return
    const at = spot(out - back)
    for (const [other, there] of this.placed) {
      if (there && other.turn === post.turn && Math.hypot((there.at[0] - at[0]) * lngM, (there.at[1] - at[1]) * LAT_M) < 4) return
    }

    const group = new Group()
    const add = (g: BufferGeometry, m: Material, y: number, z: number, turn = 0) => {
      const o = new Mesh(g, m)
      o.position.set(0, y, z)
      o.rotation.z = turn
      o.frustumCulled = false
      o.castShadow = true
      group.add(o)
    }
    add(this.pole, this.metal, post.metres ? 0.1 : -0.6, -0.07)
    if (post.metres) {
      const { metres, way, hairpin } = post
      if (this.british) {
        add(this.three, this.back, 2.6, -0.03)
        add(this.three, this.face(`t${way}${hairpin}`, () => triangle(way, hairpin)), 2.6, 0.005)
      } else {
        add(this.backing, this.metal, 2.75, -0.03, Math.PI / 4)
        add(this.board, this.face(`d${way}${hairpin}`, () => diamond(way, hairpin)), 2.75, 0.005, Math.PI / 4)
      }
      add(this.smallBacking, this.metal, 1.68, -0.03)
      add(this.small, this.plate(metres), 1.68, 0.005)
    } else {
      add(this.backing, this.metal, 1.75, -0.03)
      add(this.board, this.face(`c${post.way}`, () => chevron(post.way, !!this.british)), 1.75, 0.005)
    }

    // Towards whoever comes along the road
    const eye = pathAt(c, Math.max(0, post.s - 25))
    group.rotation.y = Math.atan2((eye[0] - at[0]) * lngM, -(eye[1] - at[1]) * LAT_M)
    this.group.add(group)
    return { group, at, height }
  }

  private face(key: string, draw: () => CanvasTexture): MeshBasicMaterial {
    let m = this.faces.get(key)
    if (!m) {
      m = new MeshBasicMaterial({ map: draw() })
      m.color.setScalar(this.bright)
      this.faces.set(key, m)
    }
    return m
  }

  follow(at: LngLat, altitude: number) {
    const lngM = LAT_M * Math.cos((at[1] * Math.PI) / 180)
    for (const p of this.placed.values()) p?.group.position.set((p.at[0] - at[0]) * lngM, p.height - altitude, -(p.at[1] - at[1]) * LAT_M)
  }

  dispose() {
    this.unlight()
    this.group.clear()
    this.placed.clear()
    for (const m of this.faces.values()) {
      m.map?.dispose()
      m.dispose()
    }
    for (const o of [this.metal, this.pole, this.board, this.three, this.back, this.backing, this.small, this.smallBacking]) o.dispose()
  }
}
