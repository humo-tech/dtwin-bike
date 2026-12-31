// One line from the coach: Gemini writes it from the ride, Google Cloud Text-to-Speech says it.
// Only the numbers of the ride and names of places go out, never who is riding or coordinates.

// The second stands in when the first is overloaded, as it is now and then; the bigger Flash
// models are so more often. It retires on 2027-05-07, after which the first simply gets another go
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']
const MAX_BODY = 4000
const TIMEOUT_MS = 10_000
/** For one try, and for starting another: a line that comes late is dropped by the page */
const WRITE_MS = 5000
const RETRY_MS = 7000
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

interface Answer {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[]
  promptFeedback?: { blockReason?: string }
}

/** Gone in a moment, unlike a wrong key */
class Busy extends Error {}

async function write(body: string, key: string): Promise<string> {
  const from = Date.now()
  let busy: Busy | undefined
  for (const model of MODELS) {
    if (Date.now() - from > RETRY_MS) break
    try {
      return await ask(model, body, key)
    } catch (e) {
      if (!busy && !(e instanceof Busy)) throw e
      busy ??= e as Busy
      console.warn(`Gemini: ${model} ${(e as Error).message}`)
    }
  }
  throw busy!
}

async function ask(model: string, body: string, key: string): Promise<string> {
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: 'user', parts: [{ text: body }] }],
      // The limit counts thinking too
      generationConfig: { maxOutputTokens: 1000, thinkingConfig: { thinkingLevel: 'MINIMAL' } },
    }),
    signal: AbortSignal.timeout(WRITE_MS),
  }).catch((e: Error) => {
    throw new Busy(e.name === 'TimeoutError' ? 'took too long' : e.message)
  })
  if (!res.ok) throw new (res.status === 429 || res.status >= 500 ? Busy : Error)(`answered ${res.status}`)
  const { candidates, promptFeedback } = (await res.json()) as Answer
  const said = candidates?.[0]
  const text = (said?.content?.parts ?? []).flatMap((p) => (p.text && !p.thought ? [p.text] : [])).join('').trim()
    // Now and then it counts its characters, or tries again below
    .split('\n')[0]!.replace(/[（(]\d+文?字[）)]/g, '').replace(/^「(.*)」$/, '$1').trim()
  if (said?.finishReason !== 'STOP' || !text) throw new Error(`no line (${promptFeedback?.blockReason ?? said?.finishReason})`)
  return text
}

async function speak(text: string, key: string, voice: string): Promise<string> {
  const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ input: { text }, voice: { languageCode: 'ja-JP', name: voice }, audioConfig: { audioEncoding: 'MP3' } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`answered ${res.status}`)
  return ((await res.json()) as { audioContent: string }).audioContent
}

export default defineEventHandler(async (event) => {
  const { geminiApiKey, googleTtsApiKey, coachVoice } = useRuntimeConfig(event)
  if (!geminiApiKey || !googleTtsApiKey) throw createError({ statusCode: 503, statusMessage: 'NUXT_GEMINI_API_KEY or NUXT_GOOGLE_TTS_API_KEY is not set' })
  // Each call costs money. Other sites can't send this type here without a preflight, which fails
  if (!getHeader(event, 'content-type')?.startsWith('application/json')) throw createError({ statusCode: 415, statusMessage: 'JSON only' })
  const body = (await readRawBody(event)) ?? ''
  if (!body || body.length > MAX_BODY) throw createError({ statusCode: 400, statusMessage: 'Bad request' })

  const text = await write(body, geminiApiKey).catch((e: Error) => {
    console.warn('Gemini:', e.message)
    throw createError({ statusCode: e instanceof Busy ? 503 : 502, statusMessage: e.message.startsWith('answered') ? `Gemini ${e.message}` : 'Gemini could not write a line' })
  })
  const audio = await speak(text, googleTtsApiKey, coachVoice).catch((e: Error) => {
    console.warn('Text-to-Speech:', e.message)
    throw createError({ statusCode: 502, statusMessage: e.message.startsWith('answered') ? `Text-to-Speech ${e.message}` : 'Text-to-Speech failed' })
  })
  return { text, audio }
})
