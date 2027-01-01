// Building footprints (OpenMapTiles' building layer) into walls and roofs. Local metres: x east,
// y up, z south — the tile's own axes.
import earcut from 'earcut'

export type Pt = [x: number, z: number]
export type V3 = [number, number, number]
export interface Footprint {
  /** Outer ring clockwise seen from above (as MVT has it), holes the other way; none closed */
  rings: Pt[][]
  height: number
  base: number
  /** 0..1, steady for a building */
  seed: number
  /** Ground under the middle, and at its lowest corner */
  ground: number
  low: number
  /** Which edges are where the tile cut the building, not walls */
  isCut?: (a: Pt, b: Pt) => boolean
}

// As in cityShader's STYLE, which needs a browser
const HOUSE = 0, BLOCK = 1, TOWER = 2, ROOF = 3, TILED = 4, BEACON = 5

export const ringArea = (r: Pt[]) => {
  let a = 0
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += r[j]![0] * r[i]![1] - r[i]![0] * r[j]![1]
  return a / 2
}

/** Without the points that sit on a straight edge */
export function corners(r: Pt[]): Pt[] {
  return r.filter((p, i) => {
    const a = r.at(i - 1)!
    const b = r[(i + 1) % r.length]!
    const cross = (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0])
    return Math.abs(cross) > 0.08 * Math.hypot(p[0] - a[0], p[1] - a[1]) * Math.hypot(b[0] - p[0], b[1] - p[1])
  })
}

const convex = (r: Pt[]) =>
  r.every((p, i) => {
    const a = r.at(i - 1)!
    const b = r[(i + 1) % r.length]!
    return (p[0] - a[0]) * (b[1] - p[1]) - (p[1] - a[1]) * (b[0] - p[0]) > 0
  })

/** A house, a block or a tower */
export const kindOf = (f: Footprint): number => (f.height < 10.5 && Math.abs(ringArea(f.rings[0]!)) < 260 && f.base === 0 ? HOUSE : f.height >= 45 ? TOWER : BLOCK)

/** Whether a roof can slope, and where it ends: a little past the walls. `c` are the corners */
export function eaves(f: Footprint, c: Pt[]): Pt[] | undefined {
  const outer = f.rings[0]!
  if (kindOf(f) !== HOUSE || f.rings.length > 1 || c.length < 4 || !convex(c)) return
  if (f.isCut && outer.some((a, i) => f.isCut!(a, outer[(i + 1) % outer.length]!))) return
  const mid = middle(c)
  return c.map((p): Pt => {
    const l = Math.hypot(p[0] - mid[0], p[1] - mid[1]) || 1
    return [p[0] + ((p[0] - mid[0]) / l) * 0.55, p[1] + ((p[1] - mid[1]) / l) * 0.55]
  })
}
const middle = (c: Pt[]): Pt => [c.reduce((s, p) => s + p[0], 0) / c.length, c.reduce((s, p) => s + p[1], 0) / c.length]

const within = (r: Pt[], [x, z]: Pt) => {
  let hit = false
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = [r[i]!, r[j]!]
    if (a[1] > z !== b[1] > z && x < ((b[0] - a[0]) * (z - a[1])) / (b[1] - a[1]) + a[0]) hit = !hit
  }
  return hit
}

export class CityMesh {
  /** How far the walls go up past a flat roof */
  static readonly PARAPET = 0.9
  position: number[] = []
  normal: number[] = []
  wall: number[] = []
  info: number[] = []

  private tri(pts: [number, number, number][], uv: [number, number][], info: [number, number, number, number], n?: [number, number, number]) {
    if (!n) {
      const [a, b, c] = pts as unknown as [number[], number[], number[]]
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!] as const
      const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!] as const
      n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
      const l = Math.hypot(...n) || 1
      const up = n[1] < 0 ? -1 : 1 // only roofs ask: they face the sky
      n = [(n[0] / l) * up, (n[1] / l) * up, (n[2] / l) * up]
    }
    for (let i = 0; i < 3; i++) {
      this.position.push(...pts[i]!)
      this.normal.push(...n)
      this.wall.push(...uv[i]!)
      this.info.push(...info)
    }
  }

  quad(p: V3[], uv: Pt[], info: [number, number, number, number], n: V3) {
    for (const t of [[0, 1, 2], [0, 2, 3]]) this.tri(t.map((i) => p[i]!), t.map((i) => uv[i]!), info, n)
  }

  private wallQuad(a: Pt, b: Pt, y0: number, y1: number, ground: number, height: number, seed: number, style: number) {
    const dx = b[0] - a[0]
    const dz = b[1] - a[1]
    const len = Math.hypot(dx, dz)
    if (len < 0.05) return
    const n: [number, number, number] = [dz / len, 0, -dx / len]
    // Seen from outside, a is on the right
    const info: [number, number, number, number] = [len, height, seed, style]
    const A0: [number, number, number] = [a[0], y0, a[1]]
    const A1: [number, number, number] = [a[0], y1, a[1]]
    const B0: [number, number, number] = [b[0], y0, b[1]]
    const B1: [number, number, number] = [b[0], y1, b[1]]
    const v0 = y0 - ground
    const v1 = y1 - ground
    this.tri([A0, B0, B1], [[len, v0], [0, v0], [0, v1]], info, n)
    this.tri([A0, B1, A1], [[len, v0], [0, v1], [len, v1]], info, n)
  }

  private box(x: number, z: number, y: number, w: number, h: number, seed: number, style: number) {
    const r: Pt[] = [[x - w, z - w], [x + w, z - w], [x + w, z + w], [x - w, z + w]]
    r.forEach((p, i) => this.wallQuad(p, r[(i + 1) % 4]!, y, y + h, y, h, seed, style))
    this.flat([r], y + h, seed, style)
  }

  private flat(rings: Pt[][], y: number, seed: number, style: number) {
    const pts = rings.flat()
    const holes: number[] = []
    let n = 0
    for (const r of rings.slice(0, -1)) holes.push((n += r.length))
    const idx = earcut(pts.flat(), holes)
    for (let i = 0; i < idx.length; i += 3) {
      const t = [0, 1, 2].map((k) => pts[idx[i + k]!]!)
      this.tri(t.map((p) => [p[0], y, p[1]]), t.map((p) => [p[0], p[1]]), [1, 1, seed, style], [0, 1, 0])
    }
  }

  /** A slope of tiles from the eave a–b up to the ridge */
  private slope(a: Pt, b: Pt, ridge: Pt[], y: number, rise: number, seed: number) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const ex = (b[0] - a[0]) / len
    const ez = (b[1] - a[1]) / len
    const uv = (p: Pt, up: number): [number, number] => {
      const px = p[0] - a[0]
      const pz = p[1] - a[1]
      return [px * ex + pz * ez, Math.hypot(px * -ez + pz * ex, up)]
    }
    const info: [number, number, number, number] = [len, 1, seed, TILED]
    const at = (p: Pt, h: number): [number, number, number] => [p[0], y + h, p[1]]
    const [r0, r1] = ridge as [Pt, Pt | undefined]
    this.tri([at(a, 0), at(b, 0), at(r0, rise)], [uv(a, 0), uv(b, 0), uv(r0, rise)], info)
    if (r1) this.tri([at(a, 0), at(r0, rise), at(r1, rise)], [uv(a, 0), uv(r0, rise), uv(r1, rise)], info)
  }

  add(f: Footprint) {
    const outer = f.rings[0]!
    const area = Math.abs(ringArea(outer))
    if (outer.length < 3 || area < 4) return
    const style = kindOf(f)
    const house = style === HOUSE
    const c = corners(outer)
    const e = eaves(f, c)
    const top = f.ground + f.height
    const bottom = f.base > 0 ? f.ground + f.base : Math.min(f.low, f.ground) - 3
    for (const r of f.rings) {
      const c = corners(r)
      c.forEach((a, i) => {
        const b = c[(i + 1) % c.length]!
        if (!f.isCut?.(a, b)) this.wallQuad(a, b, bottom, e || f.height <= 3 ? top : top + CityMesh.PARAPET, f.ground, f.height, f.seed, style)
      })
    }

    const mid = middle(c)
    if (e) {
      const side = (i: number) => Math.hypot(c[(i + 1) % c.length]![0] - c[i]![0], c[(i + 1) % c.length]![1] - c[i]![1])
      if (c.length === 4) {
        const k = side(0) + side(2) >= side(1) + side(3) ? 0 : 1 // the long sides are k and k + 2
        const p = [0, 1, 2, 3].map((i) => e[(i + k) % 4]!) as [Pt, Pt, Pt, Pt]
        const half = (a: Pt, b: Pt): Pt => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
        const r0 = half(p[3], p[0])
        const r1 = half(p[1], p[2])
        const rise = Math.min(2.8, Math.min(side(0), side(1)) * 0.32)
        this.slope(p[0], p[1], [r1, r0], top, rise, f.seed)
        this.slope(p[2], p[3], [r0, r1], top, rise, f.seed)
        for (const [a, b, r] of [[p[1], p[2], r1], [p[3], p[0], r0]] as const) {
          const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
          this.tri([[a[0], top, a[1]], [b[0], top, b[1]], [r[0], top + rise, r[1]]], [[0, 0], [0, 0], [0, 0]], [1, 1, f.seed, ROOF], [(b[1] - a[1]) / len, 0, -(b[0] - a[0]) / len])
        }
      } else {
        const rise = Math.min(2.4, Math.sqrt(area) * 0.24)
        e.forEach((a, i) => this.slope(a, e[(i + 1) % e.length]!, [mid], top, rise, f.seed))
      }
      return
    }

    this.flat(f.rings, top, f.seed, ROOF)
    // Something on the roof: the stairs' way out, a water tank, machines
    if (!house && area > 90 && within(outer, mid)) {
      const size = Math.min(3.5, Math.sqrt(area) * 0.14)
      this.box(mid[0], mid[1], top, size, 2.4 + f.seed * 0.9, f.seed, ROOF)
      const way = Math.floor(f.seed * 7919)
      for (const [k, half, h] of [[way, size * 0.55, 1.7], [way + 2, size * 0.4, 1.3]] as const) {
        const to = c[k % c.length]!
        const at: Pt = [mid[0] + (to[0] - mid[0]) * 0.55, mid[1] + (to[1] - mid[1]) * 0.55]
        const clear = [[-1, -1], [1, -1], [1, 1], [-1, 1]].every(([x, z]) => within(outer, [at[0] + x! * half, at[1] + z! * half]))
        if (clear && (k === way || area > 220)) this.box(at[0], at[1], top, half, h, f.seed, ROOF)
      }
    }
    // Red lights on whatever aircraft should miss (in Japan, from 60 m)
    if (f.height >= 60) {
      const step = Math.max(1, Math.floor(c.length / 4))
      for (let i = 0; i < c.length && i < step * 4; i += step) this.box(c[i]![0], c[i]![1], top, 0.55, 1.1, f.seed, BEACON)
    }
  }
}
