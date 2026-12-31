// The buildings round the rider, straight from the vector tiles: every one near by, and beyond
// that only what stands out on the skyline
import { VectorTile } from '@mapbox/vector-tile'
import { PbfReader } from 'pbf'
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three'
import { CityMesh, ringArea, type Footprint, type Pt } from './cityMesh'
import { cityMaterial } from './cityShader'
import { sampleElevation } from './dem'
import type { LngLat } from './geo'

const Z = 14
const N = 2 ** Z
const NEAR = 1 // tiles either side of the rider's, about 2 km each in Japan
const FAR = 2
const SKYLINE_M = 45
const EQUATOR = 40_075_016.686

const mercator = ([lng, lat]: LngLat): [number, number] => [(lng + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
/** Metres a unit of Mercator spans at this y */
const metresAt = (y: number) => EQUATOR * Math.cos((latOf(y) * Math.PI) / 180)
const pause = () => new Promise((r) => setTimeout(r))

interface Tile {
  x: number
  y: number
  full: boolean
  metres: number
  mesh?: Mesh<BufferGeometry>
  dropped?: boolean
}

let template: Promise<string> | undefined
const tileTemplate = () => (template ??= fetch('https://tiles.openfreemap.org/planet').then(async (r) => (await r.json()).tiles[0] as string))

export class City {
  readonly group = new Group()
  /** Called when the tile under the rider is up */
  onReady?: () => void
  private material = cityMaterial()
  private tiles = new Map<string, Tile>()
  private queue: Promise<void> = Promise.resolve()

  /** Asks for the tiles round `at`, nearest first, and lets go of those far behind */
  update(at: LngLat) {
    const [mx, my] = mercator(at)
    const cx = Math.floor(mx * N)
    const cy = Math.floor(my * N)
    const wanted: Tile[] = []
    for (let dx = -FAR; dx <= FAR; dx++) {
      for (let dy = -FAR; dy <= FAR; dy++) {
        const full = Math.max(Math.abs(dx), Math.abs(dy)) <= NEAR
        const old = this.tiles.get(`${cx + dx}/${cy + dy}`)
        if (!old || (full && !old.full)) wanted.push({ x: cx + dx, y: cy + dy, full, metres: metresAt((cy + dy + 0.5) / N) })
      }
    }
    const away = (t: Tile) => Math.hypot(t.x - cx, t.y - cy)
    wanted.sort((a, b) => away(a) - away(b))
    for (const t of wanted) {
      const key = `${t.x}/${t.y}`
      const old = this.tiles.get(key)
      this.tiles.set(key, t)
      this.queue = this.queue.then(async () => {
        if (t.dropped) return
        try {
          await this.build(t)
          if (away(t) === 0) this.onReady?.()
        } catch (e) {
          console.warn('Buildings failed to load', key, e)
          if (this.tiles.get(key) === t) this.tiles.delete(key) // asked for again on the next update
        }
        if (old) this.drop(old)
      })
    }
    for (const [key, t] of this.tiles) {
      if (Math.max(Math.abs(t.x - cx), Math.abs(t.y - cy)) > FAR + 1) {
        this.tiles.delete(key)
        this.drop(t)
      }
    }
  }

  private drop(t: Tile) {
    t.dropped = true
    if (!t.mesh) return
    this.group.remove(t.mesh)
    t.mesh.geometry.dispose()
  }

  private async build(t: Tile) {
    const url = (await tileTemplate()).replace('{z}', String(Z)).replace('{x}', String(t.x)).replace('{y}', String(t.y))
    const res = await fetch(url)
    if (!res.ok) throw new Error(`${res.status}`)
    const layer = new VectorTile(new PbfReader(new Uint8Array(await res.arrayBuffer()))).layers.building
    if (!layer) return
    const size = t.metres / N
    const k = size / layer.extent

    const found: { rings: Pt[][]; height: number; base: number; id: number }[] = []
    let lowest = Infinity
    let highest = -Infinity
    const shapes = Array.from({ length: layer.length }, (_, i) => {
      const f = layer.feature(i)
      const rings = f.loadGeometry().map((r) => r.slice(0, -1).map((p): Pt => [p.x, p.y]))
      for (const r of rings) {
        for (const p of r) {
          lowest = Math.min(lowest, p[0], p[1])
          highest = Math.max(highest, p[0], p[1])
        }
      }
      return { f, rings }
    })
    // Where the tile's buffer ends, buildings are cut off in a straight line
    const onCut = (v: number) => (v < 0 && v <= lowest + 1) || (v > layer.extent && v >= highest - 1)
    for (const { f, rings } of shapes) {
      const height = Number(f.properties.render_height ?? 5)
      if (f.properties.hide_3d || (!t.full && height < SKYLINE_M)) continue
      let polygon: Pt[][] | undefined
      for (const r of rings) {
        if (r.length < 3) continue
        if (ringArea(r) > 0) {
          const xs = r.map((p) => p[0])
          const zs = r.map((p) => p[1])
          const cut = r.some((p) => onCut(p[0]) || onCut(p[1]))
          const mx = (Math.min(...xs) + Math.max(...xs)) / 2
          const mz = (Math.min(...zs) + Math.max(...zs)) / 2
          // In the buffer: the next tile has it, whole
          const ours = cut || (mx >= 0 && mz >= 0 && mx < layer.extent && mz < layer.extent)
          polygon = ours ? [r] : undefined
          if (polygon) found.push({ rings: polygon, height, base: Number(f.properties.render_min_height ?? 0), id: Math.round((t.x + mx / layer.extent) * 2e5) + Math.round((t.y + mz / layer.extent) * 2e5) * 7 })
        } else polygon?.push(r)
      }
    }

    // Ground under every middle and corner, in one go
    const spots: LngLat[] = []
    const lngLat = (p: Pt): LngLat => [((t.x + p[0] / layer.extent) / N) * 360 - 180, latOf((t.y + p[1] / layer.extent) / N)]
    for (const b of found) {
      const r = b.rings[0]!
      spots.push(lngLat([r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length]), ...r.map(lngLat))
    }
    const ground = spots.length ? await sampleElevation(spots, 0) : []

    const city = new CityMesh()
    let at = 0
    let since = performance.now()
    for (const b of found) {
      const n = b.rings[0]!.length
      const heights = ground.slice(at, (at += n + 1))
      const seed = Math.abs(Math.sin(b.id * 12.9898) * 43758.5453) % 1
      const f: Footprint = {
        rings: b.rings.map((r) => r.map((p): Pt => [p[0] * k, p[1] * k])),
        // 5 m is what the tiles say when OSM doesn't: vary those, so a street isn't one long shelf
        height: b.height === 5 ? 5 + seed * 2.4 : b.height,
        base: b.base,
        seed,
        ground: heights[0]!,
        low: Math.min(...heights),
        isCut: (p, q) => (Math.abs(p[0] - q[0]) < k && onCut(p[0] / k)) || (Math.abs(p[1] - q[1]) < k && onCut(p[1] / k)),
      }
      city.add(f)
      // A few milliseconds a frame, so the ride doesn't stutter
      if (performance.now() - since > 5) {
        await pause()
        if (t.dropped) return
        since = performance.now()
      }
    }
    if (!city.position.length) return
    const g = new BufferGeometry()
    g.setAttribute('position', new Float32BufferAttribute(city.position, 3))
    g.setAttribute('normal', new Float32BufferAttribute(city.normal, 3))
    g.setAttribute('aWall', new Float32BufferAttribute(city.wall, 2))
    g.setAttribute('aInfo', new Float32BufferAttribute(city.info, 4))
    t.mesh = new Mesh(g, this.material)
    t.mesh.frustumCulled = false
    this.group.add(t.mesh)
  }

  /** Puts the tiles where they are, seen from the rider */
  follow(at: LngLat, altitude: number, camera: [number, number, number], seconds: number) {
    this.material.uniforms.uCamera!.value.set(...camera)
    this.material.uniforms.uTime!.value = seconds
    const [mx, my] = mercator(at)
    const metres = metresAt(my)
    for (const t of this.tiles.values()) {
      if (!t.mesh) continue
      t.mesh.position.set((t.x / N - mx) * metres, -altitude, (t.y / N - my) * metres)
      t.mesh.scale.set(metres / t.metres, 1, metres / t.metres)
    }
  }

  dispose() {
    for (const t of this.tiles.values()) this.drop(t)
    this.tiles.clear()
    this.material.uniforms.uSigns!.value.dispose()
    this.material.dispose()
  }
}
