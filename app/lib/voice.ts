// Has the coach's lines written and spoken by the server, and plays them one at a time
import { rank, type Cue } from './coach'

/** A line that took longer than this is about somewhere already behind */
const STALE_MS = 12_000
const GAP_MS = 15_000
const WAIT_MS = 8000
const LONGEST_MS = 20_000
/** A line missed because the service was busy is no news; so many in a row are */
const MISSES = 3

export class Voice {
  onLine: (text: string) => void = () => {}
  onError: (message: string) => void = () => {}
  private audio = new Audio()
  private busy = false
  private quietAt = -Infinity
  private waiting?: { cue: Cue; ride: object; at: number }
  private recent: string[] = []
  private missed = 0
  private stop = new AbortController()

  say(cue: Cue, ride: object) {
    const held = this.waiting && performance.now() - this.waiting.at < WAIT_MS ? this.waiting : undefined
    if (!held || rank(cue) >= rank(held.cue)) this.waiting = { cue, ride, at: performance.now() }
    void this.next()
  }

  /** Call now and then, so what's waiting gets its turn */
  async next() {
    const w = this.waiting
    if (!w || this.busy) return
    // The end is always worth a word; the rest is only worth it while it's true
    if (w.cue.kind !== 'finish' && performance.now() - w.at > WAIT_MS) return void (this.waiting = undefined)
    if (rank(w.cue) < 4 && performance.now() - this.quietAt < GAP_MS) return
    this.waiting = undefined
    this.busy = true
    const asked = performance.now()
    try {
      const { text, audio } = await $fetch<{ text: string; audio: string }>('/api/voice/coach', {
        method: 'POST',
        body: { cue: w.cue, ride: w.ride, recent: this.recent },
        signal: this.stop.signal,
        retry: 0,
      })
      this.missed = 0
      if (w.cue.kind !== 'finish' && performance.now() - asked > STALE_MS) return
      this.recent = [...this.recent, text].slice(-4)
      this.onLine(text)
      await this.play(audio)
    } catch (e) {
      if (this.stop.signal.aborted) return
      const { statusCode, statusMessage, message } = e as Error & { statusCode?: number; statusMessage?: string }
      if (statusCode === 503 && ++this.missed < MISSES) console.warn('Coach:', statusMessage)
      else this.onError(statusMessage ?? message)
    } finally {
      this.busy = false
      this.quietAt = performance.now()
      this.onLine('')
      if (this.waiting) void this.next()
    }
  }

  private async play(base64: string) {
    this.audio.src = `data:audio/mpeg;base64,${base64}`
    const over = new Promise<void>((r) => {
      this.audio.onended = this.audio.onerror = this.audio.onpause = () => r()
      setTimeout(r, LONGEST_MS) // Whatever happens to the sound, the next line gets its turn
    })
    await this.audio.play()
    await over
  }

  close() {
    this.stop.abort()
    this.waiting = undefined
    this.audio.pause()
  }
}
