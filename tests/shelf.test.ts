import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { shelf } from '../app/lib/shelf'

interface Item { id: string; at: number }
function setup() {
  const db = new Map<string, Item>([['a', { id: 'a', at: 2 }], ['b', { id: 'b', at: 1 }]])
  const list = shelf<Item>({ all: async () => [...db.values()], put: async (v) => db.set(v.id, v), remove: async (id) => db.delete(id), newest: (v) => v.at })
  return { db, list, ids: () => list.items.value.map((v) => v.id) }
}

describe('shelf', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('deletes at once, but shows it for ten seconds more', async () => {
    const { db, list, ids } = setup()
    await list.load()
    await list.remove(list.items.value[0]!)
    expect([...db.keys()]).toEqual(['b'])
    vi.advanceTimersByTime(9000)
    await list.load() // as after saving something else
    expect(ids()).toEqual(['a', 'b'])
    vi.advanceTimersByTime(1000)
    expect(ids()).toEqual(['b'])
  })
  it('puts it back for good', async () => {
    const { db, list, ids } = setup()
    await list.load()
    const a = list.items.value[0]!
    await list.remove(a)
    await list.restore(a)
    vi.advanceTimersByTime(20_000)
    expect(db.get('a')).toBe(a)
    expect(ids()).toEqual(['a', 'b'])
    expect(list.gone.size).toBe(0)
  })
  it('can undo one of two', async () => {
    const { db, list, ids } = setup()
    await list.load()
    const [a, b] = list.items.value as [Item, Item]
    await list.remove(a)
    await list.remove(b)
    await list.restore(b)
    vi.advanceTimersByTime(10_000)
    expect(ids()).toEqual(['b'])
    expect([...db.keys()]).toEqual(['b'])
  })
})
