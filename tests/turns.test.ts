import { describe, expect, it } from 'vitest'
import { makeCourse, resample } from '../app/lib/course'
import { postsOf } from '../app/lib/cornerSigns'
import { findTurns, warnAt } from '../app/lib/turns'

const M = 1 / 111_195
/** A course through points in metres, at the equator */
const course = (pts: [number, number][]) => {
  const r = resample(pts.map(([x, y]) => [x * M, y * M]))
  return makeCourse(r, r.points.map(() => 0))
}

describe('turns', () => {
  it('finds a corner, its side and its place', () => {
    const [t, ...rest] = findTurns(course([[0, 0], [200, 0], [200, 200]]))
    expect(rest).toEqual([])
    expect(t!.angle).toBeGreaterThan(75) // left
    expect(t!.angle).toBeLessThan(95)
    expect(t!.from).toBeGreaterThan(175)
    expect(t!.to).toBeLessThan(225)
  })
  it('takes left and right one after the other as two', () => {
    const turns = findTurns(course([[0, 0], [200, 0], [200, 150], [400, 150]]))
    expect(turns.map((t) => Math.sign(t.angle))).toEqual([1, -1])
  })
  it('sees a hairpin as one turn', () => {
    const arc = Array.from({ length: 13 }, (_, i): [number, number] => [200 + 15 * Math.sin((i * Math.PI) / 12), 15 - 15 * Math.cos((i * Math.PI) / 12)])
    const turns = findTurns(course([[0, 0], ...arc, [0, 30]]))
    expect(turns).toHaveLength(1)
    expect(turns[0]!.angle).toBeGreaterThan(150)
  })
  it('leaves a gentle curve and a straight road alone', () => {
    const arc = Array.from({ length: 20 }, (_, i): [number, number] => [150 * Math.sin(i / 12), 150 - 150 * Math.cos(i / 12)])
    expect(findTurns(course(arc))).toEqual([])
    expect(findTurns(course([[0, 0], [500, 0]]))).toEqual([])
  })
  it('warns ahead, if the turn before leaves room', () => {
    const turns = [{ from: 200, to: 215, angle: 90 }, { from: 250, to: 265, angle: -90 }, { from: 280, to: 290, angle: 90 }]
    expect(warnAt(turns, 0)).toEqual({ s: 150, metres: 50 })
    expect(warnAt(turns, 1)).toEqual({ s: 221, metres: 30 })
    expect(warnAt(turns, 2)).toBeUndefined()
  })
  it('signs a corner before and at it, but not in a tunnel', () => {
    const c = course([[0, 0], [200, 0], [200, 200]])
    const posts = postsOf(c)
    expect(posts[0]!.metres).toBe(50)
    expect(posts.length).toBeGreaterThan(1)
    expect(posts.slice(1).every((p) => p.metres === undefined && p.way === 1)).toBe(true)
    expect(postsOf({ ...c, tunnels: [[100, 300]] })).toEqual([])
  })
})
