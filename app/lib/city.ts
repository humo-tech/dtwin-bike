// The buildings round the rider, straight from the vector tiles: every one near by, and beyond
// that only what stands out on the skyline
import { BufferGeometry, Float32BufferAttribute, Group, Mesh } from 'three'
import { dress } from './facade'
import { CityMesh, ringArea, type Footprint, type Pt } from './cityMesh'
import { cityMaterial, dressed, paintSigns } from './cityShader'
import { CASTERS } from './light'
import { sampleElevation } from './dem'
import { contains, settle, share, type Building } from './footprints'
import type { LngLat } from './geo'
import type { Region } from './region'
import { countryAt, wordsFor } from './signWords'
import { N, vectorTile } from './tiles'

const NEAR = 1 // tiles either side of the rider's, about 2 km each in Japan
const FAR = 2
const SKYLINE_M = 45
/** How far from the rider a building may be for its shadow to matter */
const CAST = 200
const CELLS = 8
/** How far tiles reach past their edges, as a share of their size */
const BUFFER = 1 / 64
const EQUATOR = 40_075_016.686

const mercator = ([lng, lat]: LngLat): [number, number] => [(lng + 180) / 360, (1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2]
const latOf = (y: number) => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI
/** Metres a unit of Mercator spans at this y */
const metresAt = (y: number) => EQUATOR * Math.cos((latOf(y) * Math.PI) / 180)
const snap = (p: Pt, size: number): Pt => p.map((v) => (Math.abs(v) < 0.01 ? 0 : Math.abs(v - size) < 0.01 ? size : v)) as Pt
const pause = () => new Promise((r) => setTimeout(r))

interface Tile {
  x: number
  y: number
  full: boolean
  metres: number
  mesh?: Mesh<BufferGeometry>
  dropped?: boolean
  /** Its buildings' outlines, 0..1 across the tile, once it's known */
  outlines?: Pt[][]
  /** What stands there, in metres from its corner, and about where */
  built?: { f: Footprint; at: Pt; reach: number }[]
}

/** Within this the buildings have what stands out from their walls, and it's done again after so many metres */
const DRESSED = 130
const AGAIN = 30

/** Whether an edge lies on the edge of a tile of this size. Made out here, or it would keep all of the tile's numbers with it */
const along = (size: number) => (p: Pt, q: Pt) => [0, 1].some((a) => p[a] === q[a] && (p[a] === 0 || p[a] === size))

function geometryOf(city: CityMesh): BufferGeometry {
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(city.position, 3))
  g.setAttribute('normal', new Float32BufferAttribute(city.normal, 3))
  g.setAttribute('aWall', new Float32BufferAttribute(city.wall, 2))
  g.setAttribute('aInfo', new Float32BufferAttribute(city.info, 4))
  return g
}

export class City {
  readonly group = new Group()
  private material = cityMaterial()
  private tiles = new Map<string, Tile>()
  /** Whose language the signs are in */
  private country?: string | null
  private queue: Promise<void> = Promise.resolve()
  /** What stands out from the walls near by, round this spot (Mercator) */
  private near?: { at: [number, number]; mesh?: Mesh<BufferGeometry> }
  private dressing = false
  /** More buildings have come since */
  private stale = false
  private gone = false

  /** Asks for the tiles round `at`, nearest first, and lets go of those far behind */
  update(at: LngLat) {
    void this.localise(at)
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

  /** Walls and roofs as they build them there */
  dress(region: Region) {
    Object.assign(this.material.uniforms, dressed(region))
  }

  private async localise(at: LngLat) {
    let country: string | null = null
    try {
      country = await countryAt(at)
    } catch (e) {
      console.warn('Could not tell the country', e)
    }
    if (country === this.country) return
    this.country = country
    paintSigns(wordsFor(country), this.material.uniforms.uSigns!.value)
  }

  private drop(t: Tile) {
    t.dropped = true
    if (!t.mesh) return
    this.group.remove(t.mesh)
    t.mesh.geometry.dispose()
    for (const c of t.mesh.children) (c as Mesh).geometry.dispose()
  }

  private async build(t: Tile) {
    const layer = (await vectorTile(t.x, t.y)).layers.building
    if (!layer) {
      t.outlines = []
      return
    }
    const size = t.metres / N
    const k = size / layer.extent

    const all: Building[] = []
    for (let i = 0; i < layer.length; i++) {
      const f = layer.feature(i)
      const height = Number(f.properties.render_height ?? 5)
      if (f.properties.hide_3d || (!t.full && height < SKYLINE_M)) continue
      const base = Number(f.properties.render_min_height ?? 0)
      const polygons: Pt[][][] = []
      for (const ring of f.loadGeometry()) {
        const r = ring.slice(0, -1).map((p): Pt => [p.x, p.y])
        if (r.length < 3) continue
        if (ringArea(r) > 0) polygons.push([r])
        else polygons.at(-1)?.push(r)
      }
      for (const rings of polygons) {
        const ours = share(rings, layer.extent, BUFFER * layer.extent)
        if (ours) all.push({ ...ours, height, base })
      }
    }
    const cellOf = (b: Building) => b.key.map((v) => Math.max(0, Math.min(CELLS - 1, Math.floor((v / layer.extent) * CELLS)))).reduce((x, y) => x + y * CELLS)
    const found = settle(all).map((b) => ({ ...b, cell: cellOf(b) })).sort((a, b) => a.cell - b.cell)
    const built: Tile['built'] = []
    t.outlines = found.filter((b) => b.base < 3).map((b) => b.rings[0]!.map((p): Pt => [p[0] / layer.extent, p[1] / layer.extent]))

    // Ground under every middle and corner, in one go
    const spots: LngLat[] = []
    const lngLat = (p: Pt): LngLat => [((t.x + p[0] / layer.extent) / N) * 360 - 180, latOf((t.y + p[1] / layer.extent) / N)]
    for (const b of found) {
      spots.push(lngLat(b.key), ...b.rings[0]!.map(lngLat))
    }
    const ground = spots.length ? await sampleElevation(spots, 0) : []

    const city = new CityMesh()
    /** The first and last corner of what stands in each cell */
    const cells = new Map<number, [number, number]>()
    let at = 0
    let since = performance.now()
    for (const b of found) {
      const n = b.rings[0]!.length
      const heights = ground.slice(at, (at += n + 1))
      // The same from either side of a tile's edge, give or take a rounding
      const id = Math.round((t.x + b.key[0] / layer.extent) * 2e5) + Math.round((t.y + b.key[1] / layer.extent) * 2e5) * 7
      const seed = Math.abs(Math.sin(id * 12.9898) * 43758.5453) % 1
      const f: Footprint = {
        rings: b.rings.map((r) => r.map((p): Pt => [p[0] * k, p[1] * k])),
        // 5 m is what the tiles say when OSM doesn't: vary those, so a street isn't one long shelf
        height: b.height === 5 ? 5 + seed * 2.4 : b.height,
        base: b.base,
        seed,
        ground: heights[0]!,
        low: Math.min(...heights),
        isCut: b.cut ? along(layer.extent * k) : undefined,
      }
      const from = city.position.length / 3
      city.add(f)
      if (t.full) {
        const o = f.rings[0]!
        const mid: Pt = [(Math.min(...o.map((p) => p[0])) + Math.max(...o.map((p) => p[0]))) / 2, (Math.min(...o.map((p) => p[1])) + Math.max(...o.map((p) => p[1]))) / 2]
        built.push({ f, at: mid, reach: Math.max(...o.map((p) => Math.hypot(p[0] - mid[0], p[1] - mid[1]))) })
      }
      const range = cells.get(b.cell)
      if (range) range[1] = city.position.length / 3
      else cells.set(b.cell, [from, city.position.length / 3])
      // A few milliseconds a frame, so the ride doesn't stutter
      if (performance.now() - since > 5) {
        await pause()
        if (t.dropped) return
        since = performance.now()
      }
    }
    if (!city.position.length) return
    const g = geometryOf(city)
    t.built = built
    this.stale = true
    t.mesh = new Mesh(g, this.material)
    t.mesh.frustumCulled = false
    for (const [cell, [from, to]] of cells) {
      // A mesh a cell, on the same numbers, so that only those near by need cast their shadows
      const part = new BufferGeometry()
      part.setAttribute('position', g.attributes.position!)
      part.setDrawRange(from, to - from)
      const caster = new Mesh(part, this.material)
      caster.layers.set(CASTERS)
      caster.castShadow = true
      caster.frustumCulled = false
      caster.userData.at = [(cell % CELLS) / CELLS, Math.floor(cell / CELLS) / CELLS]
      t.mesh.add(caster)
    }
    this.group.add(t.mesh)
  }

  /** Eaves, balconies, signs and awnings of the buildings round here, a few milliseconds a frame */
  private async dressNear(at: [number, number]) {
    this.dressing = true
    this.stale = false
    const metres = metresAt(at[1])
    const out = new CityMesh()
    let since = performance.now()
    for (const t of [...this.tiles.values()]) {
      const corner: Pt = [(t.x / N - at[0]) * metres, (t.y / N - at[1]) * metres]
      for (const { f, at: mid, reach } of t.built ?? []) {
        if (Math.hypot(corner[0] + mid[0], corner[1] + mid[1]) - reach > DRESSED) continue
        const shift = (p: Pt): Pt => [p[0] + corner[0], p[1] + corner[1]]
        const back = (p: Pt): Pt => [p[0] - corner[0], p[1] - corner[1]]
        const cut = f.isCut
        // On a tile's very edge, give or take a rounding
        dress(out, { ...f, rings: f.rings.map((r) => r.map(shift)), isCut: cut && ((a, b) => cut(snap(back(a), t.metres / N), snap(back(b), t.metres / N))) }, [0, 0])
        if (performance.now() - since > 3) {
          await pause()
          if (this.gone) return
          since = performance.now()
        }
      }
    }
    const old = this.near?.mesh
    if (old) {
      this.group.remove(old)
      old.geometry.dispose()
    }
    this.near = { at }
    if (out.position.length) {
      const mesh = (this.near.mesh = new Mesh(geometryOf(out), this.material))
      mesh.frustumCulled = false
      mesh.castShadow = true
      this.group.add(mesh)
    }
    this.dressing = false
  }

  /** Whether a building stands within a step of here; undefined while that isn't known */
  covers(p: LngLat): boolean | undefined {
    const [mx, my] = mercator(p)
    const x = Math.floor(mx * N)
    const y = Math.floor(my * N)
    const t = this.tiles.get(`${x}/${y}`)
    const at: Pt = [mx * N - x, my * N - y]
    return t?.outlines?.some((r) => contains(r, at, (0.4 * N) / t.metres))
  }

  /** Metres above the sea of the highest roof here; -Infinity where there's none, or none known */
  roofAt(p: LngLat): number {
    const [mx, my] = mercator(p)
    const [x, y] = [Math.floor(mx * N), Math.floor(my * N)]
    const t = this.tiles.get(`${x}/${y}`)
    if (!t?.built) return -Infinity
    const at: Pt = [(mx * N - x) * (t.metres / N), (my * N - y) * (t.metres / N)]
    let top = -Infinity
    for (const { f, at: mid, reach } of t.built) {
      if (Math.hypot(at[0] - mid[0], at[1] - mid[1]) <= reach && f.ground + f.height > top && contains(f.rings[0]!, at, 1)) top = f.ground + f.height
    }
    return top
  }

  /** Puts the tiles where they are, seen from the rider */
  follow(at: LngLat, altitude: number, camera: [number, number, number], seconds: number) {
    this.material.uniforms.uCamera!.value.set(...camera)
    this.material.uniforms.uTime!.value = seconds
    const [mx, my] = mercator(at)
    const metres = metresAt(my)
    const moved = this.near ? Math.hypot(this.near.at[0] - mx, this.near.at[1] - my) * metres : Infinity
    if (!this.dressing && (moved > AGAIN || this.stale)) void this.dressNear([mx, my])
    this.near?.mesh?.position.set((this.near.at[0] - mx) * metres, -altitude, (this.near.at[1] - my) * metres)
    for (const t of this.tiles.values()) {
      if (!t.mesh) continue
      t.mesh.position.set((t.x / N - mx) * metres, -altitude, (t.y / N - my) * metres)
      t.mesh.scale.set(metres / t.metres, 1, metres / t.metres)
      // Only what may stand between the sun and the road in sight
      const size = metres / N
      for (const c of t.mesh.children) {
        const x = t.mesh.position.x + c.userData.at[0] * size
        const z = t.mesh.position.z + c.userData.at[1] * size
        c.visible = x < CAST && z < CAST && x + size / CELLS > -CAST && z + size / CELLS > -CAST
      }
    }
  }

  dispose() {
    this.gone = true
    this.near?.mesh?.geometry.dispose()
    for (const t of this.tiles.values()) this.drop(t)
    this.tiles.clear()
    this.material.uniforms.uSigns!.value.dispose()
    this.material.dispose()
  }
}
