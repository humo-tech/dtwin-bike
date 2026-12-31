// The shapes of the water: areas in small pieces, streams as ribbons, and which way it flows
import earcut from 'earcut'

export type Pt = [number, number]
/** Three vertices to a triangle. `edge` is 1 at the bank and 0 out on the water */
export interface Piece { points: Pt[]; edge: number[] }

/** The part of a ring on one side of a line across an axis */
function half(ring: Pt[], axis: 0 | 1, at: number, way: 1 | -1): Pt[] {
  const within = (p: Pt) => (p[axis] - at) * way >= 0
  return ring.flatMap((p, i) => {
    const a = ring.at(i - 1)!
    if (within(a) === within(p)) return within(p) ? [p] : []
    const t = (at - a[axis]) / (p[axis] - a[axis])
    const m: Pt = [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]
    m[axis] = at
    return within(p) ? [m, p] : [m]
  })
}
const area = (r: Pt[]) => Math.abs(r.reduce((sum, p, i) => sum + r.at(i - 1)![0] * p[1] - p[0] * r.at(i - 1)![1], 0)) / 2

/** An area (its outline, then its holes) within 0..size, in triangles no bigger than `cell` */
export function pieces(rings: Pt[][], size: number, cell: number): Pt[] {
  const out: Pt[] = []
  const box = [[0, 0, 1], [0, size, -1], [1, 0, 1], [1, size, -1]] as const
  const split = (parts: Pt[][], w: number, h: number, x: number, y: number) => {
    const [outline, ...holes] = parts
    if (!outline || outline.length < 3) return
    if (Math.max(w, h) > cell) {
      const axis = w >= h ? 0 : 1
      const at = axis ? y + h / 2 : x + w / 2
      for (const way of [-1, 1] as const) {
        const side = parts.map((r) => half(r, axis, at, way)).filter((r, i) => !i || r.length > 2)
        split(side, axis ? w : w / 2, axis ? h / 2 : h, !axis && way > 0 ? at : x, axis && way > 0 ? at : y)
      }
      return
    }
    // All of it hole
    if (holes.reduce((sum, r) => sum + area(r), 0) > area(outline) * 0.999) return
    const flat = parts.flat()
    const starts = holes.map((_, i) => parts.slice(0, i + 1).reduce((n, r) => n + r.length, 0))
    for (const i of earcut(flat.flat(), starts)) out.push(flat[i]!)
  }
  split(rings.map((r) => box.reduce<Pt[]>((ring, [axis, at, way]) => half(ring, axis, at, way), r)), size, size, 0, 0)
  return out
}

/** A strip along the inside of a ring (outline clockwise as seen, holes the other way), leaving out the tile's own edges */
export function bank(ring: Pt[], size: number, width: number): Piece {
  const out: Piece = { points: [], edge: [] }
  ring.forEach((b, i) => {
    const a = ring.at(i - 1)!
    const outside = [0, 1].some((k) => (a[k]! <= 0 && b[k]! <= 0) || (a[k]! >= size && b[k]! >= size))
    const l = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (outside || !l) return
    const n: Pt = [(-(b[1] - a[1]) / l) * width, ((b[0] - a[0]) / l) * width]
    const [c, d]: Pt[] = [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]]]
    out.points.push(a, b, d!, a, d!, c!)
    out.edge.push(1, 1, 0, 1, 0, 0)
  })
  return out
}

/** A line as a band, with a point at least every `step` */
export function ribbon(line: Pt[], width: number, step: number): Piece {
  const mid: Pt[] = []
  line.forEach((b, i) => {
    const a = line[i - 1]
    if (!a) return void mid.push(b)
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / step)
    for (let k = 1; k <= n; k++) mid.push([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n])
  })
  const sides = mid.map((p, i) => {
    const a = mid[Math.max(0, i - 1)]!
    const b = mid[Math.min(mid.length - 1, i + 1)]!
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1
    const n: Pt = [(-(b[1] - a[1]) / l) * (width / 2), ((b[0] - a[0]) / l) * (width / 2)]
    return [[p[0] - n[0], p[1] - n[1]], p, [p[0] + n[0], p[1] + n[1]]] as [Pt, Pt, Pt]
  })
  const out: Piece = { points: [], edge: [] }
  for (let i = 1; i < sides.length; i++) {
    const [a, b] = [sides[i - 1]!, sides[i]!]
    for (const k of [0, 1] as const) {
      const e = [k ? 0 : 1, k ? 1 : 0] as const
      out.points.push(a[k], a[k + 1]!, b[k + 1]!, a[k], b[k + 1]!, b[k])
      out.edge.push(e[0], e[1], e[1], e[0], e[1], e[0])
    }
  }
  return out
}

/** Which way the water runs at a point: as the lines near by do, nearer ones most. [0, 0] if there are none */
export function flowAt(p: Pt, lines: Pt[][], reach: number): Pt {
  let [x, y] = [0, 0]
  for (const l of lines) {
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1]!, l[i]!]
      const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
      const long = Math.hypot(dx, dy)
      if (!long) continue
      const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / long ** 2))
      const d = Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1])
      if (d > reach) continue
      const w = Math.min(1, long / reach + 0.05) / (d / reach + 0.02) ** 2
      x += (dx / long) * w
      y += (dy / long) * w
    }
  }
  const l = Math.hypot(x, y)
  return l ? [x / l, y / l] : [0, 0]
}
