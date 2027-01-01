// Where the camera is: how high the rider's eyes are, how far it looks up a slope, and the drone's round of views
export interface View {
  /** Radians round the rider: 0 behind, then over their left, and on round */
  turn: number
  /** Metres from the rider, over the ground and above it */
  back: number
  up: number
  /** Metres ahead of the rider that it looks at */
  ahead: number
}

const ease = (t: number) => t * t * (3 - 2 * t)
const mix = (a: number, b: number, t: number) => a + (b - a) * t

/** The rider's eyes: on the hoods when slow, down on the drops when fast. `v` in m/s */
export const eyesAt = (v: number) => mix(1.5, 1.05, ease(Math.min(1, Math.max(0, (v - 3) / 11))))

/**
 * The road's slope as the view tips with it: as far behind as ahead, like the slope the trainer gives. Looking ahead
 * only, the picture would tip before the legs feel it.
 */
export function slopeAt(height: (s: number) => number | undefined, s: number, length: number, reach = 20): number | undefined {
  // As far either way, near the ends too
  const r = Math.max(2, Math.min(reach, s, length - s))
  const [a, b] = [height(Math.max(0, s - r)), height(Math.min(length, s + r))]
  return a === undefined || b === undefined ? undefined : (b - a) / (Math.min(length, s + r) - Math.max(0, s - r))
}

/** Seconds the drone stays with one view, and takes to get to the next */
export const HOLD = 40
export const MOVE = 9
const TURN = Math.PI * 2
const ROUND: View[] = [
  { turn: 0, back: 90, up: 55, ahead: 25 },
  { turn: 0.27 * TURN, back: 48, up: 34, ahead: 6 },
  { turn: 0.46 * TURN, back: 62, up: 36, ahead: 4 },
  { turn: 0.72 * TURN, back: 56, up: 42, ahead: 6 },
]

/** The drone's view after `t` seconds: once round the rider, and again */
export function droneAt(t: number): View {
  const n = Math.floor(t / (HOLD + MOVE))
  const into = ease(Math.max(0, (t - n * (HOLD + MOVE) - HOLD) / MOVE))
  const [a, b] = [ROUND[n % ROUND.length]!, ROUND[(n + 1) % ROUND.length]!]
  const on = b.turn > a.turn ? b.turn : b.turn + TURN
  return { turn: mix(a.turn, on, into) % TURN, back: mix(a.back, b.back, into), up: mix(a.up, b.up, into), ahead: mix(a.ahead, b.ahead, into) }
}

const ROOM = 4
/** How much nearer and higher the drone must be for no roof to come between: shares of `back` and `up`. `roof` is how high
 * one is above the rider, so many metres towards the drone */
export function clearView({ back, up }: View, roof: (metres: number) => number): { near: number; high: number } {
  for (const near of [1, 0.75, 0.5, 0.3]) {
    for (const high of [1, 1.35]) {
      let clear = true
      for (let m = 4; clear && m <= back * near + 4; m += 4) clear = Math.min(1, m / (back * near)) * up * high > roof(m) + (m < back * near - 4 ? 0 : ROOM)
      if (clear) return { near, high }
    }
  }
  // Nearly straight down: over the road itself nothing stands
  return { near: 0.12, high: 1.35 }
}
