// The planner's map and the minimap: OpenStreetMap vector tiles (OpenFreeMap, OpenMapTiles schema) over Mapterhorn's
// terrain, in a style of our own: dusk, dark land, roads and buildings that glow
import * as maplibregl from 'maplibre-gl'
import type { ExpressionSpecification, LayerSpecification, StyleSpecification } from 'maplibre-gl'
// MapLibre looks for its worker next to its own module, which bundling moves
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import type { FeatureCollection } from 'geojson'
import { cumulative, type LngLat } from './geo'
import { gradeRuns, type Course } from './course'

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

/** Every colour of the map */
const c = {
  ground: '#171b36',
  wood: '#12353c',
  farmland: '#24304a',
  grass: '#1a4044',
  park: '#15454a',
  highlight: '#8b5f86',
  shadow: '#060818',
  accent: '#1d2150',
  water: '#0d3f66',
  shore: '#2fb4d8',
  river: '#1f7aa8',
  rail: '#5f8f9c',
  roadName: '#c5c4ea',
  peak: '#ffd3b0',
  place: '#f1f0ff',
  halo: '#12152e',
  path: '#4a4f7c',
  minor: '#4d5488',
  secondary: '#6b6fae',
  primary: '#9a83c4',
  motorway: '#c98aa6',
  building0: '#343a6e',
  building1: '#4c4f94',
  building2: '#7a68bd',
  building3: '#e08fb0',
}

/** How solid the buildings are, with no course among them */
const SOLID = 0.92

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
      { id: 'ground', type: 'background', paint: { 'background-color': c.ground } },
      {
        id: 'wood',
        type: 'fill',
        source: 'osm',
        'source-layer': 'landcover',
        filter: cls('wood', 'grass', 'farmland', 'wetland'),
        paint: { 'fill-color': ['match', ['get', 'class'], 'wood', c.wood, 'farmland', c.farmland, c.grass], 'fill-opacity': 0.85 },
      },
      { id: 'park', type: 'fill', source: 'osm', 'source-layer': 'park', minzoom: 11, paint: { 'fill-color': c.park, 'fill-opacity': 0.35 } },
      {
        id: 'hillshade',
        type: 'hillshade',
        source: 'shade',
        paint: {
          'hillshade-exaggeration': 0.55,
          'hillshade-illumination-direction': 285,
          'hillshade-illumination-anchor': 'map',
          'hillshade-highlight-color': c.highlight,
          'hillshade-shadow-color': c.shadow,
          'hillshade-accent-color': c.accent,
        },
      },
      { id: 'water', type: 'fill', source: 'osm', 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'shore', type: 'line', source: 'osm', 'source-layer': 'water', minzoom: 9, paint: { 'line-color': c.shore, 'line-opacity': 0.5, 'line-width': 1 } },
      { id: 'river', type: 'line', source: 'osm', 'source-layer': 'waterway', paint: { 'line-color': c.river, 'line-width': byZoom(9, 0.5, 14, 1.5, 18, 8) } },
      road('path', ['path', 'track'], c.path, 13, 13, 0.4, 16, 1.5, 19, 8),
      road('minor', ['minor', 'service'], c.minor, 12, 12, 0.3, 15, 2, 19, 26),
      road('secondary', ['secondary', 'tertiary'], c.secondary, 9, 9, 0.4, 14, 2.5, 19, 42),
      road('primary', ['primary', 'trunk'], c.primary, 6, 6, 0.4, 14, 3.5, 19, 56),
      road('motorway', ['motorway'], c.motorway, 5, 5, 0.5, 14, 4, 19, 64),
      {
        id: 'rail',
        type: 'line',
        source: 'osm',
        'source-layer': 'transportation',
        minzoom: 10,
        filter: cls('rail', 'transit'),
        paint: { 'line-color': c.rail, 'line-width': byZoom(10, 0.4, 16, 2, 19, 6), 'line-dasharray': [4, 2] },
      },
      {
        id: 'buildings',
        type: 'fill-extrusion',
        source: 'osm',
        'source-layer': 'building',
        minzoom: 13,
        paint: {
          'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 5], 0, c.building0, 25, c.building1, 80, c.building2, 200, c.building3],
          'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 5],
          'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
          'fill-extrusion-opacity': SOLID,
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
        paint: { 'text-color': c.roadName, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
      },
      {
        id: 'peaks',
        type: 'symbol',
        source: 'osm',
        'source-layer': 'mountain_peak',
        minzoom: 10,
        filter: ['all', ['has', 'name'], ['has', 'ele']],
        layout: { 'text-field': ['concat', '▲ ', NAME, '\n', ['to-string', ['get', 'ele']], 'm'], 'text-font': FONT, 'text-size': 12 },
        paint: { 'text-color': c.peak, 'text-halo-color': c.halo, 'text-halo-width': 1.4 },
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
        paint: { 'text-color': c.place, 'text-halo-color': c.halo, 'text-halo-width': 1.6 },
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

/** Of the course's edges, which no slope has. Shores are much like it, so it's broad, and glows */
export const EDGE = '#35f0d8'

/** Draws the course, coloured by slope, between bright edges; undefined clears it */
export function showCourse(map: maplibregl.Map, course: Course | undefined) {
  const data: FeatureCollection = {
    type: 'FeatureCollection',
    features: course
      ? gradeRuns(course).map((r) => ({
          type: 'Feature',
          properties: { color: r.color },
          geometry: { type: 'LineString', coordinates: course.points.slice(r.from, r.to + 1) },
        }))
      : [],
  }
  // Buildings let it show through: lines lie on the land, so none can be drawn over them
  map.setPaintProperty('buildings', 'fill-extrusion-opacity', course ? 0.55 : SOLID)
  const source = map.getSource<maplibregl.GeoJSONSource>('course')
  if (source) return void source.setData(data)
  map.addSource('course', { type: 'geojson', data })
  const layout = { 'line-cap': 'round', 'line-join': 'round' } as const
  // A double line: a level stretch is as pale as the roads, but nothing else on the map has edges of this colour
  const line = (id: string, color: string | ExpressionSpecification, widths: number[], more: object = {}) =>
    map.addLayer({ id, type: 'line', source: 'course', layout, paint: { 'line-color': color, 'line-width': byZoom(...widths), ...more } }, 'buildings')
  line('course-glow', EDGE, [8, 26, 14, 54, 19, 170], { 'line-blur': byZoom(8, 20, 14, 42, 19, 120), 'line-opacity': 0.75 })
  line('course-rim', '#070a1c', [8, 13, 14, 25, 19, 72])
  line('course-edge', EDGE, [8, 10.5, 14, 21, 19, 62])
  line('course-gap', '#070a1c', [8, 6.5, 14, 12.5, 19, 42])
  line('course-line', ['get', 'color'], [8, 4.5, 14, 8.5, 19, 30])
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
