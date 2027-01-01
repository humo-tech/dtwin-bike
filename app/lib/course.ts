// A route as something to ride: a point every STEP metres, with a height and a slope the trainer
// can be given. The DEM is bare ground, so bridges and tunnels are ridden straight from end to
// end, and what's left is smoothed: a metre of noise over 10 m would be a 10% wall.
import { cumulative, direction, type LngLat } from './geo'

export const STEP = 10
const MAX_GRADE = 25
/** As strong as a moving average over 120 m, without its corners */
const SIGMA_M = 35

export interface Course {
  /** Metres between points: STEP, adjusted so the last point lands on the end */
  step: number
  length: number
  points: LngLat[]
  ele: number[]
  /** % between each point and its neighbours */
  grade: number[]
  climb: number
  /** Metres along; absent on routes saved before tunnels were looked up */
  tunnels?: Span[]
}

/** Metres along the route where the road isn't on the ground */
export type Span = [from: number, to: number]

export function resample(line: LngLat[]): { points: LngLat[]; step: number; length: number } {
  const cum = cumulative(line)
  const length = cum.at(-1)!
  if (line.length < 2 || length < STEP) throw new Error('ルートが短すぎます')
  const n = Math.max(1, Math.round(length / STEP))
  const step = length / n
  const points: LngLat[] = []
  let j = 0
  for (let i = 0; i <= n; i++) {
    const d = Math.min(length, i * step)
    while (j < cum.length - 2 && cum[j + 1]! < d) j++
    const seg = cum[j + 1]! - cum[j]!
    const t = seg === 0 ? 0 : (d - cum[j]!) / seg
    const a = line[j]!
    const b = line[j + 1]!
    points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])
  }
  return { points, step, length }
}

function bridgeSpans(ele: number[], step: number, spans: Span[]) {
  const last = ele.length - 1
  for (const [from, to] of spans) {
    // One point further out each side, so the ends are on solid ground
    const a = Math.max(0, Math.floor(from / step) - 1)
    const b = Math.min(last, Math.ceil(to / step) + 1)
    for (let i = a + 1; i < b; i++) ele[i] = ele[a]! + ((ele[b]! - ele[a]!) * (i - a)) / (b - a)
  }
}

const median5 = (v: number[]) =>
  v.map((_, i) => {
    const w = [-2, -1, 0, 1, 2].map((k) => v[Math.min(v.length - 1, Math.max(0, i + k))]!)
    return w.sort((a, b) => a - b)[2]!
  })

function gaussian(v: number[], sigma: number): number[] {
  const r = Math.ceil(sigma * 3)
  const k = Array.from({ length: r * 2 + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)))
  const last = v.length - 1
  // Past an end the road goes on as it came, turned about the end: that keeps its height, and the
  // slope there is smoothed like any other
  const at = (i: number) => (i < 0 ? 2 * v[0]! - v[Math.min(last, -i)]! : i > last ? 2 * v[last]! - v[Math.max(0, 2 * last - i)]! : v[i]!)
  const weight = k.reduce((a, b) => a + b)
  return v.map((_, i) => k.reduce((sum, w, j) => sum + w * at(i + j - r), 0) / weight)
}

export function makeCourse(r: { points: LngLat[]; step: number; length: number }, rawEle: number[], spans: Span[] = []): Course {
  const raw = [...rawEle]
  bridgeSpans(raw, r.step, spans)
  const ele = gaussian(median5(raw), SIGMA_M / r.step)
  const last = ele.length - 1
  const grade = ele.map((_, i) => {
    const a = Math.max(0, i - 1)
    const b = Math.min(last, i + 1)
    return Math.max(-MAX_GRADE, Math.min(MAX_GRADE, ((ele[b]! - ele[a]!) / ((b - a) * r.step)) * 100))
  })
  let climb = 0
  for (let i = 1; i <= last; i++) climb += Math.max(0, ele[i]! - ele[i - 1]!)
  return { ...r, ele, grade, climb }
}

/** Where `s` metres along falls between points */
function locate(c: Course, s: number): [number, number] {
  const x = Math.max(0, Math.min(c.points.length - 1, s / c.step))
  const i = Math.min(c.points.length - 2, Math.floor(x))
  return [i, x - i]
}

export function valueAt(c: Course, values: number[], s: number): number {
  const [i, t] = locate(c, s)
  return values[i]! + (values[i + 1]! - values[i]!) * t
}

export function pointAt(c: Course, s: number): LngLat {
  const [i, t] = locate(c, s)
  const a = c.points[i]!
  const b = c.points[i + 1]!
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** Heading as an east/north unit vector, looking `reach` metres either side */
export function headingAt(c: Course, s: number, reach = 12): [number, number] {
  return direction(pointAt(c, Math.max(0, s - reach)), pointAt(c, Math.min(c.length, s + reach)))
}

/** Diverging: blue down, grey level, warm up. `from` is the lowest slope (%) of each band. */
export const GRADE_BANDS = [
  { from: -Infinity, color: '#2f86e0', label: '−5%以下' },
  { from: -5, color: '#86baf0', label: '下り' },
  { from: -1.5, color: '#c3c9d4', label: '平坦' },
  { from: 1.5, color: '#ffc79e', label: '〜5%' },
  { from: 5, color: '#ff8a4c', label: '〜9%' },
  { from: 9, color: '#ff3b3b', label: '9%以上' },
]
export const gradeColor = (g: number) => GRADE_BANDS.findLast((b) => g >= b.from)!.color

export const tunnelAt = (c: Course, s: number) => c.tunnels?.find(([a, b]) => s >= a && s <= b)

/** Runs of points in the same slope band, sharing their end points: [from, to] indices */
export function gradeRuns(c: Course): { from: number; to: number; color: string }[] {
  const runs: { from: number; to: number; color: string }[] = []
  for (let i = 0; i < c.grade.length - 1; i++) {
    const color = gradeColor((c.grade[i]! + c.grade[i + 1]!) / 2)
    const last = runs.at(-1)
    if (last?.color === color) last.to = i + 1
    else runs.push({ from: i, to: i + 1, color })
  }
  return runs
}
