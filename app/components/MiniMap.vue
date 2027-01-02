<script setup lang="ts">
// Where you are: the streets round the rider, the way they're heading up; click for the whole course
import { pointAt, type Course } from '~/lib/course'
import type { Landmark } from '~/lib/landmarks'
import { courseBounds, createMap, EDGE, maplibregl, showCourse } from '~/lib/map'
import { whereabouts } from '~/lib/placeSign'
import { pathHeading } from '~/lib/roadPath'

const props = defineProps<{ course: Course; at: number; /** What the coach speaks of */ place?: Landmark }>()

const ZOOM = 12.8 // 1.8 km or so across: the rivers and main roads that tell you where you are
const TICK_MS = 200 // as often as `at` changes
const el = ref<HTMLDivElement>()
const whole = ref(false)
let map: maplibregl.Map | undefined
let rider: maplibregl.Marker | undefined
let spot: maplibregl.Marker | undefined

const bearing = () => {
  const [e, n] = pathHeading(props.course, props.at)
  return (Math.atan2(e, n) * 180) / Math.PI
}

function follow(duration = TICK_MS) {
  const p = pointAt(props.course, props.at)
  rider?.setLngLat(p).setRotation(bearing())
  if (!whole.value) map?.easeTo({ center: p, bearing: bearing(), zoom: ZOOM, duration, easing: (t) => t })
}

function toggle() {
  whole.value = !whole.value
  if (whole.value) map?.fitBounds(courseBounds(props.course), { padding: 22, bearing: 0, duration: 600 })
  else follow(600)
}

watch(() => props.at, () => follow())
watch(() => props.place, (place) => {
  spot?.remove()
  spot = undefined
  if (!place || !map) return
  const element = document.createElement('div')
  element.className = 'minimap-place'
  spot = new maplibregl.Marker({ element }).setLngLat(place.at).addTo(map)
})

onMounted(() => {
  const p = pointAt(props.course, props.at)
  // The big map behind it carries the attribution
  map = createMap(el.value!, { center: p, zoom: ZOOM, bearing: bearing(), interactive: false, attributionControl: false }, true)
  map.addControl(new maplibregl.ScaleControl({ maxWidth: 70 }), 'bottom-left')
  const arrow = document.createElement('div')
  arrow.className = 'minimap-rider'
  rider = new maplibregl.Marker({ element: arrow, rotationAlignment: 'map' }).setLngLat(p).setRotation(bearing()).addTo(map)
  map.once('load', () => {
    showCourse(map!, props.course)
    // Too small for slopes and edges: one bright line
    for (const id of ['course-glow', 'course-rim', 'course-edge']) map!.setLayoutProperty(id, 'visibility', 'none')
    map!.setPaintProperty('course-line', 'line-color', EDGE)
  })
})
onBeforeUnmount(() => {
  map?.remove()
  map = undefined
})
</script>

<template>
  <button class="panel minimap" :aria-label="whole ? 'ミニマップ: 現在地のまわりを表示' : 'ミニマップ: コース全体を表示'" :title="whole ? '現在地のまわり' : 'コース全体'" @click="toggle">
    <span ref="el" class="map" />
    <span v-if="place" class="place"><b>{{ place.name }}</b><small>{{ whereabouts(place) }}</small></span>
  </button>
</template>

<style scoped>
/* Its name along the top: beside its dot it would run off the map */
.place { position: absolute; inset: 0 0 auto; display: grid; padding: 4px 8px 5px; line-height: 1.25; background: rgb(20 23 43 / 88%); border-bottom: 2px solid var(--accent); }
.place b { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; }
.place small { color: var(--accent); font-size: 11px; }
.minimap { width: 200px; height: 200px; padding: 0; overflow: hidden; border: 2px solid rgb(243 242 255 / 85%); box-shadow: 0 0 0 1px rgb(11 14 32 / 70%), 0 6px 20px rgb(0 0 0 / 45%); }
.minimap:hover { border-color: var(--accent); }
.map { display: block; width: 100%; height: 100%; pointer-events: none; }
</style>

<style>
.minimap-rider { width: 18px; height: 22px; background: #fff; clip-path: polygon(50% 0, 100% 100%, 50% 76%, 0 100%); }
.minimap-place { width: 12px; height: 12px; border-radius: 50%; background: #ff4f8b; border: 2px solid #fff; }
.minimap-place::after { content: ''; position: absolute; inset: -2px; border-radius: 50%; border: 3px solid #ff4f8b; animation: minimap-ping 1.1s ease-out infinite; }
@keyframes minimap-ping { to { transform: scale(4.5); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .minimap-place::after { animation: none; transform: scale(1.8); } }
</style>
