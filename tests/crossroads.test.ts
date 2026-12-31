import { expect, it } from 'vitest'
import { runsOf } from '../app/lib/bridge'
import { findNodes, hull, makeLine, mouthAt, mouthFrom } from '../app/lib/crossroads'
import { overCliff } from '../app/lib/sideStreets'
import { clip } from '../app/lib/streets'

const main = { kind: 'main', width: 8 } as const
const lane = { kind: 'lane', width: 4 } as const

it('finds a crossroads and a T, but not a bend or a bridge over', () => {
  const road = makeLine([[-100, 0], [100, 0]], main)
  const nodes = findNodes([road, makeLine([[0, -50], [0, 50]], lane), makeLine([[60, 0], [60, 40]], lane), makeLine([[-60, -40], [-60, 40]], main, 'bridge')])
  expect(nodes.map((n) => [n.at.map(Math.round), n.arms.length])).toEqual([[[0, 0], 4], [[60, 0], 3]])
  expect(findNodes([makeLine([[0, 0], [50, 0]], lane), makeLine([[50, 0], [50, 50]], lane)])).toEqual([])
})

it('paints a stop line on the lane, and opens the main road on one side only', () => {
  const [node] = findNodes([makeLine([[-100, 0], [100, 0]], main), makeLine([[0, 0], [0, 40]], lane)])
  // Heading east, the lane leaves to the north: on the left
  expect(mouthAt(node!, 100, [1, 0], 'main')).toEqual({ s: 100, reach: 2, way: 0, side: -1 })
  const up = mouthAt(node!, 0, [0, 1], 'lane')!
  expect(up).toMatchObject({ reach: 4, way: 1, side: 0 })
  expect(mouthFrom([up], 5)).toEqual([1, -1, 1, 0])
  expect(mouthFrom([], 5)[0]).toBeGreaterThan(10)
})

it('cuts lines at the tile, keeping the parts apart', () => {
  expect(clip([{ x: -10, y: 5 }, { x: 10, y: 5 }, { x: 20, y: 5 }], 100)).toEqual([[[0, 5], [10, 5], [20, 5]]])
  expect(clip([{ x: 90, y: 5 }, { x: 110, y: 5 }, { x: 110, y: 9 }, { x: 90, y: 9 }], 100)).toEqual([[[90, 5], [100, 5]], [[100, 9], [90, 9]]])
})

it('rounds up corners and runs', () => {
  expect(hull([[0, 0], [2, 0], [1, 1], [2, 2], [0, 2]])).toHaveLength(4)
  expect(runsOf([true, false, true, true, false, false, false, true], 1, 3)).toEqual([[0, 3]])
})

it('leaves out a street the ground lifts over a tunnel, not a steep one', () => {
  const s = [0, 6, 12, 18, 24, 30]
  expect(overCliff([5, 5, 25, 26, 5, 5], s)).toEqual([false, false, true, true, false, false])
  expect(overCliff([5, 5, 5, 25, 26, 26], s)).toEqual([false, false, false, true, true, true])
  expect(overCliff([0, 1.2, 2.4, 3.6, 4.8, 6], s)).not.toContain(true)
})
