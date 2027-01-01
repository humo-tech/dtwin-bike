// What stands out from a building's walls: eaves, balconies, signs, awnings, the edge of a roof. Only for the buildings
// near the rider, and on the walls that `cityShader.ts` paints, whose choices are made again here
import { CityMesh, corners, eaves, kindOf, type Footprint, type Pt, type V3 } from './cityMesh'

/** What a piece is made of, for the shader: the building's own wall, concrete, something dark, cloth, the shop's sign */
export const STUFF = { wall: 0, concrete: 1, dark: 2, cloth: 3, sign: 4 } as const

/** As `hash` in the shader, which has less precision: at the limits the two may differ, and nothing worse */
export function shaderHash(x: number, y: number): number {
  const fract = (v: number) => v - Math.floor(v)
  const q = [x, y, x].map((v) => fract(v * 0.1031)) as V3
  const d = q[0] * (q[1] + 33.33) + q[1] * (q[2] + 33.33) + q[2] * (q[0] + 33.33)
  return fract((q[0] + d + q[1] + d) * (q[2] + d))
}

/** Metres up from the ground, and out from the wall, of what's above a shop */
const SIGN = { low: 2.4, high: 3.05, out: 0.16 }
const AWNING = { low: 2.02, high: 2.4, out: 0.95 }
const BALCONY = { out: 0.38, rail: 0.95 }
const TRIM = 6

/** Adds them to `out`. `from` is the rider: walls that face away, or are far off, are left plain */
export function dress(out: CityMesh, f: Footprint, from: Pt, far = 80) {
  const c = corners(f.rings[0]!)
  if (c.length < 3) return
  const kind = kindOf(f)
  const seed = Math.floor(f.seed * 997 + 0.5)
  const [r2, r3] = [shaderHash(seed, 9.1), shaderHash(seed, 23.4)]
  const top = f.ground + f.height
  const piece = (pts: V3[], uv: Pt[], stuff: number, n: V3) => out.quad(pts, uv, [stuff, kind, f.seed, TRIM], n)

  const roof = eaves(f, c)
  if (roof) {
    // The underside of the eaves, dark, and the board along their edge
    c.forEach((a, i) => {
      const j = (i + 1) % c.length
      const [b, ea, eb] = [c[j]!, roof[i]!, roof[j]!]
      const len = Math.hypot(eb[0] - ea[0], eb[1] - ea[1]) || 1
      const n: V3 = [(eb[1] - ea[1]) / len, 0, -(eb[0] - ea[0]) / len]
      const y = top - 0.16
      piece([[a[0], y, a[1]], [b[0], y, b[1]], [eb[0], y, eb[1]], [ea[0], y, ea[1]]], [[0, 0], [len, 0], [len, 1], [0, 1]], STUFF.dark, [0, -1, 0])
      piece([[ea[0], y, ea[1]], [eb[0], y, eb[1]], [eb[0], top + 0.03, eb[1]], [ea[0], top + 0.03, ea[1]]], [[0, 0], [len, 0], [len, 1], [0, 1]], STUFF.concrete, n)
    })
  }

  c.forEach((a, i) => {
    const b = c[(i + 1) % c.length]!
    if (f.isCut?.(a, b)) return
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]]
    const len = Math.hypot(dx, dz)
    if (len < 1.2) return
    const n: V3 = [dz / len, 0, -dx / len]
    /** `x` metres along from b, as the shader has it, and `o` out from the wall */
    const at = (x: number, y: number, o: number): V3 => [b[0] - (dx / len) * x + n[0] * o, y, b[1] - (dz / len) * x + n[2] * o]
    /** A beam along the wall, without its back */
    const beam = (x0: number, x1: number, y0: number, y1: number, o: number, stuff: number) => {
      piece([at(x0, y0, o), at(x1, y0, o), at(x1, y1, o), at(x0, y1, o)], [[x0, 0], [x1, 0], [x1, 1], [x0, 1]], stuff, n)
      piece([at(x0, y1, 0), at(x1, y1, 0), at(x1, y1, o), at(x0, y1, o)], [[x0, 1], [x1, 1], [x1, 1], [x0, 1]], stuff === STUFF.sign ? STUFF.dark : stuff, [0, 1, 0])
      piece([at(x0, y0, 0), at(x1, y0, 0), at(x1, y0, o), at(x0, y0, o)], [[x0, 0], [x1, 0], [x1, 0], [x0, 0]], STUFF.dark, [0, -1, 0])
      for (const [x, way] of [[x0, 1], [x1, -1]] as const) {
        piece([at(x, y0, 0), at(x, y0, o), at(x, y1, o), at(x, y1, 0)], [[x, 0], [x, 0], [x, 1], [x, 1]], stuff === STUFF.sign ? STUFF.dark : stuff, [(dx / len) * way, 0, (dz / len) * way])
      }
    }
    // The top of the wall round a flat roof, as thick as it would be
    if (!roof && f.height > 3) {
      const [y, w] = [top + CityMesh.PARAPET, 0.28]
      piece([at(0, y, 0.05), at(len, y, 0.05), at(len, y, -w), at(0, y, -w)], [[0, 1], [len, 1], [len, 1], [0, 1]], STUFF.concrete, [0, 1, 0])
      piece([at(0, y - 0.16, 0.05), at(len, y - 0.16, 0.05), at(len, y, 0.05), at(0, y, 0.05)], [[0, 0], [len, 0], [len, 1], [0, 1]], STUFF.concrete, n)
      piece([at(0, top, -w), at(len, top, -w), at(len, y, -w), at(0, y, -w)], [[0, 0], [len, 0], [len, 1], [0, 1]], STUFF.concrete, [-n[0], 0, -n[2]])
    }
    // The rest is for whoever rides by
    const [mx, mz] = [(a[0] + b[0]) / 2 - from[0], (a[1] + b[1]) / 2 - from[1]]
    if (Math.hypot(mx, mz) - len / 2 > far || mx * n[0] + mz * n[2] > 0 || f.base > 0) return
    const g = f.ground
    if (kind === 0) {
      // A little roof over the front door
      if (len > 4) beam(len / 2 - 0.85, len / 2 + 0.85, g + 2.3, g + 2.4, 0.75, STUFF.concrete)
      return
    }
    if (kind !== 1) return
    const shops = r2 < 0.75 && len > 3.5
    if (shops) {
      beam(0.2, len - 0.2, g + SIGN.low, g + SIGN.high, SIGN.out, STUFF.sign)
      if (r3 > 0.45) {
        const { low, high, out: o } = AWNING
        const [x0, x1] = [0.25, len - 0.25]
        const slant = Math.hypot(o, high - low)
        piece([at(x0, g + high, SIGN.out), at(x1, g + high, SIGN.out), at(x1, g + low, o), at(x0, g + low, o)], [[x0, 1], [x1, 1], [x1, 0], [x0, 0]], STUFF.cloth, [(n[0] * (high - low)) / slant, o / slant, (n[2] * (high - low)) / slant])
        piece([at(x0, g + low, o), at(x1, g + low, o), at(x1, g + low - 0.2, o), at(x0, g + low - 0.2, o)], [[x0, 0], [x1, 0], [x1, -1], [x0, -1]], STUFF.cloth, n)
      }
    }
    const floors = Math.max(1, Math.floor(f.height / 3.2 + 0.3))
    const storey = f.height / floors
    // Clear of the upright sign by the corner
    const start = shops && f.height > 8.5 && len > 5 ? 1.85 : 0
    for (let k = 1; k < floors; k++) {
      const y = g + k * storey
      // Flats have balconies, the others a ledge at every floor
      if (r3 >= 0.5 && len > 4) beam(start || 0.3, len - 0.3, y - 0.12, y + BALCONY.rail * 0.8, BALCONY.out, STUFF.wall)
      else if (k === 1 || r3 < 0.25) beam(start, len, y - 0.06, y + 0.1, 0.1, STUFF.concrete)
    }
  })
}
