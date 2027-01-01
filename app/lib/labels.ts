// The names of peaks and places, standing over the land
import { CanvasTexture, Group, Sprite, SpriteMaterial, SRGBColorSpace } from 'three'
import { distance, type LngLat } from './geo'
import type { Ground } from './ground'
import type { Name } from './groundPaint'
import { onLight } from './light'

const MOST = 14
const PEAK_M = 15_000
const PLACE_M = 7000
const LEAST_M = 350
const LAT_M = 111_195
const PX = 44

function write(text: string): { map: CanvasTexture; wide: number } {
  const ctx = document.createElement('canvas').getContext('2d')!
  const font = `600 ${PX}px 'Hiragino Sans', 'Noto Sans JP', sans-serif`
  ctx.font = font
  ctx.canvas.width = Math.ceil(ctx.measureText(text).width) + 20
  ctx.canvas.height = PX + 20
  Object.assign(ctx, { font, textBaseline: 'middle', lineJoin: 'round', lineWidth: 9, strokeStyle: 'rgb(18 21 46 / 75%)', fillStyle: '#fff' })
  ctx.strokeText(text, 10, ctx.canvas.height / 2)
  ctx.fillText(text, 10, ctx.canvas.height / 2)
  const map = new CanvasTexture(ctx.canvas)
  map.colorSpace = SRGBColorSpace
  return { map, wide: ctx.canvas.width / ctx.canvas.height }
}

export class Labels {
  readonly group = new Group()
  private shown = new Map<string, { sprite: Sprite; name: Name; height: number }>()
  private bright = 1
  private unlight = onLight((l) => {
    this.bright = 1 - 0.3 * l.night
    for (const { sprite } of this.shown.values()) sprite.material.color.setScalar(this.bright)
  })

  /** Chooses which to show; now and then will do */
  update(at: LngLat, ground: Ground) {
    const near = ground.names()
      .map((name) => ({ name, d: distance(at, name.at) }))
      .filter(({ name, d }) => d > LEAST_M && d < (name.peak ? PEAK_M : PLACE_M))
      .sort((a, b) => a.d * (1 + a.name.rank / 10) - b.d * (1 + b.name.rank / 10))
      .slice(0, MOST)
    const keys = new Set(near.map(({ name }) => name.text))
    for (const [key, { sprite }] of this.shown) if (!keys.has(key)) this.drop(key, sprite)
    for (const { name } of near) {
      const height = ground.heightAt(name.at)
      if (height === undefined) continue
      const old = this.shown.get(name.text)
      if (old) old.height = height
      else {
        const { map, wide } = write(name.text)
        // The same size on the screen however far
        const sprite = new Sprite(new SpriteMaterial({ map, sizeAttenuation: false, depthWrite: false, transparent: true, fog: false }))
        sprite.material.color.setScalar(this.bright)
        sprite.center.set(0.5, 0)
        sprite.scale.set(0.018 * wide, 0.018, 1)
        sprite.renderOrder = 5
        this.group.add(sprite)
        this.shown.set(name.text, { sprite, name, height })
      }
    }
  }

  follow(at: LngLat, altitude: number) {
    for (const { sprite, name, height } of this.shown.values()) {
      sprite.position.set((name.at[0] - at[0]) * LAT_M * Math.cos((at[1] * Math.PI) / 180), height - altitude + (name.peak ? 20 : 45), -(name.at[1] - at[1]) * LAT_M)
    }
  }

  private drop(key: string, sprite: Sprite) {
    this.shown.delete(key)
    this.group.remove(sprite)
    sprite.material.map?.dispose()
    sprite.material.dispose()
  }

  dispose() {
    this.unlight()
    for (const [key, { sprite }] of this.shown) this.drop(key, sprite)
  }
}
