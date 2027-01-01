import { describe, expect, it } from 'vitest'
import { exchange, cutAlong } from '../app/lib/roadTiles'
import { VectorTile } from '@mapbox/vector-tile'
import Point from '@mapbox/point-geometry'
import { fromVectorTileJs } from '@maplibre/vt-pbf'
import { PbfReader } from 'pbf'

describe('cutAlong', () => {
  const course: [number, number][] = [[0, 0], [100, 0]]
  it('drops a road the course runs along, and keeps the rest of it', () => {
    expect(cutAlong([[10, 2], [90, 2]], [course], 10)).toEqual([])
    const [rest, ...more] = cutAlong([[0, 0], [200, 0]], [course], 10)
    expect(more).toEqual([])
    expect(rest![0]![0]).toBeGreaterThanOrEqual(110)
    expect(rest!.at(-1)).toEqual([200, 0])
    expect(rest).toHaveLength(2)
  })
  it('breaks a road that crosses', () => {
    expect(cutAlong([[50, -50], [50, 50]], [course], 10)).toHaveLength(2)
  })
  it('leaves others as they are', () => {
    expect(cutAlong([[0, 40], [50, 40], [60, 60]], [course], 10)).toEqual([[[0, 40], [50, 40], [60, 60]]])
  })
})

it('exchanges one layer of a tile and leaves the others as they were', () => {
  const layer = (name: string, n: number) => ({
    version: 2, name, extent: 4096, length: n,
    feature: (i: number) => ({ type: 1 as const, id: i, properties: { class: `${name}${i}` }, extent: 4096, loadGeometry: () => [[new Point(i, 7)]] }),
  })
  const tile = fromVectorTileJs({ layers: { water: layer('water', 2), transportation: layer('transportation', 3), place: layer('place', 1) } })
  const out = new VectorTile(new PbfReader(exchange(tile, 'transportation', fromVectorTileJs({ layers: { transportation: layer('transportation', 1) } }))))
  expect(Object.fromEntries(Object.entries(out.layers).map(([k, l]) => [k, l.length]))).toEqual({ water: 2, transportation: 1, place: 1 })
  expect(out.layers.water!.feature(1).properties.class).toBe('water1')
  expect(out.layers.place!.feature(0).loadGeometry()[0]![0]).toMatchObject({ x: 0, y: 7 })
})
