import { expect, it } from 'vitest'
import { offset, type LngLat } from '../app/lib/geo'
import { isOutline, missed, readPoints, thinned, withoutSpurs } from '../app/lib/outline'

const A: LngLat = [139.1, 35.23]
const at = (e: number, n: number) => offset(A, e, n)

it('tells a few rough points from a recorded track', () => {
  expect(isOutline([at(0, 0), at(900, 0), at(900, 2000)])).toBe(true)
  // A pause in the recording doesn't make it an outline
  expect(isOutline([at(0, 0), at(10, 0), at(20, 0), at(3000, 0), at(3010, 0)])).toBe(false)
})

it('reads coordinates, either way round where that is plain', () => {
  const want = [[139.1, 35.23], [139.05, 35.25]]
  expect(readPoints('35.23, 139.1\n\n35.25 139.05\n')).toEqual(want)
  expect(readPoints('name,lat,lng\nstart,35.23,139.1\ngoal,35.25,139.05')).toEqual(want)
  expect(readPoints('139.1,35.23;139.05,35.25')).toEqual(want)
  expect(() => readPoints('小田原から箱根')).toThrow('座標')
})

it('reads the stops of a Google Maps directions link', () => {
  const named = '!4m14!4m13!1m5!1m1!1s0x1:0x2!2m2!1d139.1!2d35.23!1m5!1m1!1s0x3:0x4!2m2!1d139.05!2d35.25!3e0'
  expect(readPoints('https://www.google.com/maps/dir/35.23,139.1/35.25,139.05/@35.2,139.1,13z')).toEqual([[139.1, 35.23], [139.05, 35.25]])
  expect(readPoints(`https://www.google.com/maps/dir/%E5%B0%8F%E7%94%B0%E5%8E%9F/%E7%AE%B1%E6%A0%B9/@35.24,139.07,13z/data=${named}`)).toEqual([[139.1, 35.23], [139.05, 35.25]])
  expect(readPoints(`https://www.google.com/maps/dir/35.2,139.2/X/Y/@35.24,139.07,13z/data=${named}`)).toEqual([[139.2, 35.2], [139.1, 35.23], [139.05, 35.25]])
  expect(() => readPoints('https://maps.app.goo.gl/abc')).toThrow('短縮')
})

it('keeps the points that make the shape', () => {
  const many = [...Array.from({ length: 50 }, (_, i) => at(i * 300, 0)), ...Array.from({ length: 50 }, (_, i) => at(49 * 300, (i + 1) * 300))]
  const few = thinned(many, 3)
  expect(few).toEqual([many[0], many[49], many[99]])
  expect(thinned(many.slice(0, 5))).toHaveLength(5)
})

it('cuts short trips up a side street, not the ride out and back', () => {
  const road = [at(0, 0), at(500, 0), at(1000, 0)]
  const spur = [at(500, 60), at(500, 120)]
  expect(withoutSpurs([road[0]!, road[1]!, ...spur, spur[0]!, road[1]!, road[2]!])).toEqual(road)
  const far = [road[0]!, road[1]!, at(500, 900), road[1]!, road[2]!]
  expect(withoutSpurs(far)).toEqual(far)
  const back = [at(0, 0), at(100, 0), at(0, 0)]
  expect(withoutSpurs(back)).toEqual(back)
})

it('names the points a route does not come near', () => {
  expect(missed([at(0, 0), at(2000, 0)], [at(0, 30), at(1000, 450), at(2000, 0)])).toEqual([1])
})
