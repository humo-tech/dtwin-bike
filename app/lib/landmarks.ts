// Names along the way, from the map's own tiles: sights, stations, shrines, lakes, peaks, districts
import { pointAt, type Course } from './course'
import { distance, type LngLat } from './geo'
import { pathHeading } from './roadPath'
import { N, tilesRound, vectorTile } from './tiles'

export interface Landmark {
  name: string
  type: string
  /** Metres along the course where it's closest */
  s: number
  at: LngLat
  /** Metres from the course there */
  off: number
  /** Which hand it's on; not said when it's as good as on the road */
  side?: '左' | '右'
  /** Which to mention, when there are several */
  weight: number
}

type Kind = [type: string, weight: number, withinM: number]
const POI: Record<string, Kind> = {
  attraction: ['名所', 5, 120],
  castle: ['城', 5, 250],
  ruins: ['史跡', 4, 120],
  monument: ['記念碑', 4, 80],
  museum: ['博物館', 4, 100],
  stadium: ['競技場', 4, 200],
  zoo: ['動物園', 4, 200],
  aquarium: ['水族館', 4, 150],
  railway: ['駅', 3, 120],
  park: ['公園', 2, 80],
  shinto: ['神社', 2, 70],
  buddhist: ['寺', 2, 70],
}
const OTHER: Record<string, Kind> = { mountain_peak: ['山', 4, 700], water_name: ['湖や池', 4, 300], place: ['地区', 1, 200] }
const DISTRICTS = new Set(['town', 'village', 'suburb', 'quarter', 'neighbourhood'])

export const kindOf = (layer: string, p: Record<string, unknown>): Kind | undefined =>
  layer === 'poi' ? POI[classOf(p)] : layer !== 'place' || DISTRICTS.has(String(p.class)) ? OTHER[layer] : undefined

const BESIDE_M = 12
/** Which hand `p` is on for whoever rides past it at `s` */
export function sideOf(c: Course, s: number, p: LngLat): Landmark['side'] {
  const [here, [e, n]] = [pointAt(c, s), pathHeading(c, s)]
  const right = (p[0] - here[0]) * Math.cos((here[1] * Math.PI) / 180) * 111_195 * n - (p[1] - here[1]) * 111_195 * e
  return Math.abs(right) < BESIDE_M ? undefined : right > 0 ? '右' : '左'
}

/** The tiles' classes, but for two that hold unlike things: a shrine and a temple, a castle and the site of some house */
const classOf = (p: Record<string, unknown>) => String(p.class === 'place_of_worship' || (p.class === 'castle' && p.subclass !== 'castle') ? p.subclass : p.class)

/** What's beside the course between two distances */
export async function findLandmarks(c: Course, from: number, to: number): Promise<Landmark[]> {
  const stops: { s: number; p: LngLat }[] = []
  for (let s = Math.max(0, from); s <= Math.min(c.length, to); s += 30) stops.push({ s, p: pointAt(c, s) })
  const found = new Map<string, Landmark>()
  for (const [x, y] of tilesRound(stops.map((o) => o.p))) {
    const tile = await vectorTile(x, y)
    for (const name of ['poi', ...Object.keys(OTHER)]) {
      const layer = tile.layers[name]
      for (let i = 0; i < (layer?.length ?? 0); i++) {
        const f = layer!.feature(i)
        const kind = kindOf(name, f.properties)
        const label = f.properties['name:ja'] ?? f.properties.name
        const at = f.loadGeometry()[0]?.[0]
        if (!kind || !label || !at) continue
        const lng = ((x + at.x / layer!.extent) / N) * 360 - 180
        const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + at.y / layer!.extent)) / N))) * 180) / Math.PI
        let near = Infinity
        let s = 0
        for (const o of stops) {
          const d = distance(o.p, [lng, lat])
          if (d < near) [near, s] = [d, o.s]
        }
        if (near > kind[2] || found.has(String(label))) continue
        found.set(String(label), { name: String(label), type: kind[0], s, at: [lng, lat], off: near, side: sideOf(c, s, [lng, lat]), weight: kind[1] })
      }
    }
  }
  return [...found.values()]
}
