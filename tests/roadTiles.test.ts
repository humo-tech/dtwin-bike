import { describe, expect, it } from 'vitest'
import { cutAlong } from '../app/lib/roadTiles'

describe('cutAlong', () => {
  const course: [number, number][] = [[0, 0], [100, 0]]
  it('drops a road the course runs along, and keeps the rest of it', () => {
    expect(cutAlong([[10, 2], [90, 2]], [course], 10)).toEqual([])
    const [rest, ...more] = cutAlong([[0, 0], [200, 0]], [course], 10)
    expect(more).toEqual([])
    expect(rest![0]![0]).toBeGreaterThanOrEqual(110)
    expect(rest!.at(-1)).toEqual([200, 0])
    expect(rest).toHaveLength(2)
  })
  it('breaks a road that crosses', () => {
    expect(cutAlong([[50, -50], [50, 50]], [course], 10)).toHaveLength(2)
  })
  it('leaves others as they are', () => {
    expect(cutAlong([[0, 40], [50, 40], [60, 60]], [course], 10)).toEqual([[[0, 40], [50, 40], [60, 60]]])
  })
})
