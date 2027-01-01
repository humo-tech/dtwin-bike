import { expect, it } from 'vitest'
import { Color, Matrix4, MeshLambertMaterial } from 'three'
import { Grove, LEVELS, conifer, crown } from '../app/lib/foliage'
import { HERBS } from '../app/lib/herbs'
import { shrink, type Level } from '../app/lib/leafPaint'

it('keeps as much of a leaf picture opaque in its smaller copies', () => {
  const size = 64
  const data = new Uint8ClampedArray(size * size * 4).fill(200)
  // Blotches of leaf, a third of it or so, no two rows of them alike
  for (let i = 0; i < size * size; i++) data[i * 4 + 3] = Math.sin((i % size) * 0.9) + Math.cos(Math.floor(i / size) * 0.73) > 0.5 ? 255 : 0
  const share = (l: Level) => l.data.filter((v, i) => i % 4 === 3 && v >= 128).length / (l.width * l.height)
  const levels = shrink({ data, width: size, height: size })
  expect(levels.map((l) => l.width)).toEqual([64, 32, 16, 8, 4, 2, 1])
  for (const l of levels.slice(1, 4)) expect(Math.abs(share(l) - share(levels[0]!))).toBeLessThan(0.08)
  expect(levels[3]!.data[0]).toBe(200)
})

it('lights a crown as a ball, and keeps it to its size', () => {
  for (const [g, centre, reach] of [[crown(54, 0.42), 0, 0.7], [conifer(13, 11), 0.5, 1.25]] as const) {
    const [p, n] = [g.attributes.position!, g.attributes.normal!]
    expect(n.count).toBe(p.count)
    let out = 0
    for (let i = 0; i < p.count; i++) {
      expect(Math.hypot(p.getX(i), p.getY(i) - centre, p.getZ(i))).toBeLessThan(reach)
      expect(Math.hypot(n.getX(i), n.getY(i), n.getZ(i))).toBeCloseTo(1)
      if (n.getX(i) * p.getX(i) + n.getZ(i) * p.getZ(i) > -1e-3) out++
    }
    expect(out / p.count).toBeGreaterThan(0.93)
  }
})

it('draws every plant once, in the detail its distance asks for', () => {
  const [near, mid, far] = LEVELS.tree().map((g) => g.attributes.position!.count)
  expect(mid).toBeLessThan(near! * 0.7)
  expect(far).toBeLessThan(near! * 0.5)

  const grove = new Grove(LEVELS.tree(), new MeshLambertMaterial(), 50, 10)
  grove.plant([10, 100, 400, 20].map((x) => ({ m: new Matrix4().makeTranslation(x, 0, 0), c: new Color(x / 1000, 0, 0) })))
  const drawn = () => grove.meshes.map((m) => Array.from({ length: m.count }, (_, i) => m.instanceMatrix.array[i * 16 + 12]))
  grove.view(0, 0)
  expect(drawn()).toEqual([[10, 20], [100], [400]])
  grove.view(400, 0)
  expect(drawn()).toEqual([[400], [], [10, 100, 20]])
  expect(grove.meshes[2]!.instanceColor!.getX(1)).toBeCloseTo(0.1)
  grove.plant([])
  grove.view(0, 0)
  expect(drawn()).toEqual([[], [], []])
})

it('roots every herb in the ground, lit from above, with less to draw further off', () => {
  for (const [name, { levels }] of Object.entries(HERBS)) {
    const made = levels()
    for (const g of made) {
      const [p, n, uv] = [g.attributes.position!, g.attributes.normal!, g.attributes.uv!]
      g.computeBoundingBox()
      const { min, max } = g.boundingBox!
      expect(Math.abs(min.y), name).toBeLessThan(0.12)
      expect(max.y, name).toBeGreaterThan(0.45)
      expect(Math.max(max.x, -min.x, max.z, -min.z), name).toBeLessThan(1.5)
      for (let i = 0; i < p.count; i++) {
        expect(n.getY(i)).toBeGreaterThan(0.2)
        expect(uv.getX(i)).toBeGreaterThanOrEqual(0)
        expect(uv.getY(i)).toBeLessThanOrEqual(1)
      }
    }
    const size = made.map((g) => g.attributes.position!.count)
    expect(size[1]).toBeLessThan(size[0]!)
    expect(size[2]).toBeLessThanOrEqual(size[1]!)
  }
})
