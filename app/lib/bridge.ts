// What makes a road a bridge: a kerb, railings, a deck with an underside, and piers down to the ground
import { Matrix4, Quaternion, Vector3 } from 'three'
import { PART, Ribbon, type Look, type Vec3 } from './ribbon'

export const DECK = 0.9
const PIER_GAP = 26
const HEADROOM = 3

export interface Row {
  /** Local position `x` metres right of the middle and `y` up from the road */
  at: (x: number, y: number) => Vec3
  /** East/north */
  heading: [number, number]
  half: number
  s: number
  /** Metres from the road down to the ground */
  drop: number
}
export interface BridgeParts {
  posts: Matrix4[]
  piers: Matrix4[]
}

const UP = new Vector3(0, 1, 0)
const facing = ([e, n]: [number, number]) => new Quaternion().setFromAxisAngle(UP, Math.atan2(-e, n))

/** `rows` run along one bridge; `open` says where its side gives way to a junction */
export function buildBridge(ribbon: Ribbon, rows: Row[], look: (i: number) => Look, parts: BridgeParts, open: (i: number) => boolean) {
  const last = rows.length - 1
  if (last < 1) return
  for (const side of [-1, 1]) {
    const x = (i: number) => side * (rows[i]!.half + 0.12)
    const n = (i: number): Vec3 => [side * rows[i]!.heading[1], 0, side * rows[i]!.heading[0]]
    const closed = (i: number) => !open(i)
    const wall = (low: number, high: number, part: number, out = 0) =>
      ribbon.strip(0, last, (i) => ({ a: rows[i]!.at(x(i) + side * out, high), b: rows[i]!.at(x(i) + side * out, low), ua: 0, ub: high - low, n: n(i) }), look, part, closed)
    const cap = (y: number, wide: number, part: number) =>
      ribbon.strip(0, last, (i) => ({ a: rows[i]!.at(x(i) - wide / 2, y), b: rows[i]!.at(x(i) + wide / 2, y), ua: 0, ub: wide, n: [0, 1, 0] }), look, part, closed)
    for (const out of [-0.12, 0.12]) wall(-0.1, 0.22, PART.side, out)
    cap(0.22, 0.24, PART.side)
    for (const [low, high] of [[0.42, 0.47], [0.66, 0.71]] as const) wall(low, high, PART.rail)
    for (const out of [-0.05, 0.05]) wall(0.98, 1.07, PART.handrail, out)
    cap(1.07, 0.1, PART.handrail)
    for (let i = 0; i <= last; i++) {
      if (open(i)) continue
      parts.posts.push(new Matrix4().compose(new Vector3(...rows[i]!.at(x(i), 0.6)), facing(rows[i]!.heading), new Vector3(0.05, 0.8, 0.07)))
    }
  }
  // Underneath, or the road's paint would show from below
  ribbon.strip(0, last, (i) => ({ a: rows[i]!.at(-rows[i]!.half, -DECK), b: rows[i]!.at(rows[i]!.half, -DECK), ua: 0, ub: rows[i]!.half * 2, n: [0, -1, 0] }), look, PART.side)

  let since = PIER_GAP / 2
  for (let i = 1; i <= last; i++) {
    since += Math.abs(rows[i]!.s - rows[i - 1]!.s)
    const { at, half, heading, drop } = rows[i]!
    if (since < PIER_GAP || drop < HEADROOM) continue
    since = 0
    const q = facing(heading)
    const box = (top: number, low: number, wide: number, deep: number) =>
      parts.piers.push(new Matrix4().compose(new Vector3(...at(0, (top + low) / 2)), q, new Vector3(wide, top - low, deep)))
    box(-DECK, -DECK - 0.9, half * 1.8, 1.5)
    box(-DECK - 0.9, -drop - 2, half * 0.8, 1.1)
  }
}

/** Runs of true, as [from, to] indices: short gaps closed, short runs dropped */
export function runsOf(flags: boolean[], gap: number, least: number): [number, number][] {
  const out: [number, number][] = []
  flags.forEach((on, i) => {
    if (!on) return
    const last = out.at(-1)
    if (last && i - last[1] <= gap + 1) last[1] = i
    else out.push([i, i])
  })
  return out.filter(([a, b]) => b - a + 1 >= least)
}
