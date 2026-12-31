// What grows beside the road, in patches: no two alike in a row, and each back within a kilometre
const hash = (a: number, b = 0) => {
  const x = Math.sin(a * 91.7 + b * 47.3 + 3.1) * 43758.5453
  return x - Math.floor(x)
}

export type Plant = 'grass' | 'pampas' | 'flower' | 'cosmos' | 'sasa' | 'fern' | 'sunflower' | 'hydrangea' | 'bamboo' | 'tree' | 'rock'
export interface Patch {
  name: string
  /** How full it is, 0..1 */
  density: number
  /** Shares, adding up to 1 */
  mix: [Plant, number][]
}

export const PATCHES: Patch[] = [
  { name: 'meadow', density: 0.8, mix: [['grass', 0.74], ['flower', 0.2], ['pampas', 0.06]] },
  { name: 'pampas', density: 0.9, mix: [['pampas', 0.62], ['grass', 0.38]] },
  { name: 'hydrangea', density: 0.62, mix: [['hydrangea', 0.42], ['fern', 0.33], ['grass', 0.25]] },
  { name: 'open', density: 0.22, mix: [['grass', 0.6], ['rock', 0.28], ['tree', 0.12]] },
  { name: 'bamboo', density: 0.8, mix: [['bamboo', 0.3], ['sasa', 0.7]] },
  { name: 'cosmos', density: 0.95, mix: [['cosmos', 0.74], ['grass', 0.26]] },
  { name: 'copse', density: 0.55, mix: [['tree', 0.16], ['fern', 0.5], ['sasa', 0.24], ['rock', 0.1]] },
  { name: 'sunflower', density: 0.72, mix: [['sunflower', 0.5], ['grass', 0.5]] },
]

const CELL = 40 // rows of 2 m
const COUNT = PATCHES.length

/** The patches in the order they come: all of them, shuffled, then all of them again */
function order(block: number, side: number): number[] {
  const list = PATCHES.map((_, i) => i).sort((a, b) => hash(block * 13 + a, side + 1) - hash(block * 13 + b, side + 1))
  return list
}
function cell(n: number, side: number): number {
  const block = Math.floor(n / COUNT)
  const list = order(block, side)
  // Not the one the last round ended with
  if (list[0] === order(block - 1, side)[COUNT - 1]) [list[0], list[1]] = [list[1]!, list[0]!]
  return list[n - block * COUNT]!
}

/** What grows at this row; the borders wander, so the two sides never change together */
export function patchAt(row: number, side: number): Patch {
  const at = row + side * 17
  const n = Math.floor(at / CELL)
  const border = (k: number) => k * CELL + (hash(k, side + 5) - 0.5) * CELL * 0.8
  return PATCHES[cell(at < border(n) ? n - 1 : at >= border(n + 1) ? n + 1 : n, side)]!
}

export function pick(patch: Patch, u: number): Plant {
  let sum = 0
  for (const [plant, share] of patch.mix) if (u < (sum += share)) return plant
  return patch.mix[0]![0]
}
