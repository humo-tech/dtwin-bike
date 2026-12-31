// Which buildings a tile draws, and which parts of them, so that no two faces lie in the same
// place: where they do, the nearer flips from frame to frame, and the building flickers
import { ringArea, type Pt } from './cityMesh'

export interface Building {
  /** In the tile's units; the first is the outline, the rest are holes */
  rings: Pt[][]
  height: number
  base: number
  /** Cut along the tile's edge: the next tile draws the rest */
  cut: boolean
  /** Where its ground is measured, and what its looks go by: the same in either tile */
  key: Pt
}

type Box = [number, number, number, number]
const boxOf = (r: Pt[]): Box => {
  const b: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const [x, z] of r) {
    b[0] = Math.min(b[0], x)
    b[1] = Math.min(b[1], z)
    b[2] = Math.max(b[2], x)
    b[3] = Math.max(b[3], z)
  }
  return b
}

/** The part of a ring within 0..extent */
function clip(ring: Pt[], extent: number): Pt[] {
  let r = ring
  for (const [axis, edge, way] of [[0, 0, 1], [0, extent, -1], [1, 0, 1], [1, extent, -1]] as const) {
    const within = (p: Pt) => (p[axis] - edge) * way >= 0
    r = r.flatMap((p, i) => {
      const a = r.at(i - 1)!
      if (within(a) === within(p)) return within(p) ? [p] : []
      const t = (edge - a[axis]) / (p[axis] - a[axis])
      const at: Pt = [a[0] + (p[0] - a[0]) * t, a[1] + (p[1] - a[1]) * t]
      at[axis] = edge
      return within(p) ? [at, p] : [at]
    })
  }
  return r
}

/**
 * A tile's share of a building that may cross its edge. Tiles overlap by a buffer: what fits in
 * it is whole in both, and goes to the one with its middle; anything bigger is cut at the edge.
 * Both tiles can tell which it is from what they have.
 */
export function share(rings: Pt[][], extent: number, buffer: number): Omit<Building, 'height' | 'base'> | undefined {
  const [x0, z0, x1, z1] = boxOf(rings[0]!)
  const mid: Pt = [(x0 + x1) / 2, (z0 + z1) / 2]
  const crossing = [[-x0, x1], [x1 - extent, extent - x0], [-z0, z1], [z1 - extent, extent - z0]].filter(([out, within]) => out! > 0 && within! > 0)
  if (!crossing.some(([out, within]) => Math.max(out!, within!) >= buffer - 1)) {
    return mid[0] >= 0 && mid[1] >= 0 && mid[0] < extent && mid[1] < extent ? { rings, cut: false, key: mid } : undefined
  }
  const parts = rings.map((r) => clip(r, extent)).filter((r) => r.length > 2 && Math.abs(ringArea(r)) > 1)
  if (!parts.length || ringArea(parts[0]!) <= 0) return
  const onEdge = parts[0]!.filter((p) => p[0] === 0 || p[1] === 0 || p[0] === extent || p[1] === extent)
  const key = onEdge.sort((a, b) => a[0] + a[1] - b[0] - b[1])[0]
  return key && { rings: parts, cut: true, key }
}

export function contains(ring: Pt[], p: Pt, slack: number): boolean {
  let hit = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i]!
    const b = ring[j]!
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / (dx * dx + dz * dz || 1)))
    if (Math.hypot(a[0] + dx * t - p[0], a[1] + dz * t - p[1]) <= slack) return true
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < (dx * (p[1] - a[1])) / dz + a[0]) hit = !hit
  }
  return hit
}

const CELL = 128
const SLACK = 2

/**
 * Sorts out buildings drawn inside others, as OpenStreetMap has them where a house is mapped
 * twice, or in parts: what's hidden goes, and what rises out of another starts at its roof.
 */
export function settle(all: Building[]): Building[] {
  const boxes = new Map(all.map((b) => [b, boxOf(b.rings[0]!)]))
  const area = new Map(all.map((b) => [b, Math.abs(ringArea(b.rings[0]!))]))
  const grid = new Map<string, Building[]>()
  const out: Building[] = []
  // Bigger first, and the taller of two alike: whatever holds a building is in place before it
  for (const b of [...all].sort((p, q) => (Math.abs(area.get(p)! - area.get(q)!) > 0.04 * area.get(p)! ? area.get(q)! - area.get(p)! : q.height - p.height))) {
    const [x0, z0, x1, z1] = boxes.get(b)!
    const near = grid.get(`${Math.floor((x0 + x1) / 2 / CELL)}/${Math.floor((z0 + z1) / 2 / CELL)}`) ?? []
    let { base, key } = b
    let hidden = false
    for (const o of near) {
      const [u0, w0, u1, w1] = boxes.get(o)!
      if (x0 < u0 - SLACK || z0 < w0 - SLACK || x1 > u1 + SLACK || z1 > w1 + SLACK) continue
      if (b.height <= o.base || base >= o.height) continue // one above the other
      if (!b.rings[0]!.every((p) => contains(o.rings[0]!, p, SLACK))) continue
      // Standing in its courtyard?
      if (o.rings.slice(1).some((hole) => b.rings[0]!.every((p) => contains(hole, p, SLACK)))) continue
      if (base < o.base) continue
      if (b.height <= o.height + 0.3) {
        hidden = true
        break
      }
      base = o.height
      key = o.key
    }
    if (hidden) continue
    const kept = { ...b, base, key }
    boxes.set(kept, boxes.get(b)!)
    out.push(kept)
    for (let x = Math.floor(x0 / CELL); x <= Math.floor(x1 / CELL); x++) {
      for (let z = Math.floor(z0 / CELL); z <= Math.floor(z1 / CELL); z++) {
        const cell = `${x}/${z}`
        if (!grid.get(cell)?.push(kept)) grid.set(cell, [kept])
      }
    }
  }
  return out
}
