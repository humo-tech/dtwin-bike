// Ground heights from Mapterhorn's Terrarium tiles (in Japan: GSI's 1 / 5 / 10 m DEMs)
import type { LngLat } from './geo'
import { PATIENCE_MS } from './tiles'

const TILE = 512
const CONCURRENCY = 8
/** There are heights for everywhere down to this zoom */
const WORLDWIDE = 12
const URL_OF = (z: number, x: number, y: number) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`

export const terrarium = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768

const KEEP = 24 // 1 MB each
const cache = new Map<string, Promise<Float32Array | undefined>>()
function tileAt(z: number, x: number, y: number) {
  const key = `${z}/${x}/${y}`
  let tile = cache.get(key)
  if (!tile) {
    tile = loadTile(z, x, y).then((t) => t ?? coarser(z, x, y))
    cache.set(key, tile)
    tile.catch(() => cache.delete(key))
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  }
  return tile
}

/** Detail stops at zoom 12 (30 m) in much of the world: there, a tile is a part of the one above it */
async function coarser(z: number, x: number, y: number): Promise<Float32Array | undefined> {
  const parent = z > WORLDWIDE ? await tileAt(z - 1, x >> 1, y >> 1) : undefined
  return parent && quarter(parent, x & 1, y & 1, TILE)
}

/** One quarter of a tile of heights, drawn out to a whole one */
export function quarter(parent: Float32Array, right: number, down: number, size: number): Float32Array {
  const out = new Float32Array(size * size)
  const spot = (i: number, half: number): [number, number, number] => {
    const at = Math.max(0, Math.min(size - 1, (half * size + i + 0.5) / 2 - 0.5))
    const low = Math.min(size - 2, Math.floor(at))
    return [low, low + 1, at - low]
  }
  for (let j = 0; j < size; j++) {
    const [y0, y1, fy] = spot(j, down)
    for (let i = 0; i < size; i++) {
      const [x0, x1, fx] = spot(i, right)
      out[j * size + i] =
        (parent[y0 * size + x0]! * (1 - fx) + parent[y0 * size + x1]! * fx) * (1 - fy) + (parent[y1 * size + x0]! * (1 - fx) + parent[y1 * size + x1]! * fx) * fy
    }
  }
  return out
}

async function loadTile(z: number, x: number, y: number): Promise<Float32Array | undefined> {
  const res = await fetch(URL_OF(z, x, y), { signal: AbortSignal.timeout(PATIENCE_MS) })
  if (res.status === 404) return undefined // no detail here
  if (!res.ok) throw new Error(`標高タイルを取得できません (${res.status})`)
  // No colour management: the bytes are heights
  const bitmap = await createImageBitmap(await res.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })
  const ctx = new OffscreenCanvas(TILE, TILE).getContext('2d', { willReadFrequently: true })!
  ctx.drawImage(bitmap, 0, 0)
  bitmap.close()
  const px = ctx.getImageData(0, 0, TILE, TILE).data
  const out = new Float32Array(TILE * TILE)
  for (let i = 0; i < out.length; i++) out[i] = terrarium(px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!)
  return out
}

/** Height (m) under each point, bilinear. Long routes use coarser tiles to keep downloads sane. */
export async function sampleElevation(points: LngLat[], routeMetres: number): Promise<number[]> {
  const z = routeMetres > 80_000 ? 13 : 14 // ≈ 8 m and 4 m a pixel in Japan
  const size = 2 ** z * TILE
  const pixels = points.map(([lng, lat]) => {
    const s = Math.asinh(Math.tan((lat * Math.PI) / 180))
    return [((lng + 180) / 360) * size - 0.5, ((1 - s / Math.PI) / 2) * size - 0.5] as const
  })
  const key = (px: number, py: number) => `${Math.floor(px / TILE)}/${Math.floor(py / TILE)}`
  const wanted = new Set<string>()
  for (const [x, y] of pixels) {
    for (const dx of [0, 1]) for (const dy of [0, 1]) wanted.add(key(Math.floor(x) + dx, Math.floor(y) + dy))
  }
  const tiles = new Map<string, Float32Array | undefined>()
  const queue = [...wanted]
  await Promise.all(
    Array.from({ length: CONCURRENCY }, async () => {
      for (let k = queue.pop(); k; k = queue.pop()) {
        const [x, y] = k.split('/').map(Number)
        tiles.set(k, await tileAt(z, x!, y!))
      }
    }),
  )
  const at = (px: number, py: number) => tiles.get(key(px, py))?.[(py % TILE) * TILE + (px % TILE)] ?? 0
  return pixels.map(([x, y]) => {
    const x0 = Math.floor(x)
    const y0 = Math.floor(y)
    const fx = x - x0
    const fy = y - y0
    return (
      (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) +
      (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy
    )
  })
}

/** Heights at a square of corners, `n` + 1 each way and one more all round, from the corner of tile z/x/y:
 * each `step` pixels from the next. The same heights as `sampleElevation` gives */
export async function patch(z: number, left: number, top: number, n: number, step: number): Promise<Float32Array> {
  const side = n + 3
  const first = [left, top].map((v) => Math.floor((v - step - 0.5) / TILE)) as [number, number]
  const last = [left, top].map((v) => Math.floor((v + (n + 1) * step + 0.5) / TILE)) as [number, number]
  const wide = last[0] - first[0] + 1
  const tiles = await Promise.all(
    Array.from({ length: wide * (last[1] - first[1] + 1) }, (_, i) => {
      const y = first[1] + Math.floor(i / wide)
      return y < 0 || y >= 2 ** z ? undefined : tileAt(z, (first[0] + (i % wide) + 2 ** z) % 2 ** z, y)
    }),
  )
  const at = (px: number, py: number) => tiles[(Math.floor(py / TILE) - first[1]) * wide + Math.floor(px / TILE) - first[0]]?.[(py & (TILE - 1)) * TILE + (px & (TILE - 1))] ?? 0
  const out = new Float32Array(side * side)
  for (let j = 0; j < side; j++) {
    for (let i = 0; i < side; i++) {
      // A corner lies between four pixels
      const [x, y] = [left + (i - 1) * step - 1, top + (j - 1) * step - 1]
      out[j * side + i] = (at(x, y) + at(x + 1, y) + at(x, y + 1) + at(x + 1, y + 1)) / 4
    }
  }
  return out
}
