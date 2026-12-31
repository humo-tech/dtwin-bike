// Garmin's Personal API: your own data, read only. The key stays on this server; it's exchanged
// for a 24 h bearer token (a bare JWT in the response body).
// Reference: https://github.com/garmin/connect-personal-api-python
import type { H3Event } from 'h3'

const BASE = 'https://personal.connectapi.garmin.com'
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'

let token: { value: string; expiresAt: number } | undefined

async function bearer(apiKey: string): Promise<string> {
  if (token && token.expiresAt - Date.now() > 3600_000) return token.value
  const res = await fetch(BASE + TOKEN_PATH, { method: 'POST', headers: { Accept: '*/*', Authorization: `ApiKey ${apiKey}` } })
  if (!res.ok) throw createError({ statusCode: 502, statusMessage: `Garmin token exchange failed (${res.status})` })
  const value = (await res.text()).trim()
  const payload = JSON.parse(Buffer.from(value.split('.')[1] ?? '', 'base64url').toString() || '{}')
  token = { value, expiresAt: (payload.exp ?? 0) * 1000 }
  return value
}

export async function garmin(event: H3Event, path: string, accept: string): Promise<Response> {
  const { garminApiKey } = useRuntimeConfig(event)
  if (!garminApiKey) throw createError({ statusCode: 503, statusMessage: 'NUXT_GARMIN_API_KEY is not set' })
  const res = await fetch(BASE + path, { headers: { Accept: accept, Authorization: `Bearer ${await bearer(garminApiKey)}` } })
  if (res.status === 401) token = undefined
  if (!res.ok) throw createError({ statusCode: res.status === 429 ? 429 : 502, statusMessage: `Garmin answered ${res.status}` })
  return res
}
