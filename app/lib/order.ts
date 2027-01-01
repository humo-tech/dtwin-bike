// The ways to put the saved routes in order
import type { SavedRoute } from './store'

export const ORDERS = {
  newest: { label: '新しい順', by: (a, b) => b.createdAt - a.createdAt },
  oldest: { label: '古い順', by: (a, b) => a.createdAt - b.createdAt },
  name: { label: '名前順', by: (a, b) => a.name.localeCompare(b.name, 'ja', { numeric: true }) },
  longest: { label: '長い順', by: (a, b) => b.course.length - a.course.length },
  shortest: { label: '短い順', by: (a, b) => a.course.length - b.course.length },
  climb: { label: '登りが多い順', by: (a, b) => b.course.climb - a.course.climb },
} satisfies Record<string, { label: string; by: (a: SavedRoute, b: SavedRoute) => number }>
export type Order = keyof typeof ORDERS

/** The first few, and those that must be seen wherever they come */
export const few = <T>(list: T[], n: number, keep: (v: T) => boolean = () => false) => list.filter((v, i) => i < n || keep(v))
