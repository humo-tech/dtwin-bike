// Painting leaves, for what `foliage.ts` and `herbs.ts` cut out of their cards
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RGBAFormat, SRGBColorSpace, UnsignedByteType } from 'three'

export const SIZE = 256
export const CUT = 0.5

/** A steady pseudo-random number in 0..1 */
export const chance = (a: number, b = 0) => {
  const x = Math.sin(a * 127.1 + b * 311.7 + 7.3) * 43758.5453
  return x - Math.floor(x)
}

export interface Level { data: Uint8ClampedArray<ArrayBuffer>; width: number; height: number }
const covered = (data: Uint8ClampedArray, scale = 1) => {
  let n = 0
  for (let i = 3; i < data.length; i += 4) if (data[i]! * scale >= CUT * 255) n++
  return n / (data.length / 4)
}
/** Smaller and smaller copies. Plain averages thin out, and trees would go bald in the distance: each
 * copy's alpha is raised until as much of it is leaf as in the first */
export function shrink(first: Level): Level[] {
  const want = covered(first.data)
  const out = [first]
  for (let from = first; from.width > 1;) {
    const w = from.width / 2
    const data = new Uint8ClampedArray(w * w * 4)
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) for (let c = 0; c < 4; c++) {
      const at = (dx: number, dy: number) => from.data[((y * 2 + dy) * from.width + x * 2 + dx) * 4 + c]!
      data[(y * w + x) * 4 + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4
    }
    from = { data, width: w, height: w }
    out.push(from)
  }
  return out.map((l, i) => {
    if (!i) return l
    let [low, high] = [0.25, 8]
    for (let k = 0; k < 12; k++) {
      const mid = (low + high) / 2
      if (covered(l.data, mid) < want) low = mid
      else high = mid
    }
    const data = l.data.slice()
    for (let j = 3; j < data.length; j += 4) data[j] = data[j]! * high
    return { ...l, data }
  })
}

export type Pen = CanvasRenderingContext2D
/** Gives a colour, or white when it's the mask that is painted */
export type Ink = (c: string) => string
/** Painted twice, in colour on a plain ground and as a mask: a canvas forgets the colour of what's clear,
 * and the leaves would get dark rims */
export function paint(draw: (x: Pen, ink: Ink) => void, size = SIZE, under = '#9a9a90'): DataTexture {
  const layer = (ground: string, ink: (c: string) => string) => {
    const c = document.createElement('canvas')
    c.width = c.height = size
    const x = c.getContext('2d', { willReadFrequently: true })!
    x.fillStyle = ground
    x.fillRect(0, 0, size, size)
    draw(x, ink)
    return x.getImageData(0, 0, size, size).data
  }
  const data = new Uint8ClampedArray(layer(under, (c) => c))
  const mask = layer('#000000', () => '#ffffff')
  for (let i = 0; i < data.length; i += 4) data[i + 3] = mask[i]!
  const levels = shrink({ data, width: size, height: size })
  const t = new DataTexture(data, size, size, RGBAFormat, UnsignedByteType)
  t.mipmaps = levels as unknown as typeof t.mipmaps
  t.generateMipmaps = false
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.colorSpace = SRGBColorSpace
  t.anisotropy = 4
  t.needsUpdate = true
  return t
}

export const grey = (v: number, warm = 0) => `rgb(${Math.round(v + warm)} ${Math.round(v + warm * 0.6)} ${Math.round(v - warm)})`

export function leaf(x: Pen, ink: (c: string) => string, px: number, py: number, turn: number, long: number, wide: number, tone: number, warm: number) {
  x.save()
  x.translate(px, py)
  x.rotate(turn)
  x.fillStyle = ink(grey(tone, warm))
  x.beginPath()
  x.moveTo(0, 0)
  x.bezierCurveTo(long * 0.25, -wide, long * 0.7, -wide * 0.8, long, 0)
  x.bezierCurveTo(long * 0.7, wide * 0.8, long * 0.25, wide, 0, 0)
  x.fill()
  // One half catches more light than the other
  x.fillStyle = ink(grey(tone * 0.84, warm))
  x.beginPath()
  x.moveTo(0, 0)
  x.bezierCurveTo(long * 0.25, wide, long * 0.7, wide * 0.8, long, 0)
  x.fill()
  x.restore()
}
