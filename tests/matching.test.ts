import { describe, expect, it } from 'vitest'
import { makeLine, type XY } from '../app/lib/crossroads'
import { fits, matchTo } from '../app/lib/matching'
import { profileOf } from '../app/lib/roadPath'
import type { Way } from '../app/lib/streets'

const way = (cls: string, pts: XY[], more: Partial<Way> = {}): Way => ({ ...makeLine(pts, profileOf(cls, cls === 'path' ? 'footway' : '')!, more.brunnel), cls, ...more })
/** A point every 10 m along these, each pushed aside by up to `off` metres, slowly to and fro */
function ridden(corners: XY[], off: number): XY[] {
  const out: XY[] = []
  let k = 0
  for (let i = 1; i < corners.length; i++) {
    const [a, b] = [corners[i - 1]!, corners[i]!]
    const n = Math.round(Math.hypot(b[0] - a[0], b[1] - a[1]) / 10)
    for (let j = i === 1 ? 0 : 1; j <= n; j++, k++) out.push([a[0] + ((b[0] - a[0]) * j) / n + Math.sin(k / 4) * off, a[1] + ((b[1] - a[1]) * j) / n + Math.cos(k / 5) * off])
  }
  return out
}
const length = (l: XY[]) => l.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - l[i - 1]![0], p[1] - l[i - 1]![1]) : 0), 0)

describe('matching', () => {
  const east = way('minor', [[-50, 0], [300, 0]])
  const north = way('minor', [[200, -100], [200, 300]])

  it('puts a wandering track on the road, and turns at the junction', () => {
    const m = matchTo(ridden([[0, 0], [200, 0], [200, 200]], 7), [east, north, way('minor', [[-50, 40], [300, 40]])])
    expect(m.share).toBe(1)
    for (const [x, y] of m.line) expect(Math.min(Math.abs(y), Math.abs(x - 200))).toBeLessThan(0.01)
    expect(m.line.some(([x, y]) => Math.hypot(x - 200, y) < 0.01)).toBe(true)
    expect(length(m.line)).toBeGreaterThan(380)
    expect(length(m.line)).toBeLessThan(420)
  })
  it('keeps to the road rather than the pavement beside it', () => {
    const m = matchTo(ridden([[0, 3], [200, 3]], 2), [east, way('path', [[-50, 5], [300, 5]])])
    for (const [, y] of m.line) expect(y).toBe(0)
  })
  it('takes the carriageway that goes its way', () => {
    const m = matchTo(ridden([[0, 6], [200, 6]], 1), [way('primary', [[-50, 0], [300, 0]], { oneway: true }), way('primary', [[300, 12], [-50, 12]], { oneway: true })])
    for (const [, y] of m.line) expect(y).toBe(0)
  })
  it('follows the bends of the road, not the straight line between points', () => {
    const arc: XY[] = Array.from({ length: 40 }, (_, i) => [100 * Math.sin(i / 20), 100 - 100 * Math.cos(i / 20)])
    const m = matchTo(ridden([arc[0]!, arc[10]!, arc[20]!, arc[30]!, arc[39]!], 3), [way('minor', arc)])
    for (const [x, y] of m.line) expect(Math.abs(Math.hypot(x, y - 100) - 100)).toBeLessThan(0.2)
  })
  it('leaves a track alone where there is no road', () => {
    const track = ridden([[0, 100], [200, 100]], 0)
    const m = matchTo(track, [east])
    expect(m.share).toBe(0)
    expect(m.line).toEqual(track)
  })
  it('does not turn off onto a bridge it passes under', () => {
    const m = matchTo(ridden([[0, 0], [290, 0]], 5), [east, { ...way('primary', [[150, -100], [150, 100]]), brunnel: 'bridge' }])
    for (const [, y] of m.line) expect(y).toBe(0)
  })
})

it('leaves a track alone that the roads do not fit', () => {
  expect(fits(0.98, 0.95)).toBe(true)
  expect(fits(0.3, 1)).toBe(false)
  expect(fits(0.9, 0.6)).toBe(false)
})
