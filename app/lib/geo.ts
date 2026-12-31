export type LngLat = [number, number]

const RAD = Math.PI / 180
const EARTH = 6371008.8

/** Metres between two points (haversine) */
export function distance(a: LngLat, b: LngLat): number {
  const dLat = (b[1] - a[1]) * RAD
  const dLng = (b[0] - a[0]) * RAD
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * RAD) * Math.cos(b[1] * RAD) * Math.sin(dLng / 2) ** 2
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)))
}

/** The point `east` and `north` metres from `p` (short distances) */
export function offset(p: LngLat, east: number, north: number): LngLat {
  return [p[0] + east / (EARTH * RAD * Math.cos(p[1] * RAD)), p[1] + north / (EARTH * RAD)]
}

/** Unit vector east/north from a to b */
export function direction(a: LngLat, b: LngLat): [number, number] {
  const e = (b[0] - a[0]) * Math.cos(a[1] * RAD)
  const n = b[1] - a[1]
  const l = Math.hypot(e, n)
  return l === 0 ? [0, 1] : [e / l, n / l]
}

/** Cumulative metres along a line */
export function cumulative(line: LngLat[]): number[] {
  const out = [0]
  for (let i = 1; i < line.length; i++) out.push(out[i - 1]! + distance(line[i - 1]!, line[i]!))
  return out
}
