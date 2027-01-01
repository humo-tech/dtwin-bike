const G = 9.81
const RHO = 1.225

export interface Rider {
  /** Rider and bike, kg */
  mass: number
  crr: number
  cda: number
}

/** What the rider feels of it, m/s: from ahead, and across */
export interface Felt {
  head: number
  cross: number
}
const CALM: Felt = { head: 0, cross: 0 }

/** The air's push against the rider, in newtons; a strong wind from behind makes it negative */
const drag = (v: number, { head, cross }: Felt, cda: number) => 0.5 * RHO * cda * Math.hypot(v + head, cross) * (v + head)

/** Speed (m/s) after `dt` seconds at `power` watts on a slope of `grade` % */
export function nextSpeed(v: number, power: number, grade: number, dt: number, rider: Rider, wind = CALM): number {
  const theta = Math.atan(grade / 100)
  const drive = power / Math.max(v, 1.5)
  const resist = rider.mass * G * (rider.crr * Math.cos(theta) + Math.sin(theta)) + drag(v, wind, rider.cda)
  return Math.max(0, v + ((drive - resist) / rider.mass) * dt)
}

/** The slope (%) that holds the rider back as much as the wind does: many trainers only know slopes */
export const windGrade = (v: number, wind: Felt, rider: Rider) => ((drag(v, wind, rider.cda) - drag(v, CALM, rider.cda)) / (rider.mass * G)) * 100
