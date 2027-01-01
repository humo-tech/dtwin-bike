// One line from the coach: Gemini writes it from the ride and says it, as the moment asks. When it
// can't, Google Cloud Text-to-Speech does, in the same voice but with no say in the manner.
// Only the numbers of the ride and names of places go out, never who is riding or coordinates.

// The second stands in when the first is overloaded, as it is now and then; the bigger Flash
// models are so more often. It retires on 2027-05-07, after which the first simply gets another go
const MODELS = ['gemini-3.5-flash-lite', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite']
// On the free tier each may speak three times a minute and ten times a day
const SPEAKERS = ['gemini-3.8-flash-lite-tts', 'gemini-3.8-flash-tts']
const MAX_BODY = 4000
const TIMEOUT_MS = 10_000
/** For one try, and for starting another: a line that comes late is dropped by the page */
const WRITE_MS = 5000
const RETRY_MS = 7000
const SPEAK_MS = 5000
/** One that's over its limit isn't asked again for this long */
const REST_MS = 60_000
const STYLE = '元気いっぱいのスポーツコーチが、走っている相手に笑顔で声をかけるように。明るく高めのトーンで、はつらつと、抑揚を大きく、テンポよく。'
const MANNERS: Record<string, string> = {
  climb: 'これからの登りに向けて、気合いを入れて、さあ行こうと盛り上げるように',
  top: 'やったね、と大喜びで',
  lap: '軽快に、タイムをはっきりと、弾むように',
  'last-km': '最後のひと押し。熱く、背中を押すように',
  finish: '笑顔で、あたたかくねぎらって',
  'power-down': 'まだいける、と明るくやる気を引き出すように',
  'power-up': 'すごい、と興奮気味に楽しそうに',
  'heart-up': '明るさはそのままに、少しゆっくり、安心させるように',
  place: '景色を見つけて、ちょっとわくわくした様子で',
}
const SYSTEM = `あなたはロードバイクのコーチ。室内のスマートトレーナーで実在の道を走っている人に、耳元で短く声をかける。

毎回、いまの出来事（cue）と走行状況（ride）が JSON で届く。cue について話す言葉だけを返す。

- 1〜2文、全体で50字以内。そのまま音声で読み上げるので、記号・絵文字・見出し・かぎかっこは使わない。単位は「キロ」「メートル」「ワット」「パーセント」と書く
- 元気で明るく、頼れるコーチの話し言葉。原稿の読み上げに聞こえないよう、「です・ます」に「いいですね」「さあ」「ここからですよ」のような声かけを交ぜ、気持ちが乗るところは「！」にする。具体的な助言か励ましをひとつ
- 数字は届いたものだけを使い、多くてもふたつ
- recent は直前に話した言葉。同じ言い回しを繰り返さない

cue の種類:
- climb: まもなく登り。長さと勾配を伝え、ペースの作り方を助言する。あと何メートルで始まるかは言わない
- top: 登りきった。ねぎらって、息の整え方や次に備えることを伝える
- lap: 合計 km キロに着いた。lapTime は直近 lapKm キロのラップタイム。届いた「◯分◯秒」のまま必ず伝え、秒だけに直さない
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

interface Spoken {
  steps?: { type: string; content?: { type: string; data?: string; mime_type?: string }[] }[]
}

const resting = new Map<string, number>()

async function perform(text: string, manner: string, key: string, voice: string): Promise<string> {
  const from = Date.now()
  for (const model of SPEAKERS) {
    // After a slow failure there's no time for another
    if (Date.now() - from > 1500) break
    if ((resting.get(model) ?? 0) > from) continue
    try {
      return await act(model, text, manner, key, voice)
    } catch (e) {
      const { message } = e as Error
      if (message === 'answered 429') resting.set(model, Date.now() + REST_MS)
      console.warn(`Gemini: ${model} ${message}`)
    }
  }
  throw new Error('no speaker')
}

async function act(model: string, text: string, manner: string, key: string, voice: string): Promise<string> {
  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({
      model,
      store: false,
      input: [{ type: 'user_input', content: [{ type: 'text', text, annotations: [{ type: 'speech_metadata', style: STYLE + manner }] }] }],
      response_format: { type: 'audio', mime_type: 'audio/wav', sample_rate: 24000 },
      generation_config: { speech_config: [{ voice }] },
    }),
    signal: AbortSignal.timeout(SPEAK_MS),
  })
  if (!res.ok) throw new Error(`answered ${res.status}`)
  const { steps } = (await res.json()) as Spoken
  const audio = steps?.flatMap((s) => (s.type === 'model_output' ? s.content ?? [] : [])).findLast((c) => c.type === 'audio')?.data
  if (!audio) throw new Error('no audio')
  return `data:audio/wav;base64,${audio}`
}

async function read(text: string, key: string, voice: string): Promise<string> {
  const res = await fetch('https://texttospeech.googleapis.com/v1/text:synthesize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key },
    body: JSON.stringify({ input: { text }, voice: { languageCode: 'ja-JP', name: `ja-JP-Chirp3-HD-${voice}` }, audioConfig: { audioEncoding: 'MP3', speakingRate: 1.08 } }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  })
  if (!res.ok) throw new Error(`answered ${res.status}`)
  return `data:audio/mpeg;base64,${((await res.json()) as { audioContent: string }).audioContent}`
}

function kindOf(body: string): string {
  try {
    return String(JSON.parse(body).cue.kind)
  } catch {
    return ''
  }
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
  // It was once the whole name of a Chirp voice
  const voice = coachVoice.split('-').at(-1)!
  const audio = await perform(text, MANNERS[kindOf(body)] ?? '', geminiApiKey, voice).catch(() => read(text, googleTtsApiKey, voice)).catch((e: Error) => {
    console.warn('Text-to-Speech:', e.message)
    throw createError({ statusCode: 502, statusMessage: e.message.startsWith('answered') ? `Text-to-Speech ${e.message}` : 'Text-to-Speech failed' })
  })
  return { text, audio }
})
