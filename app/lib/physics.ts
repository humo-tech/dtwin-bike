const G = 9.81
const RHO = 1.225

export interface Rider {
  /** Rider and bike, kg */
  mass: number
  crr: number
  cda: number
}

/** Speed (m/s) after `dt` seconds at `power` watts on a slope of `grade` % */
export function nextSpeed(v: number, power: number, grade: number, dt: number, rider: Rider): number {
  const theta = Math.atan(grade / 100)
  const drive = power / Math.max(v, 1.5)
  const resist = rider.mass * G * (rider.crr * Math.cos(theta) + Math.sin(theta)) + 0.5 * RHO * rider.cda * v * v
  return Math.max(0, v + ((drive - resist) / rider.mass) * dt)
}
