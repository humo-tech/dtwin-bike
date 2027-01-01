// OpenFreeMap's vector tiles, read directly (MapLibre keeps its own copy to itself)
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

export const Z = 14
/** Lets a frame be drawn in the middle of long work */
export const breathe = () => new Promise<void>((done) => setTimeout(done))

export const N = 2 ** Z
const KEEP = 40

/** The tiles these points are in */
export const tilesRound = (points: [number, number][]): [number, number][] =>
  [...new Set(points.map(([lng, lat]) => `${Math.floor(((lng + 180) / 360) * N)}/${Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N)}`))].map((k) => k.split('/').map(Number) as [number, number])

let about: Promise<{ tiles: string[] }> | undefined
const cache = new Map<string, Promise<VectorTile>>()

/** What OpenFreeMap says of its tiles: where they are, and whom to credit */
export const tileJson = () =>
  (about ??= fetch('https://tiles.openfreemap.org/planet').then((r) => {
    if (!r.ok) throw new Error(`地図タイルを取得できません (${r.status})`)
    return r.json()
  }).catch((e) => {
    about = undefined
    throw e
  }))

async function load(x: number, y: number) {
  const res = await fetch((await tileJson()).tiles[0]!.replace('{z}', String(Z)).replace('{x}', String(x)).replace('{y}', String(y)))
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
      about = undefined
    })
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  }
  return tile
}
