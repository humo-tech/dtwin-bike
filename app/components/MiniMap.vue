<script setup lang="ts">
// Where you are: the streets round the rider, the way they're heading up; click for the whole course
import { pointAt, type Course } from '~/lib/course'
import { courseBounds, createMap, EDGE, maplibregl, showCourse } from '~/lib/map'
import { pathHeading } from '~/lib/roadPath'

const props = defineProps<{ course: Course; at: number }>()

const ZOOM = 12.8 // 1.8 km or so across: the rivers and main roads that tell you where you are
const TICK_MS = 200 // as often as `at` changes
const el = ref<HTMLDivElement>()
const whole = ref(false)
let map: maplibregl.Map | undefined
let rider: maplibregl.Marker | undefined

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
  </button>
</template>

<style scoped>
.minimap { width: 200px; height: 200px; padding: 0; overflow: hidden; border: 2px solid rgb(243 242 255 / 85%); box-shadow: 0 0 0 1px rgb(11 14 32 / 70%), 0 6px 20px rgb(0 0 0 / 45%); }
.minimap:hover { border-color: var(--accent); }
.map { display: block; width: 100%; height: 100%; pointer-events: none; }
</style>

<style>
.minimap-rider { width: 18px; height: 22px; background: #fff; clip-path: polygon(50% 0, 100% 100%, 50% 76%, 0 100%); }
</style>
