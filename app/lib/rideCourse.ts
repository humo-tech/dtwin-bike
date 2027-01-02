// What a recorded ride is played over on: a saved route it went along, or its own track
import { buildCourse } from './buildCourse'
import type { Course } from './course'
import { laidOnRoads } from './matching'
import { lineOf, suits } from './replay'
import { rides, routes, type SavedRide, type SavedRoute } from './store'

/** The saved routes the ride went along, that which it was ridden on first */
export const plansFor = (ride: SavedRide, all: SavedRoute[]) =>
  all.filter((r) => suits(r.course, ride.samples)).sort((a, b) => Number(b.id === ride.routeId) - Number(a.id === ride.routeId))

/** With a course out of its own track. What the app wrote (`own`) lies on the roads already */
export async function withTrack(ride: SavedRide, own: boolean, signal?: AbortSignal): Promise<SavedRide> {
  if (ride.course) return ride
  const line = lineOf(ride.samples)
  const roads = own ? undefined : await laidOnRoads(line, signal)
  return { ...ride, course: await buildCourse(roads?.line ?? line, signal) }
}

/** The ride to play over, the course to do it on, and which others there are to choose from */
export async function toPlay(id: string): Promise<{ ride: SavedRide; plans: SavedRoute[]; plan?: SavedRoute; course: Course } | undefined> {
  const ride = await rides.get(id)
  if (!ride) return
  const plans = plansFor(ride, await routes.all())
  const plan = ride.planned || !ride.course ? plans[0] : undefined
  const course = plan?.course ?? ride.course
  return course && { ride, plans, plan, course }
}
