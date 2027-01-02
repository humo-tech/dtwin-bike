// The place the coach is speaking of: a board with its name over the roadside, pinging until it's passed
import { CanvasTexture, Group, Sprite, SpriteMaterial, SRGBColorSpace } from 'three'
import type { Course } from './course'
import type { LngLat } from './geo'
import type { Landmark } from './landmarks'
import { pathAt, pathHeading } from './roadPath'
import type { Road } from './road'

const LAT_M = 111_195
const TEAL = '#35f0d8'
/** Metres over the road, clear of the rider's head */
const UP = 6
const HIGH = 2
/** Of the distance: no smaller than this on the screen however far */
const LEAST = 0.085
/** Seconds from one ping to the next, and for one to fade */
const EVERY = 0.8
const PING = 1.4
const PASSED_M = 5

/** "神社 ・ 左 80 m" */
export const whereabouts = (l: Landmark) => `${l.type} ・ ${l.side ? `${l.side} ${Math.max(10, Math.round(l.off / 10) * 10)} m` : 'すぐそば'}`
/** It's shown from the coach's word until the rider is by it; on another lap it's long behind */
export const isAhead = (l: Landmark, s: number) => s < l.s + PASSED_M && l.s - s < 1000

function paint(l: Landmark): { map: CanvasTexture; wide: number } {
  const ctx = document.createElement('canvas').getContext('2d')!
  const fonts = ["800 76px 'Hiragino Sans', 'Noto Sans JP', sans-serif", "700 46px 'Hiragino Sans', 'Noto Sans JP', sans-serif"] as const
  const lines = [l.name, whereabouts(l)] as const
  const wide = Math.max(...lines.map((t, i) => ((ctx.font = fonts[i]!), ctx.measureText(t).width)))
  const [w, h] = [Math.min(1400, Math.ceil(wide) + 80), 220]
  Object.assign(ctx.canvas, { width: w, height: h })
  ctx.beginPath()
  ctx.roundRect(6, 6, w - 12, 170, 26)
  ctx.moveTo(w / 2 - 24, 174)
  ctx.lineTo(w / 2, 212)
  ctx.lineTo(w / 2 + 24, 174)
  Object.assign(ctx, { fillStyle: '#14172bf0', strokeStyle: TEAL, lineWidth: 8, lineJoin: 'round', textAlign: 'center', textBaseline: 'middle' })
  ctx.stroke()
  ctx.fill()
  lines.forEach((t, i) => {
    ctx.font = fonts[i]!
    ctx.fillStyle = i ? TEAL : '#fff'
    ctx.fillText(t, w / 2, i ? 142 : 72, w - 60)
  })
  return { map: textured(ctx.canvas), wide: w / h }
}

function ring(): CanvasTexture {
  const ctx = document.createElement('canvas').getContext('2d')!
  ctx.canvas.width = ctx.canvas.height = 256
  Object.assign(ctx, { strokeStyle: TEAL, lineWidth: 26 })
  ctx.beginPath()
  ctx.arc(128, 128, 110, 0, Math.PI * 2)
  ctx.stroke()
  return textured(ctx.canvas)
}

function textured(canvas: HTMLCanvasElement) {
  const t = new CanvasTexture(canvas)
  t.colorSpace = SRGBColorSpace
  return t
}

export class PlaceSign {
  readonly group = new Group()
  private rings: Sprite[]
  private shown?: { place: Landmark; board: Sprite; wide: number; at?: LngLat; height: number }

  constructor(private course: Course, private calm: boolean) {
    const map = ring()
    this.rings = (calm ? [0] : [0, 1]).map(() => this.sprite(map, 6))
    this.group.visible = false
  }

  /** Seen through whatever stands before it: it's there to be found */
  private sprite(map: CanvasTexture, order: number) {
    const s = new Sprite(new SpriteMaterial({ map, transparent: true, depthTest: false, depthWrite: false, fog: false }))
    s.renderOrder = order
    this.group.add(s)
    return s
  }

  /** `place` is what the coach speaks of, if anything */
  update(place: Landmark | undefined, road: Road) {
    if (place !== this.shown?.place) {
      this.clear()
      if (place) {
        const { map, wide } = paint(place)
        const board = this.sprite(map, 7)
        board.center.set(0.5, 0)
        this.shown = { place, board, wide, height: 0 }
      }
    }
    const o = this.shown
    if (!o || o.at) return
    const [height, width] = [road.heightAt(o.place.s), road.widthAt(o.place.s)]
    if (height === undefined || width === undefined) return
    const [e, n] = pathHeading(this.course, o.place.s)
    const [lng, lat] = pathAt(this.course, o.place.s)
    const out = o.place.side ? (width / 2 + 1) * (o.place.side === '右' ? 1 : -1) : 0
    o.at = [lng + (n * out) / (LAT_M * Math.cos((lat * Math.PI) / 180)), lat - (e * out) / LAT_M]
    o.height = height
  }

  /** `now` in seconds */
  follow(at: LngLat, altitude: number, camera: readonly [number, number, number], now: number) {
    const o = this.shown
    this.group.visible = !!o?.at
    if (!o?.at) return
    const p = [(o.at[0] - at[0]) * LAT_M * Math.cos((at[1] * Math.PI) / 180), o.height - altitude + UP, -(o.at[1] - at[1]) * LAT_M] as const
    const size = Math.max(HIGH, LEAST * Math.hypot(p[0] - camera[0], p[1] - camera[1], p[2] - camera[2]))
    o.board.position.set(...p)
    o.board.scale.set(size * o.wide, size, 1)
    this.rings.forEach((r, i) => {
      const t = this.calm ? 0.25 : ((now + i * EVERY) % (EVERY * 2)) / PING
      r.visible = t < 1
      r.position.set(...p)
      r.scale.setScalar(size * (0.3 + 2.2 * t))
      r.material.opacity = 1 - t * t
    })
  }

  private clear() {
    if (!this.shown) return
    const { board } = this.shown
    this.group.remove(board)
    board.material.map?.dispose()
    board.material.dispose()
    this.shown = undefined
  }

  dispose() {
    this.clear()
    this.rings[0]!.material.map?.dispose()
    for (const r of this.rings) r.material.dispose()
  }
}
