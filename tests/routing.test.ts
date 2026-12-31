import { afterEach, expect, it, vi } from 'vitest'
import { findRoute } from '../app/lib/routing'

const ok = (x: number) => new Response(JSON.stringify({ features: [{ geometry: { coordinates: [[x, 35, 3], [x + 1, 35, 4]] } }] }))
const busy = () => new Response('operation killed by thread-priority-watchdog after 0 seconds', { status: 400 })
const points: [number, number][] = [[139, 35], [140, 35]]
vi.mock('../app/lib/streets', () => ({ ontoRoad: async ([x, y]: [number, number]) => [x + 0.001, y] }))
afterEach(() => vi.unstubAllGlobals())

const serve = (...answers: (() => Response)[]) => {
  const fetch = vi.fn(async (_url: string) => answers.shift()!())
  vi.stubGlobal('fetch', fetch)
  return fetch
}

it('tries the carriageway again when the server is busy', async () => {
  const fetch = serve(busy, () => ok(1))
  expect(await findRoute(points)).toEqual({ line: [[1, 35], [2, 35]], onRoads: true })
  expect(fetch.mock.calls.every(([url]) => url.includes('profile=moped'))).toBe(true)
})

const island = () => new Response('target island detected for section 0', { status: 400 })

it('moves points onto a through road when they lead nowhere', async () => {
  const fetch = serve(island, () => ok(3))
  expect((await findRoute(points)).onRoads).toBe(true)
  expect(fetch.mock.calls[1]![0]).toContain('lonlats=139.001000,35.000000')
})

it('falls back to a bicycle route, and says so', async () => {
  const fetch = serve(island, island, () => ok(5))
  expect((await findRoute(points)).onRoads).toBe(false)
  expect(fetch.mock.calls[2]![0]).toContain('profile=fastbike')
})
