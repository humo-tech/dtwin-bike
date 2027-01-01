// Strips along a road, for roadShader
import { BufferGeometry, Float32BufferAttribute } from 'three'

export type Vec3 = [number, number, number]
export const PART = { top: 0, side: 1, rail: 2, handrail: 3, pavement: 4, wall: 5, street: 0.25 }

export interface Edge {
  a: Vec3
  b: Vec3
  /** Metres right of the middle (on a side: down) at a and b */
  ua: number
  ub: number
  n: Vec3
}
export interface Look {
  s: number
  half: number
  kind: number
  lit: number
  slope: Vec3
  mouth: [number, number, number, number]
  /** Metres to the carriageway of another street from the left edge, the middle and the right edge; negative on it */
  free?: Vec3
}

const CLEAR: Vec3 = [9, 9, 9]
export const NO_PAINT: Vec3 = [-1, -1, -1]

export class Ribbon {
  private position: number[] = []
  private normal: number[] = []
  private road: number[] = []
  private kind: number[] = []
  private slope: number[] = []
  private mouth: number[] = []
  private free: number[] = []
  private index: number[] = []

  vertex(p: Vec3, n: Vec3, u: number, look: Look, part: number) {
    this.position.push(...p)
    this.normal.push(...n)
    this.road.push(u, look.s)
    this.kind.push(look.half, look.kind, look.lit, part)
    this.slope.push(...look.slope)
    this.mouth.push(...look.mouth)
    this.free.push(...(look.free ?? CLEAR))
    return this.position.length / 3 - 1
  }

  /** Joins the edges at from..to; `keep` leaves out those on either side of a gap */
  strip(from: number, to: number, edge: (i: number) => Edge, look: (i: number) => Look, part: number, keep: (i: number) => boolean = () => true) {
    let before = false
    for (let i = from; i <= to; i++) {
      const on = keep(i)
      if (on) {
        const { a, b, ua, ub, n } = edge(i)
        const l = look(i)
        this.vertex(a, n, ua, l, part)
        const v = this.vertex(b, n, ub, l, part) + 1
        if (before) this.index.push(v - 4, v - 3, v - 2, v - 3, v - 1, v - 2)
      }
      before = on
    }
  }

  /** A flat piece of asphalt with nothing painted on it */
  asphalt(corners: Vec3[]) {
    // Its grain lies by the compass; and it's so wide that no wheel has left a track
    this.face(corners.map((p) => this.vertex(p, [0, 1, 0], p[0], { s: -p[2], half: 1000, kind: 1, lit: 0, slope: [0.5, 0.5, 0.5], mouth: [60, 1, 0, 0], free: NO_PAINT }, PART.street)))
  }

  /** A flat polygon of vertices already there */
  face(v: number[]) {
    for (let i = 2; i < v.length; i++) this.index.push(v[0]!, v[i - 1]!, v[i]!)
  }

  geometry(): BufferGeometry | undefined {
    if (!this.index.length) return
    const g = new BufferGeometry()
    const set = (name: string, values: number[], size: number) => g.setAttribute(name, new Float32BufferAttribute(values, size))
    set('position', this.position, 3)
    set('normal', this.normal, 3)
    set('aRoad', this.road, 2)
    set('aKind', this.kind, 4)
    set('aSlope', this.slope, 3)
    set('aMouth', this.mouth, 4)
    set('aFree', this.free, 3)
    g.setIndex(this.index)
    return g
  }
}
