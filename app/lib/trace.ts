// What was measured along the course on this lap, for a line over its profile
export type Measure = 'hr' | 'power' | 'speed'
export const MEASURES: { key: Measure; label: string; unit: string; color: string; span: number }[] = [
  { key: 'hr', label: '心拍', unit: 'bpm', color: '#ff7ab8', span: 30 },
  { key: 'power', label: 'パワー', unit: 'W', color: '#35f0d8', span: 100 },
  { key: 'speed', label: 'スピード', unit: 'km/h', color: '#ffe066', span: 10 },
]

const BINS = 400

export class Trace {
  private sums = new Map<Measure, { sum: Float64Array; n: Uint32Array }>()
  constructor(private length: number) {}

  add(s: number, values: Partial<Record<Measure, number>>) {
    const i = Math.max(0, Math.min(BINS - 1, Math.floor((s / this.length) * BINS)))
    for (const [key, v] of Object.entries(values) as [Measure, number | undefined][]) {
      if (v === undefined) continue
      let of = this.sums.get(key)
      if (!of) this.sums.set(key, (of = { sum: new Float64Array(BINS), n: new Uint32Array(BINS) }))
      of.sum[i]! += v
      of.n[i]!++
    }
  }

  /** A new lap */
  clear() {
    this.sums.clear()
  }

  /** Along 0..1, and the value there; undefined until there's a line to draw */
  line(key: Measure): { points: [number, number][]; lo: number; hi: number } | undefined {
    const of = this.sums.get(key)
    if (!of) return
    const raw: [number, number][] = []
    for (let i = 0; i < BINS; i++) if (of.n[i]) raw.push([(i + 0.5) / BINS, of.sum[i]! / of.n[i]!])
    if (raw.length < 2) return
    // Power jumps with every turn of the pedals
    const reach = key === 'power' ? 2 : 0
    const points = raw.map(([x], i): [number, number] => {
      const near = raw.slice(Math.max(0, i - reach), i + reach + 1)
      return [x, near.reduce((sum, [, v]) => sum + v, 0) / near.length]
    })
    const values = points.map(([, v]) => v)
    return { points, lo: Math.min(...values), hi: Math.max(...values) }
  }
}
