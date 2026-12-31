// Where a road leaves the ground
export const DECK = 0.9

/** Runs of true, as [from, to] indices: short gaps closed, short runs dropped */
export function runsOf(flags: boolean[], gap: number, least: number): [number, number][] {
  const out: [number, number][] = []
  flags.forEach((on, i) => {
    if (!on) return
    const last = out.at(-1)
    if (last && i - last[1] <= gap + 1) last[1] = i
    else out.push([i, i])
  })
  return out.filter(([a, b]) => b - a + 1 >= least)
}
