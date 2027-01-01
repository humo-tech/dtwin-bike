// The shape of a square of ground: a grid of heights, with a skirt hanging from its edges, which hides
// the cracks where squares of other sizes meet it. Across the square is 0..1, up is metres

export interface Shape { n: number; position: Float32Array; normal: Int8Array }

/** `heights` has a row more all round than the grid's n + 1, for the slopes at its edges */
export function shape(heights: Float32Array, n: number, metres: number): Shape {
  const side = n + 1
  const count = side * side + 4 * side
  const position = new Float32Array(count * 3)
  const normal = new Int8Array(count * 4)
  const h = (i: number, j: number) => heights[(j + 1) * (n + 3) + i + 1]!
  const cell = (metres / n) * 2
  const put = (at: number, i: number, j: number, down: number) => {
    position.set([i / n, h(i, j) - down, j / n], at * 3)
    const [x, z] = [(h(i - 1, j) - h(i + 1, j)) / cell, (h(i, j - 1) - h(i, j + 1)) / cell]
    const l = Math.hypot(x, 1, z)
    normal.set([(x / l) * 127, 127 / l, (z / l) * 127, 0], at * 4)
  }
  for (let j = 0; j < side; j++) for (let i = 0; i < side; i++) put(j * side + i, i, j, 0)
  const deep = metres / 40
  for (let k = 0; k < side; k++) edges(k, n).forEach(([i, j], e) => put(side * side + e * side + k, i, j, deep))
  return { n, position, normal }
}

/** The k-th corner along each of the four edges */
const edges = (k: number, n: number): [number, number][] => [[k, 0], [k, n], [0, k], [n, k]]

/** Triangles for any square of n cells: counter-clockwise from above, the skirt's seen from outside */
export function triangles(n: number): Uint16Array {
  const side = n + 1
  const out: number[] = []
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * side + i
      out.push(a, a + side, a + 1, a + 1, a + side, a + side + 1)
    }
  }
  for (let k = 0; k < n; k++) {
    const [now, next] = [edges(k, n), edges(k + 1, n)]
    for (let e = 0; e < 4; e++) {
      const [a, b] = [now[e]![1] * side + now[e]![0], next[e]![1] * side + next[e]![0]]
      const [c, d] = [side * side + e * side + k, side * side + e * side + k + 1]
      if (e === 0 || e === 3) out.push(a, b, c, b, d, c)
      else out.push(a, c, b, b, c, d)
    }
  }
  return new Uint16Array(out)
}

/** The height at u, v (0..1) of a square */
export function heightIn({ n, position }: Shape, u: number, v: number): number {
  const [x, y] = [Math.max(0, Math.min(n, u * n)), Math.max(0, Math.min(n, v * n))]
  const [i, j] = [Math.min(n - 1, Math.floor(x)), Math.min(n - 1, Math.floor(y))]
  const [a, b] = [x - i, y - j]
  const h = (p: number, q: number) => position[(q * (n + 1) + p) * 3 + 1]!
  // As the triangles lie, cut from the lower left to the upper right
  return a + b <= 1 ? h(i, j) + (h(i + 1, j) - h(i, j)) * a + (h(i, j + 1) - h(i, j)) * b : h(i + 1, j + 1) + (h(i, j + 1) - h(i + 1, j + 1)) * (1 - a) + (h(i + 1, j) - h(i + 1, j + 1)) * (1 - b)
}
