import { expect, it } from 'vitest'
import { countryAt, WORDS, wordsFor } from '../app/lib/signWords'

it('tells the country from the place', async () => {
  const places: [string, number, number][] = [
    ['JP', 139.767, 35.681], ['US', -122.41, 37.775], ['US', -155.67, 20.02], ['FR', 6.07, 45.09], ['GB', -0.12, 51.5], ['KR', 126.98, 37.57],
    ['TW', 121.56, 25.03], ['HK', 114.17, 22.28], ['IT', 11.34, 46.5], ['CH', 8.54, 47.37], ['BE', 4.35, 50.85], ['ES', -3.7, 40.4],
  ]
  for (const [iso, lng, lat] of places) expect(await countryAt([lng, lat])).toBe(iso)
  expect(wordsFor(await countryAt([-150, 30]))).toBe(WORDS.any)
})

it('has eight signs in every language, and Japanese ones in Japan only', () => {
  for (const words of Object.values(WORDS)) expect(words.filter(Boolean)).toHaveLength(8)
  const kana = /[\p{Script=Hiragana}\p{Script=Katakana}]/u
  for (const [tongue, words] of Object.entries(WORDS)) expect(words.some((w) => kana.test(w))).toBe(tongue === 'ja')
  expect(wordsFor('JP')).toContain('居酒屋')
  expect(wordsFor('US')).toContain('DINER')
  expect(wordsFor('XX')).toBe(WORDS.any)
})

it('mixes the languages where there are two', () => {
  expect(wordsFor('BE')).toEqual(['CAFÉ', 'BOULANGERIE', 'BAR', 'LIBRAIRIE', 'BIOSCOOP', 'VÉLOS', 'HOTEL', 'PHARMACIE'])
})
