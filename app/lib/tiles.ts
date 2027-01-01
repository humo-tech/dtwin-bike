// OpenFreeMap's vector tiles, read directly (the maps of MapLibre keep their own copy to themselves)
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'

export const Z = 14
/** Lets a frame be drawn in the middle of long work */
export const breathe = () => new Promise<void>((done) => setTimeout(done))

export const N = 2 ** Z
const KEEP = 60
const PATIENCE_MS = [5000, 10_000]
/** Asks a server, to the last byte; one that falls silent, even half way through, is asked once more */
export async function ask(url: string): Promise<{ ok: boolean; status: number; data: ArrayBuffer }> {
  for (const [i, ms] of PATIENCE_MS.entries()) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(ms) })
      return { ok: res.ok, status: res.status, data: await res.arrayBuffer() }
    } catch (e) {
      if (i === PATIENCE_MS.length - 1) throw new Error('地図のサーバーから応答がありません。少し待ってからもう一度お試しください', { cause: e })
    }
  }
  throw new Error('unreachable')
}

/** The tiles these points are in */
export const tilesRound = (points: [number, number][]): [number, number][] =>
  [...new Set(points.map(([lng, lat]) => `${Math.floor(((lng + 180) / 360) * N)}/${Math.floor(((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * N)}`))].map((k) => k.split('/').map(Number) as [number, number])

let about: Promise<{ tiles: string[] }> | undefined
const cache = new Map<string, Promise<VectorTile>>()

/** What OpenFreeMap says of its tiles: where they are, and whom to credit */
export const tileJson = () =>
  (about ??= ask('https://tiles.openfreemap.org/planet').then((r) => {
    if (!r.ok) throw new Error(`地図タイルを取得できません (${r.status})`)
    return JSON.parse(new TextDecoder().decode(r.data))
  }).catch((e) => {
    about = undefined
    throw e
  }))

async function load(z: number, x: number, y: number) {
  const res = await ask((await tileJson()).tiles[0]!.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y)))
  if (!res.ok) throw new Error(`地図タイルを取得できません (${res.status})`)
  return new VectorTile(new PbfReader(new Uint8Array(res.data)))
}

export function vectorTile(x: number, y: number, z = Z): Promise<VectorTile> {
  const key = `${z}/${x}/${y}`
  let tile = cache.get(key)
  if (!tile) {
    tile = load(z, x, y)
    cache.set(key, tile)
    tile.catch(() => {
      cache.delete(key)
      about = undefined
    })
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  }
  return tile
}
