// OpenFreeMap's vector tiles, read directly (MapLibre keeps its own copy to itself)
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

export const Z = 14
export const N = 2 ** Z
const KEEP = 40

/** The tiles these points are in */
export const tilesRound = (points: [number, number][]): [number, number][] =>
  [...new Set(points.map(([lng, lat]) => `${Math.floor(((lng + 180) / 360) * N)}/${Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N)}`))].map((k) => k.split('/').map(Number) as [number, number])

let template: Promise<string> | undefined
const cache = new Map<string, Promise<VectorTile>>()

async function load(x: number, y: number) {
  template ??= fetch('https://tiles.openfreemap.org/planet').then(async (r) => (await r.json()).tiles[0] as string)
  const res = await fetch((await template).replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y)))
  if (!res.ok) throw new Error(`地図タイルを取得できません (${res.status})`)
  return new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer())))
}

export function vectorTile(x: number, y: number): Promise<VectorTile> {
  const key = `${x}/${y}`
  let tile = cache.get(key)
  if (!tile) {
    tile = load(x, y)
    cache.set(key, tile)
    tile.catch(() => {
      cache.delete(key)
      template = undefined
    })
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  }
  return tile
}
