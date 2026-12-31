export default defineEventHandler(async (event) => {
  const start = Math.max(0, Math.trunc(Number(getQuery(event).start)) || 0)
  const res = await garmin(event, `/activitylist-service/activities/search/activities?start=${start}&limit=30`, 'application/json')
  const list = (await res.json()) as Record<string, unknown>[]
  // Only what the list shows leaves the server
  return list.map((a) => ({
    id: Number(a.activityId),
    name: String(a.activityName ?? ''),
    date: String(a.startTimeLocal ?? ''),
    metres: typeof a.distance === 'number' ? a.distance : undefined,
  }))
})
