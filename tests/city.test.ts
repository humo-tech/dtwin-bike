import { expect, it } from 'vitest'
import { CityMesh, type Pt } from '../app/lib/cityMesh'

const square: Pt[] = [[0, 0], [12, 0], [12, 8], [0, 8]]
const add = (over = {}) => {
  const m = new CityMesh()
  m.add({ rings: [square], height: 20, base: 0, seed: 0.5, ground: 100, low: 99, ...over })
  return m
}

it('faces walls outwards, and stands them on the ground', () => {
  const m = add()
  for (let i = 0; i < m.info.length / 4; i++) {
    const [x, y, z] = m.position.slice(i * 3, i * 3 + 3) as [number, number, number]
    const [nx, ny, nz] = m.normal.slice(i * 3, i * 3 + 3) as [number, number, number]
    if (ny === 0 && y <= 121 && m.info[i * 4 + 3]! < 3) expect((x - 6) * nx + (z - 4) * nz).toBeGreaterThan(0)
  }
  const ys = m.position.filter((_, i) => i % 3 === 1)
  expect(ys.reduce((a, b) => Math.min(a, b))).toBe(96)
})

it('gives a small house a pitched roof and a tower its red lights', () => {
  const styles = (m: CityMesh) => new Set(m.info.filter((_, i) => i % 4 === 3))
  expect(styles(add({ height: 6 }))).toEqual(new Set([0, 4, 3]))
  expect(styles(add({ height: 80 }))).toEqual(new Set([2, 3, 5]))
})

it('leaves out the wall where a tile cut the building', () => {
  const walls = (m: CityMesh) => m.info.filter((v, i) => i % 4 === 3 && v === 1).length
  expect(walls(add({ isCut: (a: Pt, b: Pt) => a[0] === 12 && b[0] === 12 }))).toBe(walls(add()) - 6)
})
