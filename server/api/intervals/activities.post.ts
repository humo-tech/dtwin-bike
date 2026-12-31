// A finished ride, as FIT, into the key owner's intervals.icu account.
// Reference: https://intervals.icu/api-docs.html (uploadActivity)
export default defineEventHandler(async (event) => {
  const { intervalsApiKey } = useRuntimeConfig(event)
  if (!intervalsApiKey) throw createError({ statusCode: 503, statusMessage: 'NUXT_INTERVALS_API_KEY is not set' })
  // A page elsewhere can't send this type without a preflight, which nothing here answers
  if (getHeader(event, 'content-type') !== 'application/vnd.ant.fit') throw createError({ statusCode: 415, statusMessage: 'Not a FIT file' })
  const fit = await readRawBody(event, false)
  if (!fit?.length) throw createError({ statusCode: 400, statusMessage: 'Empty file' })

  const { name, id } = getQuery(event)
  const query = new URLSearchParams({ name: String(name ?? 'dtwin bike'), external_id: String(id ?? '') })
  const form = new FormData()
  form.set('file', new Blob([new Uint8Array(fit)]), 'ride.fit')
  // Athlete 0 is whoever the key belongs to; the same file twice is recognised there
  const res = await fetch(`https://intervals.icu/api/v1/athlete/0/activities?${query}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${Buffer.from(`API_KEY:${intervalsApiKey}`).toString('base64')}` },
    body: form,
  })
  if (!res.ok) throw createError({ statusCode: res.status === 429 ? 429 : 502, statusMessage: `intervals.icu answered ${res.status}` })
  const made = (await res.json()) as { id?: string; activities?: { id?: string }[] }
  return { id: String(made.activities?.[0]?.id ?? made.id ?? '') }
})
