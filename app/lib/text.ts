// Text out of files of unknown origin. Most is UTF-8, but older Japanese tools write Shift_JIS

export function readText(bytes: Uint8Array): string {
  try {
    // `stream`, because names are cut off to fit, often inside a character: that one is left out
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: true }).normalize('NFC')
  } catch {
    return new TextDecoder('shift_jis').decode(bytes).replace(/\uFFFD/g, '')
  }
}

/** A name worth showing, if it is one: some exports put ? or _ for every letter they don't know */
export const nameOf = (s?: string | null) => (s && /[\p{L}\p{N}]/u.test(s) ? s.trim() : undefined)
