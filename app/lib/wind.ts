// The wind: from one of eight quarters, at one of five strengths, and never quite steady

/** Where it comes from, clockwise from the north */
export const QUARTERS = ['北', '北東', '東', '南東', '南', '南西', '西', '北西'] as const
/** m/s about the rider, on average. 0 is none */
export const FORCES = [
  { label: 'なし', speed: 0 },
  { label: 'そよ風', speed: 2 },
  { label: '弱い風', speed: 4 },
  { label: 'やや強い風', speed: 6 },
  { label: '強い風', speed: 9 },
  { label: '暴風', speed: 12 },
] as const

/** Where the air goes, m/s east and north */
export type Wind = [east: number, north: number]

const wave = (t: number, period: number, phase: number) => Math.sin((t / period + phase) * 2 * Math.PI)
/** Gusts and lulls, 1 on average: periods with no common measure, so they don't seem to repeat */
export const gust = (t: number) => 1 + 0.2 * wave(t, 23.3, 0.1) + 0.14 * wave(t, 9.1, 0.45) + 0.09 * wave(t, 3.7, 0.8)
/** How far it has swung round, radians */
export const swing = (t: number) => 0.2 * wave(t, 41.7, 0.3) + 0.12 * wave(t, 13.9, 0.65)

/** The wind `t` seconds in */
export function windAt(quarter: number, force: number, t: number): Wind {
  const speed = (FORCES[force]?.speed ?? 0) * gust(t)
  const from = (quarter * Math.PI) / 4 + swing(t)
  return [-Math.sin(from) * speed, -Math.cos(from) * speed]
}

/** As the rider feels it: what comes from ahead, and across from the left */
export function felt([e, n]: Wind, [he, hn]: [number, number]): { head: number; cross: number } {
  return { head: -(e * he + n * hn), cross: e * hn - n * he }
}
