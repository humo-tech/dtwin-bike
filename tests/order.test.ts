import { expect, it } from 'vitest'
import { few, ORDERS } from '../app/lib/order'
import type { SavedRoute } from '../app/lib/store'

const route = (name: string, createdAt: number, length: number, climb: number) => ({ id: name, name, createdAt, course: { length, climb } }) as SavedRoute
const list = [route('峠10', 1, 30, 900), route('峠2', 3, 10, 50), route('あさひ', 2, 20, 1200)]
const by = (o: keyof typeof ORDERS) => [...list].sort(ORDERS[o].by).map((r) => r.name)

it('puts the routes in order', () => {
  expect(by('newest')).toEqual(['峠2', 'あさひ', '峠10'])
  expect(by('oldest')).toEqual(['峠10', 'あさひ', '峠2'])
  expect(by('name')).toEqual(['あさひ', '峠2', '峠10'])
  expect(by('longest')).toEqual(['峠10', 'あさひ', '峠2'])
  expect(by('shortest')).toEqual(['峠2', 'あさひ', '峠10'])
  expect(by('climb')).toEqual(['あさひ', '峠10', '峠2'])
})
it('shows a few, and the one in use', () => {
  expect(few([1, 2, 3, 4, 5], 2)).toEqual([1, 2])
  expect(few([1, 2, 3, 4, 5], 2, (v) => v === 4)).toEqual([1, 2, 4])
})
