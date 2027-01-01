import { expect, it } from 'vitest'
import { readPlaces } from '../app/lib/places'

const feature = (name: string | undefined, at: [number, number], more = {}) => ({ geometry: { coordinates: at }, properties: { name, ...more } })

it('lists each place once, with what it lies in', () => {
  const found = readPlaces({
    features: [
      feature('道の駅 どうし', [138.9894, 35.5033], { state: '山梨県', county: '南都留郡', city: '道志村' }),
      feature('道の駅　どうし', [138.99, 35.5036], { state: '山梨県' }),
      feature('府中市', [139.48, 35.67], { state: '東京都', city: '府中市', extent: [139.44, 35.69, 139.51, 35.64] }),
      feature('府中市', [133.24, 34.57], { state: '広島県' }),
      feature(undefined, [139, 35]),
    ],
  })
  expect(found.map((p) => `${p.name}|${p.where}`)).toEqual(['道の駅 どうし|山梨県 南都留郡 道志村', '府中市|東京都', '府中市|広島県'])
  expect(found[1]!.extent).toEqual([139.44, 35.64, 139.51, 35.69])
  expect(readPlaces({})).toEqual([])
})
