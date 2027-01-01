// The rider's own API keys, where there's no server to hold any. They stay in this browser: until
// the tab is closed, or for good if asked. Every page of this origin can read them
import type { Keys } from '#shared/coachLine'

const NAME = 'dtwin-bike:keys'

function parse(text: string | null): Keys | undefined {
  try {
    const { gemini, tts } = JSON.parse(text ?? '')
    return typeof gemini === 'string' && gemini ? { gemini, tts: typeof tts === 'string' && tts ? tts : undefined } : undefined
  } catch {
    return undefined
  }
}

export function loadKeys(tab: Storage = sessionStorage, browser: Storage = localStorage): { keys: Keys; remembered: boolean } | undefined {
  const kept = parse(browser.getItem(NAME))
  if (kept) return { keys: kept, remembered: true }
  const keys = parse(tab.getItem(NAME))
  return keys && { keys, remembered: false }
}

/** In one place only; undefined forgets them */
export function keepKeys(keys: Keys | undefined, remember: boolean, tab: Storage = sessionStorage, browser: Storage = localStorage) {
  tab.removeItem(NAME)
  browser.removeItem(NAME)
  if (keys) (remember ? browser : tab).setItem(NAME, JSON.stringify(keys))
}
