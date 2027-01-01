// The one answer to "is this on a road": every carriageway that's drawn round the ridden one, as one shape with its
// corners rounded, as `sideStreets.ts` lays them. Whatever stands or grows by the road asks here first
import type { Line, XY } from './crossroads'
import { surveyor, type Way } from './junction'
import { nearestRow, ridden, riddenNext, stationsOf, type Spine } from './spine'

/** `d`: metres from the nearest carriageway's edge, negative on it; `other`: whether that's another street's */
export type Carriageway = (p: XY) => { d: number; other: boolean }

/** `breathe` is called every few milliseconds, and may take its time */
export async function carriageways(spine: Spine, lines: Line[], passes: Line[], breathe: () => Promise<void> = async () => {}): Promise<Carriageway> {
  const bare = (pts: XY[], half: number[]): Way => ({ pts, along: pts.map(() => 0), half, height: pts.map(() => [0, 0]), walk: pts.map(() => [0, 0]) })
  const ways: Way[] = [{ ...bare(spine.at, spine.half), ours: true }]
  for (const l of passes) ways.push(bare(l.pts, l.pts.map(() => l.profile.width / 2)))
  let since = performance.now()
  for (const l of lines) {
    if (l.brunnel === 'tunnel' || l.profile.kind === 'path') continue
    const half = l.profile.width / 2
    let run: XY[] = []
    const close = () => {
      if (run.length > 1) ways.push(bare(run, run.map(() => half)))
      run = []
    }
    for (const { p, h } of stationsOf(l)) {
      const { row, d } = nearestRow(spine, p)
      // The ridden road itself is drawn where it's ridden, not where the map has it
      if (!ridden(spine, h, half, d, row) && !riddenNext(spine, p, h, half)) {
        run.push(p)
        continue
      }
      // Up to its edge, as the street is drawn
      if (run.length) run.push(p)
      close()
    }
    close()
    if (performance.now() - since < 5) continue
    await breathe()
    since = performance.now()
  }
  const survey = surveyor(ways)
  return (p) => {
    const place = survey(p)
    return place ? { d: place.d, other: !place.near.way.ours } : { d: Infinity, other: false }
  }
}
