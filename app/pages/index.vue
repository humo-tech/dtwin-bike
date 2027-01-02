<script setup lang="ts">
// Plan: click out a route on real roads, or bring one in, see its slopes, and keep it
import { buildCourse } from '~/lib/buildCourse'
import { pointAt, type Course } from '~/lib/course'
import { encodeRide, readFitRide, readFitTrack } from '~/lib/fit'
import type { LngLat } from '~/lib/geo'
import { download, readGpx, readKml, writeGpx } from '~/lib/gpx'
import { findLoop } from '~/lib/loop'
import { courseBounds, createMap, maplibregl, showCourse, showSearch } from '~/lib/map'
import { laidOnRoads } from '~/lib/matching'
import { isOutline, missed, MOST, readPoints, thinned, withoutSpurs } from '~/lib/outline'
import { fits, lineOf } from '~/lib/replay'
import { findPlaces, type Place } from '~/lib/places'
import { findRoad, findRoute } from '~/lib/routing'
import { shelf, UNDO_MS } from '~/lib/shelf'
import { few, ORDERS, type Order } from '~/lib/order'
import { rides, routes, type SavedRide, type SavedRoute } from '~/lib/store'
import { readText } from '~/lib/text'

const { hasServer } = useRuntimeConfig().public
const undoTime = `${UNDO_MS}ms`
const VIEW_KEY = 'dtwin-bike:view'

const el = ref<HTMLDivElement>()
const scale = ref<HTMLDivElement>()
const waypoints = shallowRef<LngLat[]>([])
const course = shallowRef<Course>()
const name = ref('')
const savedId = ref<string>()
const justSaved = ref(false)
const busy = ref('')
const error = ref('')
/** The saved route whose name is being changed in the list */
const renaming = reactive({ id: '', text: '' })
const notice = ref('')
/** What was brought in, as recorded and on the roads, while it is on the map */
const brought = shallowRef<{ line: LngLat[]; roads?: { line: LngLat[]; share: number }; onRoads: boolean }>()
const routeList = shelf<SavedRoute>(routes)
const rideList = shelf<SavedRide>(rides)
const { items: savedRoutes, gone: goneRoutes } = routeList
const { items: savedRides, gone: goneRides } = rideList
const ORDER_KEY = 'dtwin-bike:order'
const order = ref<Order>('newest')
const unfolded = ref(false)
const ROUTES_SHOWN = 5
const RIDES_SHOWN = 3
const sortedRoutes = computed(() => [...savedRoutes.value].sort(ORDERS[order.value].by))
const shownRoutes = computed(() => (unfolded.value ? sortedRoutes.value : few(sortedRoutes.value, ROUTES_SHOWN, (r) => r.id === savedId.value || r.id === renaming.id || goneRoutes.has(r.id))))
const ridesUnfolded = ref(false)
const shownRides = computed(() => ridesUnfolded.value ? savedRides.value : few(savedRides.value, RIDES_SHOWN, (r) => goneRides.has(r.id)))
watch(order, (o) => localStorage.setItem(ORDER_KEY, o))
const outline = reactive({ open: false, text: '' })
/** The waypoints came from elsewhere and are only roughly where they should be */
let rough = false
const places = reactive({ text: '', asked: '', busy: false, error: '', list: [] as Place[] })
const loop = reactive({ open: false, km: 50 })
const garmin = reactive({ configured: false, open: false, list: [] as { id: number; name: string; date: string; metres?: number }[] })

let map: maplibregl.Map | undefined
let markers: maplibregl.Marker[] = []
let cursor: maplibregl.Marker | undefined
let work: AbortController | undefined
let asking: AbortController | undefined
let pin: maplibregl.Marker | undefined

const km = (m: number) => (m / 1000).toFixed(1)

function drawMarkers() {
  markers.forEach((m) => m.remove())
  markers = waypoints.value.map((p, i) => {
    const dot = document.createElement('div')
    dot.className = 'waypoint'
    dot.textContent = i === 0 ? 'S' : String(i)
    dot.title = 'ドラッグで移動、右クリックで削除'
    dot.addEventListener('contextmenu', (ev) => {
      ev.preventDefault()
      ev.stopPropagation()
      edit(waypoints.value.filter((_, j) => j !== i))
    })
    dot.addEventListener('click', (ev) => ev.stopPropagation())
    const marker = new maplibregl.Marker({ element: dot, draggable: true }).setLngLat(p).addTo(map!)
    marker.on('dragend', () => {
      const { lng, lat } = marker.getLngLat()
      edit(waypoints.value.map((w, j) => (j === i ? [lng, lat] : w)))
    })
    return marker
  })
}

function show(c: Course | undefined, fit = false) {
  course.value = c
  showCourse(map!, c)
  if (c && fit) map!.fitBounds(courseBounds(c), { padding: { top: 60, bottom: 190, left: 390, right: 60 }, pitch: 50, duration: 1200 })
}

/** Runs one job at a time; a newer one takes over */
async function run(label: string, job: (signal: AbortSignal) => Promise<void>) {
  work?.abort()
  const mine = (work = new AbortController())
  busy.value = label
  error.value = ''
  notice.value = ''
  try {
    await job(mine.signal)
  } catch (e) {
    if (!mine.signal.aborted) error.value = (e as { statusMessage?: string }).statusMessage ?? (e as Error).message
  } finally {
    if (work === mine) busy.value = ''
  }
}

function edit(points: LngLat[], fit = false) {
  waypoints.value = points
  brought.value = undefined
  savedId.value = undefined
  drawMarkers()
  if (!points.length) rough = false
  if (points.length < 2) {
    work?.abort()
    busy.value = ''
    notice.value = ''
    show(undefined)
    return
  }
  void run('道を探しています…', async (signal) => {
    // Lets a burst of clicks settle, and spares the public routing servers
    await new Promise((r) => setTimeout(r, 350))
    signal.throwIfAborted()
    // The old line would pass for the answer
    show(undefined)
    const stop = map!.isStyleLoaded() || map!.getSource('course') ? showSearch(map!, points) : undefined
    signal.addEventListener('abort', () => stop?.())
    let onRoads: boolean
    let astray: number[] = []
    try {
      const found = await findRoute(points, signal)
      onRoads = found.onRoads
      busy.value = '勾配を調べています…'
      const line = rough ? withoutSpurs(found.line) : found.line
      const c = await buildCourse(line, signal)
      if (rough) astray = missed(line, points)
      show(c, fit)
    } finally {
      stop?.()
    }
    if (!onRoads) notice.value = '車道だけではつながらなかったので、自転車向けの経路にしました。歩道や細い道を通ることがあります。経由点を車道の上に動かすと直ることがあります。'
    else if (astray.length) notice.value = `${astray.map((i) => (i ? i : 'S')).join('・')} の点は近くに車道がなく、離れた所を通っています。遠回りになっていたら、点を道の上に動かすか、右クリックで消してください。`
  })
}

async function search() {
  const text = places.text.trim()
  if (!text || places.busy) return
  const mine = (asking = new AbortController())
  Object.assign(places, { busy: true, error: '', list: [], asked: '' })
  try {
    const { lng, lat } = map!.getCenter()
    places.list = await findPlaces(text, [lng, lat], mine.signal)
    places.asked = text
    if (places.list[0]) goTo(places.list[0])
  } catch (e) {
    if (!mine.signal.aborted) places.error = e instanceof TypeError ? '検索サービスにつながりません' : (e as Error).message
  } finally {
    places.busy = false
  }
}

function goTo(p: Place) {
  pin?.remove()
  pin = new maplibregl.Marker({ color: '#ffb454' }).setLngLat(p.at).addTo(map!)
  if (p.extent) map!.fitBounds(p.extent, { padding: 60, maxZoom: 15, pitch: map!.getPitch(), bearing: map!.getBearing(), duration: 1200 })
  else map!.flyTo({ center: p.at, zoom: 15, duration: 1200 })
}

function endSearch() {
  pin?.remove()
  pin = undefined
  Object.assign(places, { text: '', asked: '', error: '', list: [] })
}

function reset() {
  name.value = ''
  error.value = ''
  edit([])
}

async function adopt(track: { line: LngLat[]; name?: string }, fallback: string, signal: AbortSignal) {
  busy.value = '道に沿わせています…'
  const roads = await laidOnRoads(track.line, signal)
  busy.value = '勾配を調べています…'
  const c = await buildCourse(roads?.line ?? track.line, signal)
  waypoints.value = []
  rough = false
  savedId.value = undefined
  drawMarkers()
  name.value = track.name ?? fallback
  brought.value = { line: track.line, roads, onRoads: !!roads }
  show(c, true)
}

/** Between the track as it was recorded and the same on the roads */
function swapTrack() {
  const b = brought.value
  if (!b?.roads) return
  const onRoads = !b.onRoads
  void run('勾配を調べています…', async (signal) => {
    const c = await buildCourse(onRoads ? b.roads!.line : b.line, signal)
    savedId.value = undefined
    brought.value = { ...b, onRoads }
    show(c)
  })
}

/** A route out of a few rough points: they become the waypoints, to be moved like any other */
function sketch(points: LngLat[], called: string) {
  const few = thinned(points)
  name.value = called
  rough = true
  edit(few, true)
  // There at once, in case no road is found and the points need moving
  const around = new maplibregl.LngLatBounds()
  few.forEach((p) => around.extend(p))
  map!.fitBounds(around, { padding: { top: 60, bottom: 190, left: 390, right: 60 }, maxZoom: 15, duration: 800 })
  if (few.length < points.length) notice.value = `${points.length} 点のうち、形をよく表す ${MOST} 点を経由点にしました。`
}

/** Another way round each time it's asked */
function makeLoop() {
  const start = waypoints.value[0] ?? course.value?.points[0]
  if (!start) return
  const metres = loop.km * 1000
  void run(`${loop.km} km の周回を探しています…`, async (signal) => {
    const found = await findLoop(start, metres, Math.random() * 2 * Math.PI, (points) => findRoad(points, signal), signal).catch((e) => {
      signal.throwIfAborted()
      throw e instanceof TypeError ? new Error('経路サーバーにつながりません') : new Error('ここを起点に周回できる車道が見つかりません。起点を道の近くに動かしてみてください')
    })
    signal.throwIfAborted()
    busy.value = '勾配を調べています…'
    const c = await buildCourse(found.line, signal)
    rough = true
    brought.value = undefined
    savedId.value = undefined
    waypoints.value = found.points
    drawMarkers()
    name.value = `${loop.km} km 周回`
    show(c, true)
    const twice = Math.round(found.twice * 100)
    notice.value = [
      missed(found.line, [start]).length > 0 && '起点の近くに車道がないので、いちばん近い道から始まります。',
      Math.abs(found.length / metres - 1) > 0.1 && `ぴったりの道がなく、${km(found.length)} km になりました。`,
      twice > 20 && `ほかに道が少なく、${twice}% は同じ道を通ります。`,
    ].filter(Boolean).join('')
  })
}

function sketchText() {
  error.value = ''
  try {
    sketch(readPoints(outline.text), '')
    outline.open = false
  } catch (e) {
    error.value = (e as Error).message
  }
}

function importFile(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  void run('読み込み中…', async (signal) => {
    const called = file.name.replace(/\.\w+$/, '').normalize('NFC')
    const bytes = new Uint8Array(await file.arrayBuffer())
    const kind = /\.(\w+)$/.exec(file.name)?.[1]?.toLowerCase()
    if (kind === 'csv' || kind === 'txt') return sketch(readPoints(readText(bytes)), called)
    const track = kind === 'gpx' ? readGpx(readText(bytes)) : kind === 'kml' ? readKml(readText(bytes)) : readFitTrack(bytes)
    signal.throwIfAborted()
    if (isOutline(track.line)) sketch(track.line, track.name ?? called)
    else await adopt(track, called, signal)
  })
}

/** Plays a ride over, on the route it was ridden on; where none is saved, on one made out of its own track */
async function replay(r: SavedRide, own = true, signal?: AbortSignal) {
  if (!r.course) {
    const all = [...savedRoutes.value].sort((a, b) => Number(b.id === r.routeId) - Number(a.id === r.routeId))
    const on = all.find((o) => !goneRoutes.has(o.id) && fits(o.course, r.samples))
    if (on) r = { ...r, routeId: on.id }
    else {
      busy.value = '走った道を調べています…'
      const line = lineOf(r.samples)
      // What the app wrote lies on the roads already
      const roads = own ? undefined : await laidOnRoads(line, signal)
      r = { ...r, course: await buildCourse(roads?.line ?? line, signal) }
    }
    signal?.throwIfAborted()
    await rides.put(r)
  }
  await navigateTo(`/ride/${r.id}?replay`)
}

function importRide(ev: Event) {
  const input = ev.target as HTMLInputElement
  const file = input.files?.[0]
  input.value = ''
  if (!file) return
  void run('走行記録を読んでいます…', async (signal) => {
    const { samples, climb, own } = readFitRide(new Uint8Array(await file.arrayBuffer()))
    signal.throwIfAborted()
    const startedAt = samples[0]!.t
    // Files keep whole seconds
    const known = savedRides.value.find((r) => !goneRides.has(r.id) && r.samples.length === samples.length && Math.abs(r.samples[0]!.t - startedAt) < 2000)
    await replay(known ?? { id: crypto.randomUUID(), routeId: '', name: file.name.replace(/\.\w+$/, '').normalize('NFC'), startedAt, climb, samples }, own, signal)
  })
}

function openGarmin() {
  garmin.open = !garmin.open
  if (!garmin.open || !garmin.configured || garmin.list.length) return
  void run('Garmin から取得中…', async () => {
    garmin.list = await $fetch('/api/garmin/activities')
  })
}

function moreGarmin() {
  void run('Garmin から取得中…', async () => {
    garmin.list.push(...(await $fetch('/api/garmin/activities', { query: { start: garmin.list.length } })))
  })
}

function importGarmin(a: { id: number; name: string }) {
  void run('Garmin から取得中…', async (signal) => {
    const zip = await $fetch<ArrayBuffer>(`/api/garmin/${a.id}`, { responseType: 'arrayBuffer', signal })
    await adopt(readFitTrack(new Uint8Array(zip)), a.name, signal)
    garmin.open = false
  })
}

async function save() {
  if (!course.value) return
  const id = savedId.value ?? crypto.randomUUID()
  await routes.put({
    id,
    name: name.value.trim() || `ルート ${km(course.value.length)} km`,
    createdAt: Date.now(),
    waypoints: waypoints.value.map((w) => [...w] as LngLat),
    course: course.value,
  })
  savedId.value = id
  await routeList.load()
  return id
}

async function rename(id: string, text: string) {
  const r = savedRoutes.value.find((o) => o.id === id)
  const to = text.trim()
  if (!r || !to || to === r.name || goneRoutes.has(id)) return
  await routes.put({ ...r, name: to })
  await routeList.load()
  if (savedId.value === id) name.value = to
}

/** The name in the panel below; that of a saved route counts at once */
async function renamePlanned() {
  error.value = ''
  try {
    if (savedId.value) await rename(savedId.value, name.value)
  } catch (e) {
    error.value = `名前を変えられません: ${(e as Error).message}`
  }
}

async function startRenaming(r: SavedRoute) {
  Object.assign(renaming, { id: r.id, text: r.name })
  await nextTick()
  document.querySelector<HTMLInputElement>('#rename')?.select()
}

async function endRenaming(keep: boolean) {
  const { id, text } = renaming
  // Leaving the field comes after Enter and Esc as well
  if (!id) return
  renaming.id = ''
  error.value = ''
  try {
    if (keep) await rename(id, text)
  } catch (e) {
    error.value = `名前を変えられません: ${(e as Error).message}`
  }
}

async function saveNow() {
  error.value = ''
  try {
    await save()
    justSaved.value = true
    setTimeout(() => (justSaved.value = false), 1500)
  } catch (e) {
    error.value = `保存できません: ${(e as Error).message}`
  }
}

async function ride() {
  try {
    if (savedId.value) await rename(savedId.value, name.value)
    const id = savedId.value ?? (await save())
    if (id) await navigateTo(`/ride/${id}`)
  } catch (e) {
    error.value = `保存できません: ${(e as Error).message}`
  }
}

function open(r: SavedRoute) {
  work?.abort()
  busy.value = ''
  error.value = ''
  notice.value = ''
  waypoints.value = r.waypoints
  rough = false
  brought.value = undefined
  name.value = r.name
  savedId.value = r.id
  drawMarkers()
  show(r.course, true)
}

/** The × deletes, then is the button that brings back. Returns which it did; a double click shouldn't do both */
async function toggleGone<T extends { id: string }>(list: ReturnType<typeof shelf<T>>, item: T, ev: MouseEvent): Promise<'gone' | 'back' | undefined> {
  if (ev.detail > 1) return
  const back = list.gone.has(item.id)
  error.value = ''
  try {
    await (back ? list.restore(item) : list.remove(item))
    return back ? 'back' : 'gone'
  } catch (e) {
    error.value = `${back ? '元に戻せません' : '削除できません'}: ${(e as Error).message}`
  }
}

async function toggleRoute(r: SavedRoute, ev: MouseEvent) {
  const did = await toggleGone(routeList, r, ev)
  if (did === 'gone' && savedId.value === r.id) savedId.value = undefined
  // Still the one on the map
  if (did === 'back' && course.value === r.course) savedId.value = r.id
}

function exportFit(r: SavedRide) {
  try {
    download(`${r.name}.fit`, encodeRide(r.samples, r.climb) as Uint8Array<ArrayBuffer>, 'application/octet-stream')
  } catch (e) {
    error.value = (e as Error).message
  }
}

function hoverAt(s: number | undefined) {
  if (s === undefined || !course.value) {
    cursor?.remove()
    cursor = undefined
    return
  }
  if (!cursor) {
    const dot = document.createElement('div')
    dot.className = 'cursor-dot'
    cursor = new maplibregl.Marker({ element: dot }).setLngLat(pointAt(course.value, s)).addTo(map!)
  } else cursor.setLngLat(pointAt(course.value, s))
}

onMounted(async () => {
  let view = { center: [139.03, 35.225] as LngLat, zoom: 12, pitch: 45, bearing: 0 } // Hakone
  try {
    view = { ...view, ...JSON.parse(localStorage.getItem(VIEW_KEY) ?? '{}') }
  } catch {
    // An unreadable view just starts over
  }
  map = createMap(el.value!, view)
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), 'top-right')
  map.addControl(new maplibregl.GeolocateControl({}), 'top-right')
  // Out of the map's corners, which the panels cover: just over the profile, wherever that ends
  scale.value!.append(new maplibregl.ScaleControl({ maxWidth: 160 }).onAdd(map))
  map.on('click', (ev) => edit([...waypoints.value, [ev.lngLat.lng, ev.lngLat.lat]]))
  map.on('moveend', () => {
    const { lng, lat } = map!.getCenter()
    localStorage.setItem(VIEW_KEY, JSON.stringify({ center: [lng, lat], zoom: map!.getZoom(), pitch: map!.getPitch(), bearing: map!.getBearing() }))
  })
  map.once('style.load', () => showCourse(map!, course.value))
  const wanted = localStorage.getItem(ORDER_KEY)
  if (wanted && Object.hasOwn(ORDERS, wanted)) order.value = wanted as Order
  await routeList.load()
  await rideList.load()
  if (hasServer) garmin.configured = await $fetch('/api/garmin/status').then((r) => r.configured, () => false)
})

onBeforeUnmount(() => {
  work?.abort()
  asking?.abort()
  map?.remove()
  map = undefined
})
</script>

<template>
  <main class="fill">
    <div ref="el" class="fill" />

    <aside class="panel side">
      <h1>dtwin bike</h1>
      <p class="muted">地図をクリックして経由点を置くと、実際の道でつなぎます。</p>

      <form class="row search" role="search" @submit.prevent="search">
        <input v-model="places.text" type="text" placeholder="地名・駅・峠を探す" aria-label="地名を検索" required />
        <button :disabled="places.busy">{{ places.busy ? '検索中…' : '検索' }}</button>
      </form>
      <p v-if="places.error" class="error" role="alert">{{ places.error }}</p>
      <div v-if="places.asked" class="box">
        <p v-if="!places.list.length" class="muted" role="status">「{{ places.asked }}」は見つかりません</p>
        <div v-for="(p, i) in places.list" :key="i" class="line">
          <button class="item" @click="goTo(p)">{{ p.name }}<small class="muted">{{ p.where }}</small></button>
          <button :aria-label="`${p.name} を経由点に追加`" @click="edit([...waypoints, p.at])">＋経由点</button>
        </div>
        <div class="row">
          <button @click="endSearch">閉じる</button>
          <small class="muted">検索: <a href="https://photon.komoot.io" target="_blank" rel="noopener">Photon</a>（OpenStreetMap）</small>
        </div>
      </div>

      <div class="row">
        <button :disabled="!waypoints.length" @click="edit(waypoints.slice(0, -1))">戻す</button>
        <button :disabled="waypoints.length < 2" @click="edit([...waypoints, waypoints[0]!])">周回にする</button>
        <button :disabled="waypoints.length < 2" @click="edit([...waypoints].reverse())">逆向き</button>
        <button :disabled="!waypoints.length && !course" @click="reset">クリア</button>
      </div>
      <div class="row">
        <label class="button">ファイルを読む<input type="file" accept=".gpx,.fit,.zip,.kml,.csv,.txt" hidden @change="importFile" /></label>
        <button :aria-expanded="outline.open" @click="outline.open = !outline.open">点を貼る</button>
        <button :aria-expanded="loop.open" @click="loop.open = !loop.open">周回を作る</button>
        <button v-if="hasServer" :aria-expanded="garmin.open" @click="openGarmin">Garmin から</button>
      </div>

      <form v-if="outline.open" class="box" @submit.prevent="sketchText">
        <label for="points">通る点の座標（1 行に「緯度, 経度」）か、Google マップの「ルート」の URL</label>
        <textarea id="points" v-model="outline.text" rows="5" required spellcheck="false" placeholder="35.2324, 139.1069&#10;35.2445, 139.0480" />
        <button>道をつなぐ</button>
      </form>

      <form v-if="loop.open" class="box" @submit.prevent="makeLoop">
        <label>距離 <input v-model.number="loop.km" type="number" min="5" max="150" required /> km</label>
        <button :disabled="!!busy || (!waypoints.length && !course)">{{ waypoints.length > 1 ? '別の周回を探す' : '周回を探す' }}</button>
        <p class="muted">{{ waypoints.length || course ? '起点は最初の点。押すたびに違う向きで探します。' : '先に地図をクリックして、起点を置いてください。' }}</p>
      </form>

      <section v-if="garmin.open" class="box">
        <template v-if="garmin.configured">
          <button v-for="a in garmin.list" :key="a.id" class="item" @click="importGarmin(a)">
            {{ a.name || a.id }}<small class="muted">{{ a.date.slice(0, 10) }}<template v-if="a.metres"> ・ {{ km(a.metres) }} km</template></small>
          </button>
          <button v-if="garmin.list.length" @click="moreGarmin">もっと見る</button>
        </template>
        <p v-else class="muted">
          <a href="https://connect.garmin.com/app/settings/personalApiToken" target="_blank" rel="noopener">Garmin Connect で API キーを作り</a>、<code>.env</code> の <code>NUXT_GARMIN_API_KEY</code> に入れて再起動すると、過去のアクティビティをルートにできます。保存済みコースは API の対象外なので、GPX / FIT で書き出して読み込んでください。
        </p>
      </section>

      <p v-if="busy" class="busy" role="status"><i aria-hidden="true" />{{ busy }}</p>
      <p v-if="notice" class="muted" role="status">{{ notice }}</p>
      <div v-if="brought && !busy" class="muted brought" role="status">
        <template v-if="!brought.roads">OpenStreetMap の道にうまく重ならなかったので、記録された軌跡のままです。</template>
        <template v-else>
          <p>{{ brought.onRoads ? `OpenStreetMap の道に沿わせました（${Math.floor(brought.roads.share * 100)}%）。` : '記録された軌跡のままです。' }}</p>
          <button @click="swapTrack">{{ brought.onRoads ? '元の軌跡に戻す' : '道に沿わせる' }}</button>
        </template>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>

      <section>
        <div class="row titled">
          <h2>保存したルート</h2>
          <select v-if="savedRoutes.length > 1" v-model="order" aria-label="並び順">
            <option v-for="(o, k) in ORDERS" :key="k" :value="k">{{ o.label }}</option>
          </select>
        </div>
        <p v-if="!savedRoutes.length" class="muted">まだありません</p>
        <TransitionGroup name="row">
          <div v-for="r in shownRoutes" :key="r.id" class="line" :class="{ gone: goneRoutes.has(r.id) }">
            <form v-if="renaming.id === r.id" class="item naming" @submit.prevent="endRenaming(true)">
              <input id="rename" v-model="renaming.text" type="text" aria-label="ルートの名前" @keydown.esc="endRenaming(false)" @blur="endRenaming(true)" />
            </form>
            <button v-else class="item" :aria-pressed="r.id === savedId" :disabled="goneRoutes.has(r.id)" @click="open(r)">
              <span>{{ r.name }}</span><small class="muted">{{ goneRoutes.has(r.id) ? '削除しました' : `${km(r.course.length)} km ・ ↑${r.course.climb.toFixed(0)} m` }}</small>
            </button>
            <button v-if="!goneRoutes.has(r.id) && renaming.id !== r.id" title="名前を変える" :aria-label="`${r.name} の名前を変える`" @click="startRenaming(r)">✎</button>
            <button :aria-label="goneRoutes.has(r.id) ? `${r.name} を元に戻す` : `${r.name} を削除`" @click="toggleRoute(r, $event)">{{ goneRoutes.has(r.id) ? '元に戻す' : '×' }}</button>
          </div>
        </TransitionGroup>
        <button v-if="savedRoutes.length > ROUTES_SHOWN" class="fold" :aria-expanded="unfolded" @click="unfolded = !unfolded">{{ unfolded ? '▴ 折りたたむ' : `▾ すべて表示（全 ${savedRoutes.length} 件）` }}</button>
      </section>

      <section>
        <div class="row titled">
          <h2>走行記録</h2>
          <label class="button small">FIT を読んで再現<input type="file" accept=".fit,.zip" hidden @change="importRide" /></label>
        </div>
        <p v-if="!savedRides.length" class="muted">まだありません</p>
        <TransitionGroup name="row">
          <div v-for="r in shownRides" :key="r.id" class="line" :class="{ gone: goneRides.has(r.id) }">
            <button class="item" title="FIT をダウンロード" :disabled="goneRides.has(r.id)" @click="exportFit(r)">
              <span>{{ r.name }}</span><small v-if="goneRides.has(r.id)" class="muted">削除しました</small><small v-else class="muted">{{ new Date(r.startedAt).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' }) }} ・ {{ km(r.samples.at(-1)?.dist ?? 0) }} km ・ FIT ↓</small>
            </button>
            <button v-if="!goneRides.has(r.id)" title="再現" :aria-label="`${r.name} の走行を再現`" :disabled="!!busy || r.samples.length < 2" @click="run('走行記録を開いています…', (signal) => replay(r, true, signal))">▶</button>
            <button :aria-label="goneRides.has(r.id) ? `${r.name} の記録を元に戻す` : `${r.name} の記録を削除`" @click="toggleGone(rideList, r, $event)">{{ goneRides.has(r.id) ? '元に戻す' : '×' }}</button>
          </div>
        </TransitionGroup>
        <button v-if="savedRides.length > RIDES_SHOWN" class="fold" :aria-expanded="ridesUnfolded" @click="ridesUnfolded = !ridesUnfolded">{{ ridesUnfolded ? '▴ 折りたたむ' : `▾ すべて表示（全 ${savedRides.length} 件）` }}</button>
        <p v-if="savedRides.length" class="muted"><a href="https://connect.garmin.com/modern/import-data" target="_blank" rel="noopener">Garmin Connect のインポート</a>に FIT をドロップすると登録されます。</p>
      </section>
    </aside>

    <div class="foot">
      <div ref="scale" class="scale" />
      <section v-if="course" class="panel bottom">
        <div class="row head">
          <label class="called">名前 <input v-model="name" type="text" :placeholder="`ルート ${km(course.length)} km`" @change="renamePlanned" @keydown.enter="($event.target as HTMLInputElement).blur()" /></label>
          <strong>{{ km(course.length) }} km</strong>
          <strong>↑ {{ course.climb.toFixed(0) }} m</strong>
          <span class="muted">最大 {{ Math.max(...course.grade).toFixed(1) }}%</span>
          <span class="grow" />
          <button @click="download(`${name || 'route'}.gpx`, writeGpx(name || 'route', course), 'application/gpx+xml')">GPX</button>
          <button :disabled="!!busy" @click="saveNow">{{ justSaved ? '保存しました' : '保存' }}</button>
          <button class="primary" :disabled="!!busy" @click="ride">走る ▶</button>
        </div>
        <ElevationProfile :course="course" legend @hover="hoverAt" />
      </section>
    </div>
  </main>
</template>

<style scoped>
.side { position: absolute; top: 14px; left: 14px; width: 320px; max-height: calc(100% - 28px); overflow: auto; padding: 14px 16px; display: grid; gap: 10px; }
h1 { margin: 0; font-size: 20px; letter-spacing: 0.02em; }
h2 { margin: 6px 0; font-size: 13px; color: var(--ink-2); }
p { margin: 0; }
.busy { display: flex; gap: 10px; align-items: center; color: var(--accent); }
.busy i { width: 16px; height: 16px; border-radius: 50%; border: 2px solid rgb(53 240 216 / 25%); border-top-color: var(--accent); animation: spin 0.8s linear infinite; }
@keyframes spin { to { rotate: 360deg; } }
textarea { width: 100%; box-sizing: border-box; resize: vertical; padding: 8px; border: 1px solid var(--line); border-radius: 8px; background: transparent; color: inherit; font: 13px/1.5 ui-monospace, monospace; }
.search { flex-wrap: nowrap; }
.search input { flex: 1; min-width: 0; }
.search button { flex: none; }
.titled { justify-content: space-between; }
.titled select { padding: 2px 6px; border: 1px solid var(--line); border-radius: 8px; background: #171b36; font-size: 12px; }
.small { padding: 3px 10px; font-size: 12px; }
.fold { width: 100%; padding: 4px; font-size: 12px; color: var(--ink-2); }
.box .line { margin: 0; }
.brought { display: grid; gap: 6px; justify-items: start; }
.box { border: 1px solid var(--line); border-radius: 10px; padding: 10px; display: grid; gap: 6px; max-height: 300px; overflow: auto; }
.line { display: flex; gap: 6px; margin-bottom: 6px; }
.line > :not(.item) { flex: none; }
/* Deleted: burning red, with a fuse for the time left to bring it back */
.line.gone { position: relative; }
.gone > button { border-color: rgb(255 77 94 / 55%); color: #ff8d98; animation: struck 0.45s ease-out; }
.gone .item, .gone .item:disabled { opacity: 1; background: rgb(255 45 70 / 15%); box-shadow: inset 0 0 18px rgb(255 45 70 / 22%); }
.gone .item span { background: linear-gradient(#ff4d5e, #ff4d5e) no-repeat 0 55% / 100% 1.5px; animation: strike 0.35s ease-out; }
.gone .item .muted { color: #ff8d98; }
.gone > button:last-child { background: transparent; color: #ffd9dc; font-weight: 600; }
.gone > button:last-child:hover { background: rgb(255 45 70 / 32%); box-shadow: 0 0 14px rgb(255 45 70 / 45%); }
.gone::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: 0; height: 2px; border-radius: 2px; background: #ff4d5e; box-shadow: 0 0 8px #ff4d5e; transform-origin: left; animation: fuse v-bind(undoTime) linear forwards; pointer-events: none; }
@keyframes struck { from { background-color: rgb(255 60 80 / 75%); box-shadow: 0 0 26px rgb(255 45 70 / 80%); } }
@keyframes strike { from { background-size: 0 1.5px; } }
@keyframes fuse { to { transform: scaleX(0); } }
.row-leave-active { transition: opacity 0.3s, transform 0.3s, max-height 0.3s 0.1s, margin 0.3s 0.1s; overflow: hidden; max-height: 90px; }
.row-leave-to { opacity: 0; transform: translateX(-24px); max-height: 0; margin: 0; }
@media (prefers-reduced-motion: reduce) {
  .gone > button, .gone .item span { animation: none; }
  .row-leave-active { transition: none; }
}
.item { flex: 1; text-align: left; min-width: 0; overflow-wrap: anywhere; }
.item small { display: block; }
.item[aria-pressed='true'] { border-color: var(--accent); }
.foot { position: absolute; left: 350px; right: 14px; bottom: 34px; display: grid; gap: 10px; pointer-events: none; }
.bottom { padding: 12px 16px; pointer-events: auto; --profile-h: 80px; }
.scale { justify-self: start; padding: 5px 8px 7px; border-radius: 8px; background: rgb(11 14 32 / 72%); }
.scale :deep(.maplibregl-ctrl-scale) { background: none !important; border-width: 0 2px 2px; border-style: solid; font-size: 13px !important; }
.head { margin-bottom: 10px; }
.grow { flex: 1; }
.called { color: var(--ink-2); font-size: 12px; }
.called input { width: 200px; margin-left: 4px; color: var(--ink); font-size: 14px; }
.naming input { width: 100%; box-sizing: border-box; }
@media (max-width: 800px) {
  .side { width: auto; right: 60px; max-height: 45%; }
  .foot { left: 14px; }
}
</style>

<style>
.waypoint { width: 24px; height: 24px; border-radius: 50%; background: #35f0d8; color: #06201d; border: 2px solid #fff; font: 700 11px/20px system-ui; text-align: center; cursor: grab; }
.search-light { width: var(--size); height: var(--size); border-radius: 50%; background: #d9fffa; opacity: var(--glow) !important; box-shadow: 0 0 14px 4px #35f0d8; pointer-events: none; }
.cursor-dot { width: 14px; height: 14px; border-radius: 50%; background: #fff; box-shadow: 0 0 12px #fff; }
</style>
