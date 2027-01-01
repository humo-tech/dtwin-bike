// The feel of the road's surfaces, as maps made here: in red and green the way the surface leans (a normal map),
// in blue how rough it is, and in alpha how deep into it one sees. They repeat without a seam
import { DataTexture, LinearFilter, LinearMipmapLinearFilter, RepeatWrapping, RGBAFormat } from 'three'

const SIZE = 512
/** Metres across which each repeats: across the road, along it */
export const ASPHALT_M = 1.2
/** One stone, and how many of them the map holds each way; they're laid as `roadShader.ts` colours them */
export const STONE = [0.12, 0.24] as const
export const STONES = 8

export interface Surface { height: Float32Array; rough: Float32Array }

const hash = (x: number, y: number, k = 0) => {
  const v = Math.sin(x * 127.1 + y * 311.7 + k * 74.7) * 43758.5453
  return v - Math.floor(v)
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

/** Chippings pressed into tar: rounded, some higher, some worn smooth */
export function asphalt(size = SIZE, cells = 84): Surface {
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const [x, y] = [(i * cells) / size, (j * cells) / size]
      let [least, next, who] = [9, 9, 0]
      for (let v = Math.floor(y) - 1; v <= Math.floor(y) + 1; v++) {
        for (let u = Math.floor(x) - 1; u <= Math.floor(x) + 1; u++) {
          const [a, b] = [(u + cells) % cells, (v + cells) % cells]
          const d = Math.hypot(u + hash(a, b) - x, v + hash(a, b, 1) - y)
          if (d < least) [next, least, who] = [least, d, hash(a, b, 2)]
          else if (d < next) next = d
        }
      }
      // Falls off into the tar between it and the next
      const stone = smooth(0, 0.45, next - least)
      height[j * size + i] = stone * (0.45 + 0.55 * who)
      rough[j * size + i] = 0.95 - stone * (0.15 + 0.3 * hash(who * 99, 5))
    }
  }
  return { height, rough }
}

/** Paving stones with rounded edges, none quite level: u across the pavement, v along it */
export function paving(size = SIZE): Surface {
  const height = new Float32Array(size * size)
  const rough = new Float32Array(size * size)
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const row = Math.floor((i * STONES) / size)
      const u = (i * STONES) / size - row
      const along = (j * STONES) / size + 0.5 * (row % 2)
      const v = along - Math.floor(along)
      const k = Math.floor(along) % STONES
      const edge = Math.min(Math.min(u, 1 - u) * STONE[0], Math.min(v, 1 - v) * STONE[1]) * 1000 // mm from it
      const top = smooth(1, 9, edge)
      const lean = (u - 0.5) * (hash(row, k) - 0.5) + (v - 0.5) * (hash(row, k, 1) - 0.5)
      height[j * size + i] = top * (0.9 + lean * 0.5) + 0.07 * hash(i, j, 3)
      rough[j * size + i] = 0.95 - top * (0.2 + 0.25 * hash(row, k, 2))
    }
  }
  return { height, rough }
}

/** Slopes out of heights, over the edge to the other side. `steep` is the height of 1, in texels */
export function pack({ height, rough }: Surface, steep: number): Uint8Array {
  const size = Math.sqrt(height.length)
  const out = new Uint8Array(size * size * 4)
  const h = (i: number, j: number) => height[((j + size) % size) * size + ((i + size) % size)]!
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const [x, y] = [((h(i - 1, j) - h(i + 1, j)) * steep) / 2, ((h(i, j - 1) - h(i, j + 1)) * steep) / 2]
      const l = Math.hypot(x, y, 1)
      out.set([127.5 + (x / l) * 127.5, 127.5 + (y / l) * 127.5, rough[j * size + i]! * 255, Math.min(1, h(i, j)) * 255], (j * size + i) * 4)
    }
  }
  return out
}

export function surfaceMap(surface: Surface, steep: number): DataTexture {
  const size = Math.sqrt(surface.height.length)
  const t = new DataTexture(pack(surface, steep), size, size, RGBAFormat)
  t.wrapS = t.wrapT = RepeatWrapping
  t.magFilter = LinearFilter
  t.minFilter = LinearMipmapLinearFilter
  t.generateMipmaps = true
  t.anisotropy = 8
  t.needsUpdate = true
  return t
}

/** For a fragment shader. `along` is how the map lies on the surface: x across, y along, in metres */
export const SURFACE_GLSL = /* glsl */ `
// The surface's own directions across and along, from how the metres on it run over the screen
mat3 lie(vec3 p, vec3 n, vec2 metres) {
  vec3 px = dFdx(p), py = dFdy(p);
  vec2 mx = dFdx(metres), my = dFdy(metres);
  vec3 a = cross(py, n), b = cross(n, px);
  vec3 t = a * mx.x + b * my.x;
  vec3 u = a * mx.y + b * my.y;
  float k = inversesqrt(max(max(dot(t, t), dot(u, u)), 1e-20));
  return mat3(t * k, u * k, n);
}
vec3 leaning(mat3 on, vec2 slope) {
  return normalize(on * vec3(slope, 1.0));
}
// What a rough surface throws back of a light (GGX)
float gleam(vec3 n, vec3 eye, vec3 light, float rough) {
  float nl = dot(n, light);
  if (nl <= 0.0) return 0.0;
  vec3 h = normalize(eye + light);
  float a = rough * rough, aa = a * a;
  float nh = max(0.0, dot(n, h)), nv = max(0.05, dot(n, eye)), d = nh * nh * (aa - 1.0) + 1.0;
  float k = (rough + 1.0) * (rough + 1.0) / 8.0;
  float fresnel = 0.04 + 0.96 * pow(1.0 - max(0.0, dot(eye, h)), 5.0);
  return min(6.0, aa / (3.14159 * d * d) * fresnel * nl / (4.0 * (nl * (1.0 - k) + k) * (nv * (1.0 - k) + k)));
}`
