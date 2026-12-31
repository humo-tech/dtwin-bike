// The map: OpenStreetMap vector tiles (OpenFreeMap, OpenMapTiles schema) over Mapterhorn's
// terrain, in a style of our own: dusk, dark land, roads and buildings that glow
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
// MapLibre looks for its worker next to its own module, which bundling moves
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { FeatureCollection } from 'geojson'
import { cumulative, type LngLat } from './geo'
import { haze } from './haze'
import { gradeRuns, tunnelAt, type Course } from './course'

maplibregl.setWorkerUrl(workerUrl)

const FONT = ['Noto Sans Regular']
const NAME: ExpressionSpecification = ['coalesce', ['get', 'name:ja'], ['get', 'name']]
const byZoom = (...stops: number[]) => ['interpolate', ['exponential', 1.6], ['zoom'], ...stops] as unknown as ExpressionSpecification
const cls = (...c: string[]) => ['match', ['get', 'class'], c, true, false] as unknown as ExpressionSpecification

const road = (id: string, classes: string[], color: string, minzoom: number, ...width: number[]): LayerSpecification => ({
  id,
  type: 'line',
  source: 'osm',
  'source-layer': 'transportation',
  minzoom,
  filter: cls(...classes),
  layout: { 'line-cap': 'round', 'line-join': 'round' },
  paint: { 'line-color': color, 'line-width': byZoom(...width), 'line-opacity': ['match', ['get', 'brunnel'], 'tunnel', 0.35, 1] },
})

const SKY = {
  'sky-color': '#141a44',
  'horizon-color': '#f0776c',
  'fog-color': '#4a3566',
  'sky-horizon-blend': 0.75,
  'horizon-fog-blend': 0.7,
  'fog-ground-blend': 0.55,
  'atmosphere-blend': 0,
}

function style(): StyleSpecification {
  const dem = { type: 'raster-dem' as const, url: 'https://tiles.mapterhorn.com/tilejson.json', tileSize: 512, encoding: 'terrarium' as const, maxzoom: 14 }
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      osm: { type: 'vector', url: 'https://tiles.openfreemap.org/planet' },
      // Two of the same: terrain and hillshade want different tiles of it
      terrain: dem,
      shade: dem,
    },
    terrain: { source: 'terrain', exaggeration: 1 },
    sky: SKY,
    light: { anchor: 'map', color: '#ffc7a8', intensity: 0.45, position: [1.3, 285, 60] },
    layers: [
      { id: 'ground', type: 'background', paint: { 'background-color': '#171b36' } },
      {
        id: 'wood',
        type: 'fill',
        source: 'osm',
        'source-layer': 'landcover',
        filter: cls('wood', 'grass', 'farmland', 'wetland'),
        paint: { 'fill-color': ['match', ['get', 'class'], 'wood', '#12353c', 'farmland', '#24304a', '#1a4044'], 'fill-opacity': 0.85 },
      },
      { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', minzoom: 11, paint: { 'fill-color': '#15454a', 'fill-opacity': 0.35 } },
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'shade',
        paint: {
          'hillshade-exaggeration': 0.55,
          'hillshade-illumination-direction': 285,
          'hillshade-illumination-anchor': 'map',
          'hillshade-highlight-color': '#8b5f86',
          'hillshade-shadow-color': '#060818',
          'hillshade-accent-color': '#1d2150',
        },
      },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': '#0d3f66' } },
      { id: 'shore', type: 'line', source: 'osm', 'source-layer': 'water', minzoom: 9, paint: { 'line-color': '#2fb4d8', 'line-opacity': 0.5, 'line-width': 1 } },
      { id: 'river', type: 'line', source: 'osm', 'source-layer': 'waterway', paint: { 'line-color': '#1f7aa8', 'line-width': byZoom(9, 0.5, 14, 1.5, 18, 8) } },
      road('path', ['path', 'track'], '#4a4f7c', 13, 13, 0.4, 16, 1.5, 19, 8),
      road('minor', ['minor', 'service'], '#4d5488', 12, 12, 0.3, 15, 2, 19, 26),
      road('secondary', ['secondary', 'tertiary'], '#6b6fae', 9, 9, 0.4, 14, 2.5, 19, 42),
      road('primary', ['primary', 'trunk'], '#9a83c4', 6, 6, 0.4, 14, 3.5, 19, 56),
      road('motorway', ['motorway'], '#c98aa6', 5, 5, 0.5, 14, 4, 19, 64),
      {
        id: 'rail',
        type: 'line',
        source: 'osm',
        'source-layer': 'transportation',
        minzoom: 10,
        filter: cls('rail', 'transit'),
        paint: { 'line-color': '#5f8f9c', 'line-width': byZoom(10, 0.4, 16, 2, 19, 6), 'line-dasharray': [4, 2] },
      },
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source: 'osm',
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, '#343a6e', 25, '#4c4f94', 80, '#7a68bd', 200, '#e08fb0'],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': 0.92,
          'fill-extrusion-vertical-gradient': true,
        },
      },
      {
        id: 'road-names',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'transportation_name',
        minzoom: 13,
        layout: { 'symbol-placement': 'line', 'text-field': NAME, 'text-font': FONT, 'text-size': 11 },
        paint: { 'text-color': '#c5c4ea', 'text-halo-color': '#12152e', 'text-halo-width': 1.4 },
      },
      {
        id: 'peaks',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'mountain_peak',
        minzoom: 10,
        filter: ['all', ['has', 'name'], ['has', 'ele']],
        layout: { 'text-field': ['concat', '▲ ', NAME, '\n', ['to-string', ['get', 'ele']], 'm'], 'text-font': FONT, 'text-size': 12 },
        paint: { 'text-color': '#ffd3b0', 'text-halo-color': '#12152e', 'text-halo-width': 1.4 },
      },
      {
        id: 'places',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'place',
        layout: {
          'text-field': NAME,
          'text-font': FONT,
          'text-size': ['match', ['get', 'class'], ['country', 'state', 'province', 'city'], 16, 'town', 14, 12],
          'symbol-sort-key': ['coalesce', ['get', 'rank'], 99],
        },
        paint: { 'text-color': '#f1f0ff', 'text-halo-color': '#12152e', 'text-halo-width': 1.6 },
      },
    ],
  }
}

/** The same, without relief or buildings: cheap enough for a second map */
function flat(): StyleSpecification {
  const { terrain: _, sky: __, ...s } = style()
  return {
    ...s,
    sources: { osm: s.sources.osm! },
    layers: s.layers
      .filter((l) => l.id !== 'hillshade')
      .map((l) => (l.id === 'buildings' ? ({ ...l, layout: { visibility: 'none' } } as LayerSpecification) : l)),
  }
}

export function createMap(container: HTMLElement, options: Partial<maplibregl.MapOptions> = {}, plain = false) {
  return new maplibregl.Map({
    container,
    style: plain ? flat() : style(),
    maxPitch: 85,
    localIdeographFontFamily: "'Hiragino Sans', 'Noto Sans JP', sans-serif",
    attributionControl: {
      compact: true,
      customAttribution:
        '標高: 国土地理院（測量法に基づく国土地理院長承認（使用）R 8JHs 131）',
    },
    ...options,
  })
}

/** Metres as a line width, right at every zoom */
const metres = (m: number, lat: number) => {
  const at = (z: number) => (m * 512 * 2 ** z) / (40_075_017 * Math.cos((lat * Math.PI) / 180))
  return ['interpolate', ['exponential', 2], ['zoom'], 10, at(10), 22, at(22)] as unknown as ExpressionSpecification
}

/** For the ride: the map's streets no wider than ours, which are laid over them near by */
export function slimRoads(map: maplibregl.Map, lat: number) {
  for (const [id, wide, color] of [['minor', 3.6, '#30325a'], ['secondary', 6, '#363861'], ['primary', 7.6, '#3e3c68']] as const) {
    map.setPaintProperty(id, 'line-width', metres(wide, lat))
    map.setPaintProperty(id, 'line-color', color)
  }
}

/** How near the haze comes: 0 for hardly, 1 for a few hundred metres, and beyond */
export function setHaze(map: maplibregl.Map, near: number) {
  haze.value = 1900 * 0.34 ** near
  map.setSky({ ...SKY, 'fog-ground-blend': Math.max(0.05, 0.55 - 0.4 * near) })
}

/** The parts of a run that aren't in a tunnel */
function open(c: Course, r: { from: number; to: number; color: string }) {
  const out: (typeof r)[] = []
  for (let i = r.from; i < r.to; i++) {
    if (tunnelAt(c, (i + 0.5) * c.step)) continue
    const last = out.at(-1)
    if (last?.to === i) last.to = i + 1
    else out.push({ from: i, to: i + 1, color: r.color })
  }
  return out
}

/** Draws the course, coloured by slope, with a glow under it; undefined clears it */
export function showCourse(map: maplibregl.Map, course: Course | undefined, hideTunnels = false) {
  const data: FeatureCollection = {
    type: 'FeatureCollection',
    features: course
      ? gradeRuns(course)
          .flatMap((r) => (hideTunnels ? open(course, r) : [r]))
          .map((r) => ({
          type: 'Feature',
          properties: { color: r.color },
          geometry: { type: 'LineString', coordinates: course.points.slice(r.from, r.to + 1) },
        }))
      : [],
  }
  const source = map.getSource<maplibregl.GeoJSONSource>('course')
  if (source) return void source.setData(data)
  map.addSource('course', { type: 'geojson', data })
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  map.addLayer(
    { id: 'course-glow', type: 'line', source: 'course', layout, paint: { 'line-color': ['get', 'color'], 'line-width': byZoom(8, 8, 14, 16, 19, 110), 'line-blur': byZoom(8, 6, 14, 12, 19, 80), 'line-opacity': 0.55 } },
    'buildings',
  )
  map.addLayer(
    { id: 'course-line', type: 'line', source: 'course', layout, paint: { 'line-color': ['get', 'color'], 'line-width': byZoom(8, 2.5, 14, 4.5, 19, 20) } },
    'buildings',
  )
}

/** While a route is being looked for: lights run from point to point. Returns its stop. */
export function showSearch(map: maplibregl.Map, points: LngLat[]) {
  const data: FeatureCollection = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points } }] }
  const source = map.getSource<maplibregl.GeoJSONSource>('search')
  if (source) source.setData(data)
  else {
    map.addSource('search', { type: 'geojson', data })
    map.addLayer({ id: 'search', type: 'line', source: 'search', paint: { 'line-color': '#35f0d8', 'line-width': 3, 'line-opacity': 0.55, 'line-dasharray': [1.5, 2] } })
  }
  map.setLayoutProperty('search', 'visibility', 'visible')

  const LIGHTS = 9
  const lights = Array.from({ length: LIGHTS }, (_, i) => {
    const el = document.createElement('div')
    el.className = 'search-light'
    el.style.setProperty('--size', `${16 - i * 1.4}px`)
    el.style.setProperty('--glow', String(1 - i / LIGHTS))
    return new maplibregl.Marker({ element: el }).setLngLat(points[0]!).addTo(map)
  })
  const cum = cumulative(points)
  const total = cum.at(-1)!
  const at = (d: number): LngLat => {
    let i = 1
    while (i < points.length - 1 && cum[i]! < d) i++
    const t = Math.max(0, Math.min(1, (d - cum[i - 1]!) / (cum[i]! - cum[i - 1]! || 1)))
    const [a, b] = [points[i - 1]!, points[i]!]
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
  }
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const LAP_MS = 1300
  const from = performance.now()
  let frame = 0
  const step = (now: number) => {
    // A comet: a head, and a tail that catches it up at the end
    lights.forEach((m, i) => m.setLngLat(at(Math.max(0, Math.min(1, ((((now - from) / LAP_MS) % 1) * 1.2 - i * 0.022))) * total)))
    frame = requestAnimationFrame(step)
  }
  if (!still) step(from)
  let stopped = false
  return () => {
    // Once only: a later search may be showing by the time a stale one ends
    if (stopped) return
    stopped = true
    cancelAnimationFrame(frame)
    lights.forEach((m) => m.remove())
    if (map.getLayer('search')) map.setLayoutProperty('search', 'visibility', 'none')
  }
}

export function courseBounds(course: Course) {
  const b = new maplibregl.LngLatBounds()
  for (const p of course.points) b.extend(p)
  return b
}

export { maplibregl }
