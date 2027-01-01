// What tells one country from another beside the road: the furniture of the street, its houses, its plants and its air.
// The words on the signs are in `signWords.ts`
import type { LngLat } from './geo'
import { countryAt } from './signWords'
import type { Plant } from './verge'

type Rgb = [number, number, number]
type Four = [Rgb, Rgb, Rgb, Rgb]

export interface Region {
  name: 'jp' | 'uk' | 'other'
  /** The yellow line of bumps along the pavement */
  guide: boolean
  /** Concrete lids on the gutter of a lane */
  lids: boolean
  /** The middle line of a main road is yellow, not white */
  yellowLine: boolean
  /** Poles, and the wires between them */
  poles: boolean
  machines: boolean
  /** Yellow diamonds and arrows; or red triangles, and white arrows on black */
  signs: 'yellow' | 'british'
  /** On an arm over the road, or a lantern on a post */
  lamp: 'arm' | 'lantern'
  /** Of houses, blocks and towers; linear, as the shaders want them */
  walls: { house: Four; block: Four; tower: Four }
  roofs: Four
  /** 1: bricks with their mortar; 0: plaster and panels */
  brick: number
  /** 1: rolled tiles; 0: flat ones, or slates */
  rolls: number
  /** The pavement's stones, from dark to light */
  paving: [Rgb, Rgb]
  /** What grows in place of plants that don't belong */
  instead: Partial<Record<Plant, Plant>>
  /** The sky by day, if it's not as clear as ours */
  air: { zenith?: string; horizon?: string; fog?: string }
}

export const JAPAN: Region = {
  name: 'jp',
  guide: true,
  lids: true,
  yellowLine: true,
  poles: true,
  machines: true,
  signs: 'yellow',
  lamp: 'arm',
  walls: {
    house: [[0.62, 0.5, 0.46], [0.5, 0.46, 0.58], [0.66, 0.42, 0.46], [0.38, 0.48, 0.54]],
    block: [[0.42, 0.34, 0.44], [0.32, 0.32, 0.48], [0.5, 0.33, 0.33], [0.28, 0.37, 0.43]],
    tower: [[0.1, 0.15, 0.3], [0.14, 0.12, 0.3], [0.08, 0.19, 0.3], [0.24, 0.18, 0.32]],
  },
  roofs: [[0.1, 0.13, 0.24], [0.34, 0.11, 0.1], [0.07, 0.22, 0.24], [0.17, 0.12, 0.22]],
  brick: 0,
  rolls: 1,
  paving: [[0.22, 0.19, 0.25], [0.34, 0.27, 0.3]],
  instead: {},
  air: {},
}

export const OTHER: Region = {
  ...JAPAN,
  name: 'other',
  guide: false,
  lids: false,
  yellowLine: false,
  poles: false,
  machines: false,
  instead: { sasa: 'fern', bamboo: 'fern', pampas: 'grass' },
}

export const BRITAIN: Region = {
  ...OTHER,
  name: 'uk',
  signs: 'british',
  lamp: 'lantern',
  walls: {
    // Red brick, London's yellow, stucco, and brick gone dark
    house: [[0.38, 0.17, 0.115], [0.5, 0.39, 0.23], [0.7, 0.67, 0.6], [0.28, 0.18, 0.14]],
    block: [[0.4, 0.18, 0.125], [0.46, 0.36, 0.22], [0.58, 0.55, 0.47], [0.26, 0.18, 0.15]],
    tower: [[0.12, 0.16, 0.22], [0.2, 0.21, 0.23], [0.1, 0.18, 0.24], [0.3, 0.27, 0.24]],
  },
  roofs: [[0.1, 0.11, 0.14], [0.14, 0.14, 0.16], [0.25, 0.115, 0.08], [0.08, 0.09, 0.11]],
  brick: 1,
  rolls: 0,
  paving: [[0.24, 0.235, 0.24], [0.33, 0.32, 0.31]],
  instead: { ...OTHER.instead, cosmos: 'flower', sunflower: 'flower' },
  air: { zenith: '#5a90c6', horizon: '#c2d2dd', fog: '#b3c3cf' },
}

const BRITISH = new Set(['GB', 'IM', 'JE', 'GG', 'GI'])
/** Where wires hang over the streets of towns too */
const WIRED = new Set('KR TW US CA MX BR AR CL CO PE PH TH VN ID MY IN KE ZA AU NZ'.split(' '))
/** Where the middle line is yellow */
const YELLOW = new Set('KR TW CN US CA MX BR AR CL CO PE PH TH VN'.split(' '))

export function regionOf(country: string | null | undefined): Region {
  if (country === 'JP') return JAPAN
  if (BRITISH.has(country ?? '')) return BRITAIN
  return { ...OTHER, poles: WIRED.has(country ?? ''), yellowLine: YELLOW.has(country ?? '') }
}

/** The region a course is in, by where it starts */
export async function regionAt(at: LngLat): Promise<Region> {
  try {
    return regionOf(await countryAt(at))
  } catch (e) {
    console.warn('Could not tell the country', e)
    return regionOf(null)
  }
}
