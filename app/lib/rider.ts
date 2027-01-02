// The rider's body: bones that follow the pedals, and a skin over them with the muscles' shapes. Numbers only, no meshes.
// Metres; forward is -z, up is y, right is x
import { Color, Quaternion, Euler, Vector3 } from 'three'

const v = (x: number, y: number, z: number) => new Vector3(x, y, z)
const smooth = (t: number) => {
  const k = Math.max(0, Math.min(1, t))
  return k * k * (3 - 2 * k)
}
const bell = (x: number) => Math.exp(-x * x)

/** Where the cranks turn, and how long they are */
export const CRANK = { y: 0.28, z: 0.08, long: 0.17 }
export const THIGH = 0.43
export const SHANK = 0.42
export const UPPER = 0.256
export const FORE = 0.211

export interface Bone { rest: Vector3; at: Vector3; turn: Quaternion }
export interface Chain { top: Vector3; joint: Vector3; end: Vector3 }
export interface Leg extends Chain {
  side: number
  pedal: Vector3
  /** The foot's, toes up */
  tilt: number
  /** 0 to 1: how hard it pushes down; the calf comes a little later */
  push: number
  calf: number
}
export interface Arm extends Chain { side: number }
export interface Bones {
  pelvis: Bone
  chest: Bone
  legs: Leg[]
  arms: Arm[]
  /** Left and right shoulder blade: -1 drawn back to the spine, 1 slid forward round the ribs */
  blades: number[]
  /** How far each shoulder is from where the ribs alone would have it */
  shrug: Vector3[]
}

/** Carried along by a bone */
export const carry = ({ rest, at, turn }: Bone, p: Vector3) => p.clone().sub(rest).applyQuaternion(turn).add(at)

/** Two links from `top` to `end`, their joint on the side of `pole` */
export function bend(top: Vector3, end: Vector3, upper: number, lower: number, pole: Vector3): Chain {
  const way = end.clone().sub(top)
  const d = Math.min(way.length(), upper + lower - 1e-4)
  way.normalize()
  const along = (upper ** 2 - lower ** 2 + d ** 2) / (2 * d)
  const out = Math.sqrt(Math.max(0, upper ** 2 - along ** 2))
  const side = pole.clone().addScaledVector(way, -pole.dot(way)).normalize()
  return { top, end, joint: top.clone().addScaledVector(way, along).addScaledVector(side, out) }
}

/** `crank` in radians, the left pedal on top at 0; `effort` from 0 to 1 is for the muscles, `sway` for how much the body moves along */
export function bonesAt(crank: number, effort: number, sway: number): Bones {
  const much = 0.2 + 1.3 * sway
  const right = crank + Math.PI
  // The hip sinks with the leg that pushes, and goes forward with the one that comes over the top; the ribs answer
  const sink = Math.sin(right - 0.5) * much
  const ahead = Math.cos(right) * much
  const pelvis: Bone = { rest: v(0, 1.04, 0.265), at: v(0.006 * sink, 1.04, 0.265), turn: new Quaternion().setFromEuler(new Euler(0, 0.06 * ahead, -0.055 * sink)) }
  const chest: Bone = { rest: v(0, 1.25, -0.05), at: v(0.004 * sink, 1.25 + 0.003 * Math.cos(2 * right), -0.05), turn: new Quaternion().setFromEuler(new Euler(0, 0.05 * Math.sin(right) * much, 0.035 * sink)) }
  const sides = [-1, 1]
  const legs = sides.map((side): Leg => {
    const a = side > 0 ? right : crank
    const pedal = v(side * 0.105, CRANK.y + Math.cos(a) * CRANK.long, CRANK.z - Math.sin(a) * CRANK.long)
    // Toes down on the way up
    const tilt = -0.18 + 0.22 * Math.sin(a)
    const ankle = pedal.clone().add(v(0, 0.105 - tilt * 0.12, 0.085))
    const hip = carry(pelvis, v(side * 0.085, 1, 0.245))
    return { side, pedal, tilt, push: Math.max(0, Math.sin(a + 0.2)) * (0.5 + 0.5 * effort), calf: Math.max(0, Math.sin(a - 0.6)) * (0.5 + 0.5 * effort), ...bend(hip, ankle, THIGH, SHANK, v(0, 0.3, -1)) }
  })
  // The arm pulls while the leg of its own side comes up: blade and shoulder go back, and the elbow with them
  const blades = sides.map((side) => 0.5 * Math.sin(side > 0 ? right : crank) * Math.min(1, much))
  const shrug = blades.map((b, i) => v(sides[i]! * 0.004 * b, -0.005 * b, -0.014 * b))
  const arms = sides.map((side, i): Arm => ({
    side,
    ...bend(carry(chest, v(side * 0.16, 1.285, -0.19)).add(shrug[i]!), v(side * 0.198, 0.995, -0.525), UPPER, FORE, v(side * (0.75 + 0.2 * blades[i]!), -0.6, 0.35 - 0.4 * blades[i]!)),
  }))
  return { pelvis, chest, legs, arms, blades, shrug }
}

/** A swelling of the skin: `s` metres down the limb, `t` round it (0 outward, a quarter turn to the joint's outer side) */
interface Muscle {
  s: number
  t: number
  /** How far it reaches up, down and round */
  up: number
  down: number
  round: number
  high: number
  /** How much higher when at work, and which work */
  more?: number
  by?: 'push' | 'calf' | 'bent'
}
/** Metres down, half the width, half the depth */
type Girth = [number, number, number]
interface Build { upper: number; lower: number; girth: Girth[]; muscles: Muscle[]; colour: (s: number) => string }

const Q = Math.PI / 2
const TEAL = '#35f0d8'
const PINK = '#ff4f8b'
const NIGHT = '#1a1e3a'
const WHITE = '#f4f3ff'
const SKIN = '#edb38c'

export const LEG: Build = {
  upper: THIGH, lower: SHANK,
  girth: [[-0.06, 0.04, 0.04], [-0.03, 0.078, 0.08], [0.03, 0.09, 0.094], [0.1, 0.09, 0.094], [0.2, 0.08, 0.084], [0.3, 0.063, 0.066], [0.38, 0.051, 0.053], [0.43, 0.049, 0.051], [0.48, 0.045, 0.045], [0.55, 0.044, 0.043], [0.62, 0.039, 0.039], [0.69, 0.031, 0.033], [0.76, 0.026, 0.03], [0.82, 0.027, 0.033], [0.86, 0.029, 0.035]],
  muscles: [
    { s: 0.2, t: Q, up: 0.14, down: 0.13, round: 0.8, high: 0.006, more: 0.003, by: 'push' },
    { s: 0.24, t: 0.4, up: 0.14, down: 0.1, round: 0.7, high: 0.005, more: 0.003, by: 'push' },
    // The drop over the knee, on its inner side
    { s: 0.34, t: Math.PI - 0.65, up: 0.08, down: 0.05, round: 0.65, high: 0.006, more: 0.003, by: 'push' },
    { s: 0.2, t: -Q, up: 0.12, down: 0.14, round: 0.9, high: 0.007, more: 0.003, by: 'calf' },
    { s: 0.43, t: Q, up: 0.04, down: 0.035, round: 0.65, high: 0.004, more: 0.012, by: 'bent' },
    // The calf: a round belly with two heads on it, the inner one lower and fuller, with a shallow furrow between them
    { s: 0.55, t: -Q, up: 0.075, down: 0.08, round: 0.95, high: 0.007, more: 0.002, by: 'calf' },
    { s: 0.565, t: -Q - 0.62, up: 0.065, down: 0.042, round: 0.52, high: 0.017, more: 0.006, by: 'calf' },
    { s: 0.54, t: -Q + 0.62, up: 0.06, down: 0.038, round: 0.48, high: 0.014, more: 0.005, by: 'calf' },
    { s: 0.58, t: -Q, up: 0.05, down: 0.05, round: 0.2, high: -0.005, more: -0.003, by: 'calf' },
    { s: 0.55, t: Q - 0.6, up: 0.07, down: 0.11, round: 0.5, high: 0.003 },
    { s: 0.83, t: 0, up: 0.014, down: 0.014, round: 0.4, high: 0.006 },
    { s: 0.825, t: Math.PI, up: 0.014, down: 0.014, round: 0.4, high: 0.007 },
  ],
  colour: (s) => (s < 0.262 ? NIGHT : s < 0.28 ? TEAL : s < 0.735 ? SKIN : s < 0.745 ? PINK : WHITE),
}
export const ARM: Build = {
  upper: UPPER, lower: FORE,
  girth: [[-0.06, 0.022, 0.022], [-0.045, 0.045, 0.045], [-0.015, 0.06, 0.058], [0.04, 0.059, 0.057], [0.1, 0.047, 0.048], [0.2, 0.039, 0.041], [0.256, 0.034, 0.036], [0.3, 0.037, 0.035], [0.36, 0.031, 0.029], [0.43, 0.024, 0.021], [0.475, 0.025, 0.02]],
  muscles: [
    { s: 0.03, t: 0, up: 0.05, down: 0.07, round: 0.9, high: 0.009 },
    { s: 0.13, t: -Q, up: 0.06, down: 0.05, round: 0.6, high: 0.008, more: 0.005, by: 'push' },
    { s: 0.12, t: Q, up: 0.06, down: 0.05, round: 0.6, high: 0.009 },
    { s: 0.256, t: Q, up: 0.018, down: 0.018, round: 0.5, high: 0.005 },
    { s: 0.305, t: 0.2, up: 0.03, down: 0.06, round: 0.6, high: 0.008 },
    { s: 0.31, t: Math.PI, up: 0.03, down: 0.05, round: 0.6, high: 0.006 },
  ],
  colour: (s) => (s < 0.168 ? PINK : s < 0.185 ? WHITE : SKIN),
}

/** A skin: rings of `SIDES` points each. `place` writes where they are now */
export interface Skin<T> { rings: number; colors: Float32Array; place: (now: T, out: Float32Array) => void }
export const SIDES = 32
const COS = Array.from({ length: SIDES }, (_, k) => Math.cos((k / SIDES) * Math.PI * 2))
const SIN = Array.from({ length: SIDES }, (_, k) => Math.sin((k / SIDES) * Math.PI * 2))

const mixed = (table: number[][], s: number): number[] => {
  let i = 1
  while (i < table.length - 1 && table[i]![0]! < s) i++
  const [a, b] = [table[i - 1]!, table[i]!]
  const long = b[0]! - a[0]!
  const t = Math.max(0, Math.min(1, (s - a[0]!) / long))
  // A curve through them all, as steep at each as from the one before it to the one after
  const steep = (j: number, k: number) => {
    const [p, q] = [table[Math.max(0, j - 1)]!, table[Math.min(table.length - 1, j + 1)]!]
    return ((q[k]! - p[k]!) / (q[0]! - p[0]!)) * long
  }
  return a.map((x, k) => {
    const y = b[k]!
    const [m, n] = [steep(i - 1, k), steep(i, k)]
    return x + m * t + (3 * (y - x) - 2 * m - n) * t * t + (2 * (x - y) + m + n) * t ** 3
  })
}
const turned = (a: number) => Math.atan2(Math.sin(a), Math.cos(a))

/** Colours each ring, darker in the furrows, which a soft light alone wouldn't show: by `depth` at most */
function shaded(rings: number, high: (ring: number, k: number) => number, colour: (ring: number) => string, depth = 0.45): Float32Array {
  const out = new Float32Array(rings * SIDES * 3)
  const c = new Color()
  for (let i = 0; i < rings; i++) {
    for (let k = 0; k < SIDES; k++) {
      const at = (di: number, dk: number) => high(Math.max(0, Math.min(rings - 1, i + di)), (k + dk + SIDES) % SIDES)
      const round = (at(-3, 0) + at(3, 0) + at(0, -3) + at(0, 3)) / 4
      c.set(colour(i)).multiplyScalar(Math.max(1 - depth, Math.min(1 + depth / 4, 1 + (at(0, 0) - round) * 167 * depth)))
      c.toArray(out, (i * SIDES + k) * 3)
    }
  }
  return out
}

/** Ring places from a to b, and two close together wherever the colour changes, for a sharp edge */
function stations(a: number, b: number, step: number, colour: (s: number) => string): number[] {
  const out: number[] = []
  const n = Math.round((b - a) / step)
  for (let i = 0; i <= n; i++) {
    const s = a + ((b - a) * i) / n
    const last = out.at(-1)
    if (last !== undefined && colour(last) !== colour(s)) {
      let [p, q] = [last, s]
      while (q - p > 0.0008) colour((p + q) / 2) === colour(last) ? (p = (p + q) / 2) : (q = (p + q) / 2)
      if (p - last > 0.001) out.push(p)
      if (s - q > 0.001) out.push(q)
    }
    out.push(s)
  }
  return out
}

/** The way each point of a skin faces; `flip` for one wound the other way round */
export function facing(at: Float32Array, rings: number, flip: boolean, out: Float32Array) {
  const sign = flip ? -1 : 1
  for (let i = 0; i < rings; i++) {
    const [up, down] = [Math.max(0, i - 1) * SIDES, Math.min(rings - 1, i + 1) * SIDES]
    for (let k = 0; k < SIDES; k++) {
      const [a, b] = [(up + k) * 3, (down + k) * 3]
      const [c, d] = [(i * SIDES + ((k + SIDES - 1) % SIDES)) * 3, (i * SIDES + ((k + 1) % SIDES)) * 3]
      const [ax, ay, az] = [at[b]! - at[a]!, at[b + 1]! - at[a + 1]!, at[b + 2]! - at[a + 2]!]
      const [rx, ry, rz] = [at[d]! - at[c]!, at[d + 1]! - at[c + 1]!, at[d + 2]! - at[c + 2]!]
      const [x, y, z] = [ay * rz - az * ry, az * rx - ax * rz, ax * ry - ay * rx]
      const l = (Math.sqrt(x * x + y * y + z * z) || 1) * sign
      const o = (i * SIDES + k) * 3
      out[o] = x / l
      out[o + 1] = y / l
      out[o + 2] = z / l
    }
  }
}

/** How far before and after the joint the limb starts to curve */
const CURVE = 0.055

export function limbSkin({ upper, lower, girth, muscles, colour }: Build): Skin<{ chain: Chain; side: number; push?: number; calf?: number }> {
  const marks = stations(girth[0]![0], girth.at(-1)![0], 0.0125, colour)
  const shape = marks.map((s) => mixed(girth, s))
  const M = muscles.length
  const reach = Float32Array.from(marks.flatMap((s) => Array.from({ length: SIDES }, (_, k) => muscles.map((m) => bell((s - m.s) / (s < m.s ? m.up : m.down)) * bell(turned((k / SIDES) * Math.PI * 2 - m.t) / m.round))).flat()))
  const rest = (i: number, k: number) => muscles.reduce((sum, m, n) => sum + reach[(i * SIDES + k) * M + n]! * (m.high + (m.more ?? 0) / 2), 0)
  const [at, along, front, across] = [v(0, 0, 0), v(0, 0, 0), v(0, 0, 0), v(0, 0, 0)]
  return {
    rings: marks.length,
    colors: shaded(marks.length, rest, (i) => colour(marks[i]!), 0.38),
    place({ chain: { top, joint, end }, side, push = 0, calf = 0 }, out) {
      const a = joint.clone().sub(top).normalize()
      const b = end.clone().sub(joint).normalize()
      // Square to the plane it bends in, and always outward
      const axle = a.clone().cross(b).normalize()
      if (axle.x * side < 0) axle.negate()
      const turn = Math.acos(Math.max(-1, Math.min(1, a.dot(b))))
      const work = { push, calf, bent: turn / 2 }
      const high = muscles.map((m) => m.high + (m.more ?? 0) * (m.by ? work[m.by] : 0))
      const outer = a.clone().sub(b).normalize()
      marks.forEach((s, i) => {
        const u = (s - upper + CURVE) / (2 * CURVE)
        if (u <= 0) {
          at.copy(top).addScaledVector(a, s)
          along.copy(a)
        } else if (u >= 1) {
          at.copy(joint).addScaledVector(b, s - upper)
          along.copy(b)
        } else {
          at.copy(joint).addScaledVector(a, -CURVE * (1 - u) ** 2).addScaledVector(b, CURVE * u * u)
          along.copy(a).multiplyScalar(1 - u).addScaledVector(b, u).normalize()
        }
        across.copy(axle)
        front.copy(along).cross(across).normalize()
        if (front.dot(outer) < 0) front.negate()
        const [, w, d] = shape[i]! as Girth
        for (let k = 0; k < SIDES; k++) {
          const p = i * SIDES + k
          let h = 0
          for (let n = 0; n < M; n++) h += reach[p * M + n]! * high[n]!
          const x = COS[k]! * (w + h)
          const y = SIN[k]! * (d + h)
          const o = p * 3
          out[o] = at.x + across.x * x + front.x * y
          out[o + 1] = at.y + across.y * x + front.y * y
          out[o + 2] = at.z + across.z * x + front.z * y
        }
      })
    },
  }
}

/** The trunk at rest, from the saddle to the collar: metres along, up, back, half the width, half the depth */
const TRUNK: number[][] = [
  [0.965, 0.345, 0.03, 0.02], [0.985, 0.335, 0.115, 0.07], [1.02, 0.295, 0.15, 0.104], [1.055, 0.25, 0.155, 0.112], [1.1, 0.2, 0.14, 0.108], [1.15, 0.135, 0.131, 0.1],
  [1.205, 0.05, 0.14, 0.102], [1.255, -0.045, 0.158, 0.108], [1.292, -0.13, 0.168, 0.11], [1.315, -0.2, 0.15, 0.098], [1.335, -0.25, 0.105, 0.078], [1.352, -0.28, 0.06, 0.06],
]
const LONG = TRUNK.map((_, i) => TRUNK.slice(1, i + 1).reduce((sum, r, k) => sum + Math.hypot(r[0]! - TRUNK[k]![0]!, r[1]! - TRUNK[k]![1]!), 0))
const TABLE = TRUNK.map((r, i) => [LONG[i]!, ...r])
const trunkColour = (s: number) => {
  const z = mixed(TABLE, s)[2]!
  return z > 0.18 ? NIGHT : z > 0.155 ? TEAL : z > -0.065 ? PINK : z > -0.115 ? WHITE : z > -0.262 ? PINK : NIGHT
}
/** Where along the trunk the blades lie, and the shoulders */
const BLADE = 0.475
const SHOULDER = 0.575

export function trunkSkin(): Skin<Bones> {
  const marks = stations(0, LONG.at(-1)!, 0.0125, trunkColour)
  const points = marks.flatMap((s, i) => {
    const [, y, z, w, d] = mixed(TABLE, s) as [number, number, number, number, number]
    const [p, q] = [mixed(TABLE, marks[Math.max(0, i - 1)]!), mixed(TABLE, marks[Math.min(marks.length - 1, i + 1)]!)]
    const l = Math.hypot(q[1]! - p[1]!, q[2]! - p[2]!) || 1
    const [ty, tz] = [(q[1]! - p[1]!) / l, (q[2]! - p[2]!) / l]
    return Array.from({ length: SIDES }, (_, k) => {
      const t = (k / SIDES) * Math.PI * 2
      const [c, n] = [Math.cos(t), Math.sin(t)]
      // Flatter than round across the back
      const x = Math.sign(c) * Math.abs(c) ** 0.85 * w
      const back = Math.max(0, n)
      const side = x < 0 ? 0 : 1
      // The furrow down the spine with a cord on either side of it, and the flanks
      const still = back * (-0.011 * bell(x / 0.017) * smooth((s - 0.1) / 0.08) * smooth((0.6 - s) / 0.1) + 0.006 * bell((Math.abs(x) - 0.038) / 0.022) * bell((s - 0.26) / 0.13)) + 0.007 * bell((Math.abs(x) - w) / 0.05) * bell((s - 0.4) / 0.09) - 0.03 * back * bell(x / 0.02) * smooth((0.17 - s) / 0.08)
      return {
        s, x, side, back,
        y: y - tz * n * d, z: z + ty * n * d,
        out: [c, -tz * n, ty * n] as const,
        still,
        seat: back * bell((Math.abs(x) - 0.075) / 0.055) * bell((s - 0.08) / 0.075),
        chest: smooth((s - 0.14) / 0.3),
        shoulder: smooth((Math.abs(x) - 0.05) / 0.09) * bell((s - SHOULDER) / 0.1),
      }
    })
  })
  type Point = (typeof points)[number]
  /** A blade: a plate with a sharp inner edge, which lifts off the ribs as it's drawn back */
  const plate = (p: Point, slide: number) => {
    // Its inner edge slants outward up to the shoulder
    const x = Math.abs(p.x) - 0.064 - 0.02 * slide - (p.s - BLADE) * 0.25
    const s = p.s - BLADE - 0.012 * slide
    return p.back * (0.026 - 0.009 * slide) * bell(x / (x < 0 ? 0.017 : 0.05)) * bell(s / (s < 0 ? 0.05 : 0.06))
  }
  const rest = (i: number, k: number) => {
    const p = points[i * SIDES + k]!
    return p.still + 0.02 * p.seat + plate(p, 0)
  }
  return {
    rings: marks.length,
    colors: shaded(marks.length, rest, (i) => trunkColour(marks[i]!)),
    place({ pelvis, chest, legs, blades, shrug }, out) {
      const [a, b] = [v(0, 0, 0), v(0, 0, 0)]
      points.forEach((p, i) => {
        const h = p.still + p.seat * (0.017 + 0.014 * legs[p.side]!.push) + plate(p, blades[p.side]!)
        a.set(p.x + p.out[0] * h, p.y + p.out[1] * h, p.z + p.out[2] * h)
        b.copy(a).sub(chest.rest).applyQuaternion(chest.turn).add(chest.at)
        a.sub(pelvis.rest).applyQuaternion(pelvis.turn).add(pelvis.at).lerp(b, p.chest).addScaledVector(shrug[p.side]!, p.shoulder)
        a.toArray(out, i * 3)
      })
    },
  }
}
