// One line from the coach: Claude writes it from the ride, Google Cloud Text-to-Speech says it.
// Only the numbers of the ride and names of places go out, never who is riding or coordinates.
import Anthropic from '@anthropic-ai/sdk'

const MAX_BODY = 4000
const TIMEOUT_MS = 10_000
const SYSTEM = `あなたはロードバイクのコーチ。室内のスマートトレーナーで実在の道を走っている人に、耳元で短く声をかける。

毎回、いまの出来事（cue）と走行状況（ride）が JSON で届く。cue について話す言葉だけを返す。

- 1〜2文、全体で50字以内。そのまま音声で読み上げるので、記号・絵文字・見出し・かぎかっこは使わない。単位は「キロ」「メートル」「ワット」「パーセント」と書く
- 落ち着いて頼れるコーチの口調。「です・ます」を基本に、具体的な助言か励ましをひとつ
- 数字は届いたものだけを使い、多くてもふたつ
- recent は直前に話した言葉。同じ言い回しを繰り返さない

cue の種類:
- climb: まもなく登り。長さと勾配を伝え、ペースの作り方を助言する。あと何メートルで始まるかは言わない
- top: 登りきった。ねぎらって、息の整え方や次に備えることを伝える
- km: その距離に着いた。lastKmSeconds は直近1キロにかかった秒数
- last-km: 残り1キロ
- finish: 走り終えた。全体をひとことで振り返り、クールダウンを勧める
- power-down / power-up: 直近30秒のパワーが、それまでより下がった / 上がった。責めない
- heart-up: 心拍が上がってきた。少し楽にする方法を伝える。診断めいたことは言わない
- place: name という場所のそば（type は種類）。確かに知っている有名な事実があれば添える。なければ名前だけを自然に織り込み、由来や歴史を作らない`

let client: Anthropic | undefined

async function write(body: string): Promise<string> {
  // Finds ANTHROPIC_API_KEY, or the sign-in from `ant auth login`
  client ??= new Anthropic({ timeout: TIMEOUT_MS, maxRetries: 0 })
  const res = await client.beta.messages.create({
    model: 'claude-opus-5-6',
    max_tokens: 2000,
    output_config: { effort: 'low' },
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    system: SYSTEM,
    messages: [{ role: 'user', content: body }],
  })
  const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('').trim()
  if (res.stop_reason !== 'end_turn' || !text) throw new Error(`no line (${res.stop_reason})`)
  return text
}

async function speak(text: string, key: string, voice: string): Promise<string> {
  const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ input: { text }, voice: { languageCode: 'ja-JP', name: voice }, audioConfig: { audioEncoding: 'MP3' } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`Google answered ${res.status}`)
  return ((await res.json()) as { audioContent: string }).audioContent
}

export default defineEventHandler(async (event) => {
  const { googleTtsApiKey, coachVoice } = useRuntimeConfig(event)
  if (!googleTtsApiKey) throw createError({ statusCode: 503, statusMessage: 'NUXT_GOOGLE_TTS_API_KEY is not set' })
  // Each call costs money. Other sites can't send this type here without a preflight, which fails
  if (!getHeader(event, 'content-type')?.startsWith('application/json')) throw createError({ statusCode: 415, statusMessage: 'JSON only' })
  const body = (await readRawBody(event)) ?? ''
  if (!body || body.length > MAX_BODY) throw createError({ statusCode: 400, statusMessage: 'Bad request' })

  const text = await write(body).catch((e: Error) => {
    console.warn('Claude:', e.message)
    throw createError({ statusCode: 502, statusMessage: e instanceof Anthropic.APIError && e.status ? `Claude answered ${e.status}` : 'Claude could not write a line' })
  })
  const audio = await speak(text, googleTtsApiKey, coachVoice).catch((e: Error) => {
    console.warn('Text-to-Speech:', e.message)
    throw createError({ statusCode: 502, statusMessage: 'Text-to-Speech failed' })
  })
  return { text, audio }
})
