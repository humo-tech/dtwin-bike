import { encodeRide } from './fit'
import { rides, type SavedRide } from './store'

/** Sends a ride to intervals.icu, and remembers that it's there */
export async function uploadRide(ride: SavedRide): Promise<SavedRide> {
  const { id } = await $fetch<{ id: string }>('/api/intervals/activities', {
    method: 'POST',
    query: { name: ride.name, id: ride.id },
    headers: { 'Content-Type': 'application/vnd.ant.fit' },
    body: new Blob([encodeRide(ride.samples, ride.climb) as Uint8Array<ArrayBuffer>]),
  })
  const sent = { ...ride, intervalsId: id }
  await rides.put(sent)
  return sent
}
