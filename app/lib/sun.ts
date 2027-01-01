// Where the sun is, to a fraction of a degree: enough to light a road by
// (the low-precision formulae of the Astronomical Almanac)
import type { LngLat } from './geo'
import { DUSK, type Light } from './light'

const RAD = Math.PI / 180

/** Degrees above the horizon, and clockwise from north */
export function sunAt(date: Date, [lng, lat]: LngLat): { altitude: number; azimuth: number } {
  const n = date.getTime() / 86_400_000 - 10_957.5 // days since noon on 1 January 2000, UTC
  const mean = (280.46 + 0.9856474 * n) * RAD
  const g = (357.528 + 0.9856003 * n) * RAD
  const ecliptic = mean + (1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * RAD
  const tilt = (23.439 - 4e-7 * n) * RAD
  const ascension = Math.atan2(Math.cos(tilt) * Math.sin(ecliptic), Math.cos(ecliptic))
  const declination = Math.asin(Math.sin(tilt) * Math.sin(ecliptic))
  const hour = ((18.697374558 + 24.06570982441908 * n) * 15 + lng) * RAD - ascension
  const up = Math.sin(lat * RAD) * Math.sin(declination) + Math.cos(lat * RAD) * Math.cos(declination) * Math.cos(hour)
  const azimuth = Math.atan2(-Math.cos(declination) * Math.sin(hour), Math.sin(declination) * Math.cos(lat * RAD) - Math.cos(declination) * Math.sin(lat * RAD) * Math.cos(hour)) / RAD
  return { altitude: Math.asin(up) / RAD, azimuth: (azimuth + 360) % 360 }
}

const ramp = (x: number, from: number, to: number) => {
  const t = Math.max(0, Math.min(1, (x - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** The light there, then. The evening goes through dusk; the morning is a day of its own from sunrise on, pale gold and not red */
export function lightAt(date: Date, place: LngLat): Light {
  const { altitude, azimuth } = sunAt(date, place)
  const east = azimuth < 180
  const day = east ? ramp(altitude, -4, 5) : ramp(altitude, 3, 14)
  const dawn = east ? 1 - ramp(altitude, 10, 26) : 0
  const night = ramp(altitude, -2, -12)
  // Kept a little up, as in the dusk of our own, so walls that face it catch it
  const up = Math.max(altitude, 20) * RAD
  const sun: Light['sun'] = night === 1 ? DUSK.sun : [Math.sin(azimuth * RAD) * Math.cos(up), Math.sin(up), -Math.cos(azimuth * RAD) * Math.cos(up)]
  return { dusk: Math.max(0, 1 - day - night), day: Math.min(day, 1 - night), night, dawn, sun }
}
