// Makes the squares of the ground off the main thread: their heights, and their picture
import { patch } from './dem'
import { shape } from './groundMesh'
import { namesIn, paint, type Runs, type Square } from './groundPaint'
import { vectorTile, Z } from './tiles'

const DEM_MAX = 14
const DEM_PX = 512
const NAMES_Z = 12
let course: Runs = []

async function make(q: Square, metres: number) {
  const { z, x, y } = q
  const dz = Math.min(DEM_MAX, z - 2)
  const across = DEM_PX / 2 ** (z - dz)
  const n = z > 14 ? across : across / 2
  const of = z > Z ? { z: Z, x: x >> (z - Z), y: y >> (z - Z) } : q
  const [heights, tile] = await Promise.all([
    patch(dz, x * across, y * across, n, across / n),
    vectorTile(of.x, of.y, of.z).catch((e) => void console.warn('The ground has no picture here', e)),
  ])
  const size = z > 15 ? 1024 : 512
  const ctx = new OffscreenCanvas(size, size).getContext('2d')!
  paint(ctx, tile, of, q, size, metres, course)
  // Bitmaps can't be turned over on their way to the graphics card: row 0 is the north
  return { shape: shape(heights, n, metres), image: ctx.canvas.transferToImageBitmap(), names: z === NAMES_Z ? namesIn(tile, q) : [] }
}

export type Made = Awaited<ReturnType<typeof make>>
const post = self.postMessage.bind(self) as (message: unknown, transfer?: Transferable[]) => void

self.onmessage = async ({ data }: MessageEvent<{ course: Runs } | { id: string; square: Square; metres: number }>) => {
  if ('course' in data) return void (course = data.course)
  try {
    const made = await make(data.square, data.metres)
    post({ id: data.id, made }, [made.shape.position.buffer, made.shape.normal.buffer, made.image])
  } catch (e) {
    post({ id: data.id, error: String(e) })
  }
}
