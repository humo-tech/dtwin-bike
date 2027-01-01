import { afterEach, describe, expect, it, vi } from 'vitest'
import { keepKeys, loadKeys } from '../app/lib/keys'
import { Busy, coachLine } from '../shared/coachLine'

const json = (v: object, status = 200) => new Response(JSON.stringify(v), { status })
const line = json.bind(null, { candidates: [{ content: { parts: [{ text: '「いいですね！」\n（6文字）' }] }, finishReason: 'STOP' }] })
const body = JSON.stringify({ cue: { kind: 'top' } })

describe('coachLine', () => {
  afterEach(() => vi.unstubAllGlobals())
  /** Answers by what the address contains */
  const answer = (by: Record<string, () => Response>) => {
    const asked: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      asked.push(url)
      return Object.entries(by).find(([k]) => url.includes(k))![1]()
    })
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    return asked
  }

  it('passes a busy model over, and tidies the line', async () => {
    const asked = answer({ '3.5-flash-lite': () => json({}, 503), '3.1-flash-lite': () => line(), interactions: () => json({ steps: [{ type: 'model_output', content: [{ type: 'audio', data: 'QUJD' }] }] }) })
    expect(await coachLine(body, { gemini: 'k' }, 'Laomedeia')).toEqual({ text: 'いいですね！', audio: 'data:audio/wav;base64,QUJD' })
    expect(asked).toHaveLength(3)
  })
  it('says so at once when the key is wrong', async () => {
    const asked = answer({ generateContent: () => json({}, 400) })
    const e = await coachLine(body, { gemini: 'k' }, 'Laomedeia').catch((e) => e)
    expect(e.message).toBe('Gemini answered 400')
    expect(e).not.toBeInstanceOf(Busy)
    expect(asked).toHaveLength(1)
  })
  it('has the other service speak when Gemini is over its limit, given a key', async () => {
    answer({ generateContent: () => line(), interactions: () => json({}, 429), texttospeech: () => json({ audioContent: 'REVG' }) })
    await expect(coachLine(body, { gemini: 'k' }, 'Laomedeia')).rejects.toBeInstanceOf(Busy)
    expect((await coachLine(body, { gemini: 'k', tts: 't' }, 'Laomedeia')).audio).toBe('data:audio/mpeg;base64,REVG')
  })
})

describe('keys', () => {
  const storage = () => {
    const m = new Map<string, string>()
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), removeItem: (k: string) => void m.delete(k), size: () => m.size } as unknown as Storage & { size: () => number }
  }
  it('are kept in one place, and forgotten in both', () => {
    const [tab, browser] = [storage(), storage()]
    keepKeys({ gemini: 'a' }, true, tab, browser)
    keepKeys({ gemini: 'b', tts: 'c' }, false, tab, browser)
    expect(browser.size()).toBe(0)
    expect(loadKeys(tab, browser)).toEqual({ keys: { gemini: 'b', tts: 'c' }, remembered: false })
    keepKeys(undefined, false, tab, browser)
    expect(tab.size()).toBe(0)
    expect(loadKeys(tab, browser)).toBeUndefined()
  })
})
