// A route told by a few rough points, for the router to fill in: a file with points far apart,
// or pasted coordinates or a Google Maps directions link (read here, never opened)
import { resample } from './course'
import { distance, type LngLat } from './geo'

/** Points further apart than this, mostly, aren't a track but the gist of one */
const SPARSE_M = 200
/** What the public router is asked at once */
export const MOST = 40
/** Longer than this there and back is where the rider wants to go, not a point beside the road */
const SPUR_M = 400
/** A point left further aside than this wasn't reached */
const MISSED_M = 200

export function isOutline(line: LngLat[]): boolean {
  const gaps = line.slice(1).map((p, i) => distance(line[i]!, p)).sort((a, b) => a - b)
  return gaps.length > 0 && gaps[gaps.length >> 1]! > SPARSE_M
}

const onEarth = ([lng, lat]: LngLat) => Math.abs(lng) <= 180 && Math.abs(lat) <= 90

/** Latitude first, as people and Google write it, unless that can't be one */
function pairOf(text: string): LngLat | undefined {
  const [a, b] = (text.match(/-?\d{1,3}\.\d+/g) ?? []).map(Number)
  if (a === undefined || b === undefined) return
  const p: LngLat = Math.abs(a) > 90 ? [a, b] : [b, a]
  return onEarth(p) ? p : undefined
}

function googleRoute(url: string): LngLat[] {
  const stops = (/\/dir\/(.*?)(?:\/@|\/data=|\?|$)/.exec(url)?.[1] ?? '').split('/').filter(Boolean)
  const typed = stops.map((s) => (/^[-+\d.,\s]+$/.test(s) ? pairOf(s) : undefined))
  // Named places have theirs further on, `!2m2` before each; `!1m2` is a point the line was dragged to
  const given = [...url.matchAll(/!([12])m2!1d(-?[\d.]+)!2d(-?[\d.]+)/g)].map((m) => ({ stop: m[1] === '2', p: [Number(m[2]), Number(m[3])] as LngLat }))
  if (!typed.some(Boolean)) return given.map((g) => g.p).filter(onEarth)
  const named = given.filter((g) => g.stop)
  return typed.map((p) => p ?? named.shift()?.p).filter((p) => p !== undefined)
}

/** Points out of pasted text: a directions link, or coordinates a line (or `;`) each */
export function readPoints(text: string): LngLat[] {
  let url = text.trim()
  if (/^https?:\/\/\S+$/.test(url)) {
    try {
      url = decodeURIComponent(url.replace(/\+/g, ' '))
    } catch {
      // Odd escapes: as it stands, then
    }
    if (/^https?:\/\/(maps\.app\.)?goo\.gl\//.test(url)) throw new Error('短縮 URL は読めません。ブラウザで開いて、アドレス欄の長い URL を貼ってください')
    const found = googleRoute(url)
    if (found.length < 2) throw new Error('この URL から 2 つ以上の地点を読み取れません。Google マップの「ルート」の URL を貼ってください')
    return found
  }
  const points = text.split(/[\n;]/).flatMap((l) => {
    const p = pairOf(l)
    return p ? [p] : []
  })
  if (points.length < 2) throw new Error('座標が 2 つ以上要ります（1 行に「緯度, 経度」）')
  return points
}

/** The points that matter most to the shape, `most` of them at most (Douglas–Peucker, worst first) */
export function thinned(points: LngLat[], most = MOST): LngLat[] {
  const kx = Math.cos((points[0]![1] * Math.PI) / 180)
  const off = (p: LngLat, a: LngLat, b: LngLat) => {
    const [dx, dy, px, py] = [(b[0] - a[0]) * kx, b[1] - a[1], (p[0] - a[0]) * kx, p[1] - a[1]]
    const t = Math.max(0, Math.min(1, (px * dx + py * dy) / (dx * dx + dy * dy || 1)))
    return Math.hypot(px - dx * t, py - dy * t)
  }
  const keep = [0, points.length - 1]
  while (keep.length < Math.min(most, points.length)) {
    let worst = { d: -1, i: 0, at: 0 }
    for (let k = 1; k < keep.length; k++) {
      for (let i = keep[k - 1]! + 1; i < keep[k]!; i++) {
        const d = off(points[i]!, points[keep[k - 1]!]!, points[keep[k]!]!)
        if (d > worst.d) worst = { d, i, at: k }
      }
    }
    keep.splice(worst.at, 0, worst.i)
  }
  return keep.map((i) => points[i]!)
}

/** Without the short trips up a side street and back, to reach a point that was only roughly there */
export function withoutSpurs(line: LngLat[], most = SPUR_M): LngLat[] {
  const out: LngLat[] = []
  for (let i = 0; i < line.length; i++) {
    out.push(line[i]!)
    // `out` ends where the road turns back on itself: how far do the two go together?
    let k = 0
    let gone = 0
    while (k < out.length - 1 && i + k + 1 < line.length && distance(out[out.length - 2 - k]!, line[i + k + 1]!) < 1) {
      gone += distance(line[i + k]!, line[i + k + 1]!)
      k++
    }
    // To the very start or end, it's the route itself
    if (!k || gone > most || k === out.length - 1 || i + k === line.length - 1) continue
    out.length -= k + 1
    i += k - 1
  }
  return out
}

/** Which points the line doesn't come near: no road for it there, so it went some other way */
export function missed(line: LngLat[], points: LngLat[]): number[] {
  const along = resample(line).points
  return points.flatMap((p, i) => (along.some((q) => distance(p, q) < MISSED_M) ? [] : [i]))
}
