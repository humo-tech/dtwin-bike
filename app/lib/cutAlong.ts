// Takes the roads the course runs along out of the painted ground: `road.ts` draws those, not always at
// the ground's height, and the painted ones would show beside them
type XY = [number, number]

function near(p: XY, along: [XY, XY][], reach: number): boolean {
  for (const [a, b] of along) {
    if (Math.min(a[0], b[0]) - reach > p[0] || Math.max(a[0], b[0]) + reach < p[0] || Math.min(a[1], b[1]) - reach > p[1] || Math.max(a[1], b[1]) + reach < p[1]) continue
    const [dx, dy] = [b[0] - a[0], b[1] - a[1]]
    const t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1)))
    if (Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]) < reach) return true
  }
  return false
}

/** The parts of a line further than `reach` from any of `runs` */
export function cutAlong(line: XY[], runs: XY[][], reach: number): XY[][] {
  // Most roads in a tile are nowhere near the course: only what's by this one is looked at point by point
  const xs = line.map((p) => p[0])
  const ys = line.map((p) => p[1])
  const box = [Math.min(...xs) - reach, Math.min(...ys) - reach, Math.max(...xs) + reach, Math.max(...ys) + reach] as const
  const along: [XY, XY][] = []
  for (const r of runs) {
    for (let i = 1; i < r.length; i++) {
      const [a, b] = [r[i - 1]!, r[i]!]
      if (Math.max(a[0], b[0]) >= box[0] && Math.max(a[1], b[1]) >= box[1] && Math.min(a[0], b[0]) <= box[2] && Math.min(a[1], b[1]) <= box[3]) along.push([a, b])
    }
  }
  if (!along.length) return line.length > 1 ? [line] : []
  const out: XY[][] = []
  let part: XY[] | undefined
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!
    const b = line[i]!
    const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (reach / 2)))
    for (let k = i === 1 ? 0 : 1; k <= n; k++) {
      const p: XY = [a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n]
      if (near(p, along, reach)) {
        part = undefined
        continue
      }
      if (!part) out.push((part = [p]))
      // Along a straight, only its ends are kept
      else if (part.length > 1 && k > 1) part[part.length - 1] = p
      else part.push(p)
    }
  }
  return out.filter((l) => l.length > 1)
}
