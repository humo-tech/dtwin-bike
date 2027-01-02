// Has the coach's lines written and spoken, and plays them one at a time
import { Busy } from '#shared/coachLine'
import { Angles } from './angles'
import { rank, type Cue } from './coach'

/** A line that took longer than this is about somewhere already behind */
const STALE_MS = 12_000
const GAP_MS = 15_000
const WAIT_MS = 8000
const LONGEST_MS = 20_000
/** A line missed because the service was busy is no news; so many in a row are */
const MISSES = 3
/** So many lines are kept, over several rides, so as not to be said again */
const KEPT = 16
const KEY = 'dtwin-bike:said'

function said(): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(kept) ? kept.filter((t) => typeof t === 'string').slice(-KEPT) : []
  } catch {
    return []
  }
}

export class Voice {
  onLine: (text: string) => void = () => {}
  onError: (message: string) => void = () => {}
  private audio = new Audio()
  private busy = false
  private quietAt = -Infinity
  private waiting?: { cue: Cue; ride: object; at: number }
  private recent = said()
  private angles = new Angles()
  private missed = 0
  private stop = new AbortController()

  constructor(private ask: (body: object, signal: AbortSignal) => Promise<{ text: string; audio: string }>) {}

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
      const { text, audio } = await this.ask({ cue: w.cue, angle: this.angles.next(w.cue.kind), ride: w.ride, recent: this.recent }, this.stop.signal)
      if (this.stop.signal.aborted) return
      this.missed = 0
      if (w.cue.kind !== 'finish' && performance.now() - asked > STALE_MS) return
      this.recent = [...this.recent, text].slice(-KEPT)
      try {
        localStorage.setItem(KEY, JSON.stringify(this.recent))
      } catch {} // Full or forbidden: then only for this ride
      this.onLine(text)
      await this.play(audio)
    } catch (e) {
      if (this.stop.signal.aborted) return
      const { statusCode, statusMessage, message } = e as Error & { statusCode?: number; statusMessage?: string }
      if ((statusCode === 503 || e instanceof Busy) && ++this.missed < MISSES) console.warn('Coach:', statusMessage)
      else this.onError(statusMessage ?? message)
    } finally {
      this.busy = false
      this.quietAt = performance.now()
      this.onLine('')
      if (this.waiting) void this.next()
    }
  }

  private async play(url: string) {
    this.audio.src = url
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
