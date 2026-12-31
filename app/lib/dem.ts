// Ground heights from Mapterhorn's Terrarium tiles (in Japan: GSI's 1 / 5 / 10 m DEMs)
import type { LngLat } from './geo'

const TILE = 512
const CONCURRENCY = 8
const URL_OF = (z: number, x: number, y: number) => `https://tiles.mapterhorn.com/${z}/${x}/${y}.webp`

export const terrarium = (r: number, g: number, b: number) => r * 256 + g + b / 256 - 32768

const KEEP = 24 // 1 MB each
const cache = new Map<string, Promise<Float32Array | undefined>>()
function tileAt(z: number, x: number, y: number) {
  const key = `${z}/${x}/${y}`
  let tile = cache.get(key)
  if (!tile) {
    tile = loadTile(z, x, y)
    cache.set(key, tile)
    tile.catch(() => cache.delete(key))
    if (cache.size > KEEP) cache.delete(cache.keys().next().value!)
  }
  return tile
}

async function loadTile(z: number, x: number, y: number): Promise<Float32Array | undefined> {
  const res = await fetch(URL_OF(z, x, y))
  if (res.status === 404) return undefined // open sea, or no detail here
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
