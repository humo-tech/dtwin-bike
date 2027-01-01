import { Busy, coachLine } from '#shared/coachLine'

const MAX_BODY = 4000

export default defineEventHandler(async (event) => {
  const { geminiApiKey, googleTtsApiKey, coachVoice } = useRuntimeConfig(event)
  if (!geminiApiKey || !googleTtsApiKey) throw createError({ statusCode: 503, statusMessage: 'NUXT_GEMINI_API_KEY or NUXT_GOOGLE_TTS_API_KEY is not set' })
  // Each call costs money. Other sites can't send this type here without a preflight, which fails
  if (!getHeader(event, 'content-type')?.startsWith('application/json')) throw createError({ statusCode: 415, statusMessage: 'JSON only' })
  const body = (await readRawBody(event)) ?? ''
  if (!body || body.length > MAX_BODY) throw createError({ statusCode: 400, statusMessage: 'Bad request' })

  // It was once the whole name of a Chirp voice
  const voice = coachVoice.split('-').at(-1)!
  return coachLine(body, { gemini: geminiApiKey, tts: googleTtsApiKey }, voice).catch((e: Error) => {
    throw createError({ statusCode: e instanceof Busy ? 503 : 502, statusMessage: e.message })
  })
})
