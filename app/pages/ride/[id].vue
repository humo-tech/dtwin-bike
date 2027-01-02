<script setup lang="ts">
// Ride: the trainer's power moves you along the route, and the route's slope goes back to it.
// With `?replay` the id is a recorded ride's, and that is played over instead
import { buildCourse } from '~/lib/buildCourse'
import { clearView, droneAt, eyesAt, slopeAt } from '~/lib/camera'
import { Coach, type Cue } from '~/lib/coach'
import { headingAt, pointAt, tunnelAt, valueAt, type Course } from '~/lib/course'
import { encodeRide, type Sample } from '~/lib/fit'
import { HeartRateMonitor, PowerMeter, Trainer, hasWebBluetooth, type TrainerData } from '~/lib/ftms'
import { direction, distance, offset } from '~/lib/geo'
import { download } from '~/lib/gpx'
import { keepKeys, loadKeys } from '~/lib/keys'
import { findLandmarks, type Landmark } from '~/lib/landmarks'
import { isAhead } from '~/lib/placeSign'
import { blend, DAY, DUSK, lightNow, MORNING, NIGHT, OUTSIDE, setLight } from '~/lib/light'
import { nextSpeed, windGrade } from '~/lib/physics'
import { Replay } from '~/lib/replay'
import { toPlay, withTrack } from '~/lib/rideCourse'
import { leanAt, pathAt, pathHeading } from '~/lib/roadPath'
import { rides, routes, type SavedRide, type SavedRoute } from '~/lib/store'
import { buildStage, type Stage } from '~/lib/stage'
import { lightAt } from '~/lib/sun'
import { MEASURES, Trace } from '~/lib/trace'
import { Voice } from '~/lib/voice'
import { felt, FORCES, QUARTERS, windAt, type Wind } from '~/lib/wind'
import { coachLine, type Keys } from '#shared/coachLine'

const { hasServer } = useRuntimeConfig().public
const SETTINGS_KEY = 'dtwin-bike:settings'
const AUTOSAVE_MS = 15_000
const STALE_MS = 3000
const FOV = 36.87
/** Until the trainer has taken up a new slope, in seconds: it's told that much ahead */
const TRAINER_LAG = 1
/** How long each measure is drawn over the profile */
const SHOWN_MS = 20_000
/** A replay waits no longer than this for the road to be there */
const PATIENCE_MS = 10_000
const CAMERAS = {
  chase: { label: '追走', back: 15, up: 5, ahead: 11 },
  drone: { label: 'ドローン', back: 90, up: 55, ahead: 25 },
  rider: { label: '一人称', back: 0.5, up: eyesAt(0), ahead: 26 },
} as const
/** The chase camera when speed is made the most of: low, and close behind */
const CLOSE = { back: 8.5, up: 3.1, ahead: 12 }
/** Row and column of each quarter, as on a map */
const ROSE = ['1 / 2', '1 / 3', '2 / 3', '3 / 3', '3 / 2', '3 / 1', '2 / 1', '1 / 1']
type CameraName = keyof typeof CAMERAS
const SKIES = { morning: { label: '朝', light: MORNING }, day: { label: '昼', light: DAY }, dusk: { label: '夕方', light: DUSK }, night: { label: '夜', light: NIGHT }, now: { label: '現在時刻', light: undefined } }

const el = ref<HTMLDivElement>()
const route = shallowRef<Pick<SavedRoute, 'id' | 'name' | 'course'>>()
/** The ride being played over, if it's that */
const replayed = shallowRef<SavedRide>()
/** The saved routes it went along, and which of them it's on: '' for the track alone */
const plans = shallowRef<SavedRoute[]>([])
const plan = ref('')
const choosing = ref(false)
/** Metres of the plan that were never ridden */
const unridden = ref(0)
/** It was recorded without a power meter */
const powerless = ref(false)
/** Somewhere new, whose road isn't there yet */
const loading = ref(false)
const missing = ref(false)
const running = ref(false)
const done = shallowRef<SavedRide>()
const error = ref('')
const bluetooth = ref(false)
const trainerName = ref('')
const controllable = ref(false)
const hrName = ref('')
const meterName = ref('')
/** Counts the times out of a tunnel into the light */
const flash = ref(0)
/** Both keys are on the server */
const serverSpeaks = ref(false)
/** The rider's own, where there is no server */
const keys = shallowRef<Keys>()
const keyForm = reactive({ gemini: '', tts: '', remember: false })
const canSpeak = computed(() => serverSpeaks.value || !!keys.value)
const line = ref('')
/** The place the coach speaks of */
const spot = shallowRef<Landmark>()
/** What a tunnel's end flashes with */
const outside = ref(OUTSIDE[0])
const demoPower = ref(180)
const camera = ref<CameraName>('rider')
const asked = { id: String(useRoute().params.id), replay: useRoute().query.replay !== undefined }
const settings = reactive({ rider: 70, bike: 9, difficulty: 100, thrill: 70, coach: true, sky: 'now' as keyof typeof SKIES, windFrom: 0, windForce: 0 })
/** 1 at the usual 70% */
const rush = computed(() => settings.thrill / 70)
const hud = reactive({ power: 0, cadence: undefined as number | undefined, hr: undefined as number | undefined, speed: 0, grade: 0, s: 0, odo: 0, time: 0, lap: 1, wind: 0, windTurn: 0 })

/** What's drawn over the profile: each measure there is, in turn */
const drawn = shallowRef<{ label: string; color: string; points: [number, number][]; text: string }>()
let trace: Trace | undefined
let turn = 0
function draw() {
  const there = MEASURES.flatMap((m) => {
    const line = trace?.line(m.key)
    return line ? [{ ...m, ...line }] : []
  })
  const m = there[turn % there.length]
  if (!m) return void (drawn.value = undefined)
  const [from, span] = [(m.lo + m.hi) / 2, Math.max(m.span, m.hi - m.lo)]
  drawn.value = { label: m.label, color: m.color, points: m.points.map(([x, v]) => [x, (v - from) / span + 0.5]), text: `${m.lo.toFixed(0)}〜${m.hi.toFixed(0)} ${m.unit}` }
}
const turning = setInterval(() => {
  turn++
  draw()
}, SHOWN_MS)

let stage: Stage | undefined
let trainer: Trainer | undefined
let monitor: HeartRateMonitor | undefined
let meter: PowerMeter | undefined
let pedals: { power: number; cadence?: number; at: number } | undefined
let reading: TrainerData = {}
let readingAt = -Infinity
let heart: { bpm: number; at: number } | undefined
let frame = 0
let lock: WakeLockSentinel | undefined
let record: SavedRide | undefined
let coach: Coach | undefined
let voice: Voice | undefined
let namedTo = 0
let ready = false
let replay: Replay | undefined
/** Seconds into the ride that's played over */
let played = 0
let jump: ((time: number) => void) | undefined

const course = computed<Course | undefined>(() => route.value?.course)
const isLoop = computed(() => !!course.value && distance(course.value.points[0]!, course.value.points.at(-1)!) < 60)
/** The wind as it meets the rider; `windTurn` is where it goes, 0 being straight ahead */
const windName = computed(() => (Math.abs(hud.windTurn) < 50 ? '追い風' : Math.abs(hud.windTurn) > 130 ? '向かい風' : '横風'))
const clock = computed(() => {
  const t = Math.floor(hud.time)
  return [Math.floor(t / 3600), Math.floor(t / 60) % 60, t % 60].map((v) => String(v).padStart(2, '0')).join(':')
})

type Gear = 'trainer' | 'meter' | 'heart'
/** What is being connected now, and which try it is */
const pairing = reactive({ what: undefined as Gear | undefined, attempt: 0 })
const waiting = (what: Gear) => pairing.what === what && (pairing.attempt ? `接続中…（${pairing.attempt + 1} 回目）` : '接続中…')

async function pair(what: Gear, gear: { onTry?: (attempt: number) => void }, connect: () => Promise<void>) {
  error.value = ''
  gear.onTry = (attempt) => Object.assign(pairing, { what, attempt })
  try {
    await connect()
  } catch (e) {
    // Closing the chooser isn't an error worth showing
    if ((e as Error).name !== 'NotFoundError') error.value = `接続できません: ${(e as Error).message}`
  } finally {
    pairing.what = undefined
  }
}

function toggleTrainer() {
  if (trainer) return trainer.disconnect()
  const t = new Trainer()
  void pair('trainer', t, async () => {
    t.onData = (d) => {
      reading = { ...reading, ...d }
      readingAt = performance.now()
    }
    t.onDisconnect = () => {
      if (trainer !== t) return
      trainer = undefined
      reading = {}
      trainerName.value = ''
      controllable.value = false
      running.value = false
      error.value = 'トレーナーの接続が切れたので一時停止しました'
    }
    await t.connect()
    trainer = t
    trainerName.value = t.name
    controllable.value = t.controllable
  })
}

function toggleMeter() {
  if (meter) return meter.disconnect()
  const m = new PowerMeter()
  void pair('meter', m, async () => {
    m.onData = (d) => {
      if (meter === m) pedals = { ...d, at: performance.now() }
    }
    m.onDisconnect = () => {
      if (meter !== m) return
      meter = undefined
      pedals = undefined
      meterName.value = ''
      if (trainer) return
      running.value = false
      error.value = 'パワーメーターの接続が切れたので一時停止しました'
    }
    await m.connect()
    meter = m
    meterName.value = m.name
  })
}

function toggleHeart() {
  if (monitor) return monitor.disconnect()
  const m = new HeartRateMonitor()
  void pair('heart', m, async () => {
    m.onData = (bpm) => (heart = { bpm, at: performance.now() })
    m.onDisconnect = () => {
      if (monitor !== m) return
      monitor = undefined
      heart = undefined
      hrName.value = ''
    }
    await m.connect()
    monitor = m
    hrName.value = m.name
  })
}

async function keepAwake() {
  if (document.visibilityState === 'visible') lock = await navigator.wakeLock?.request('screen').catch(() => undefined)
}

const persist = () => (record && record.samples.length > 1 ? rides.put(toRaw(record)).catch((e: Error) => void (error.value = `記録を保存できません: ${e.message}`)) : undefined)

async function finish() {
  running.value = false
  trainer?.setGrade(0)
  if (!record || record.samples.length < 2) return void navigateTo('/')
  await persist()
  done.value = record
  const watts = record.samples.reduce((sum, p) => sum + p.power, 0) / record.samples.length
  speak({ kind: 'finish', km: Math.round(hud.odo / 100) / 10, minutes: Math.round(hud.time / 60), climbM: Math.round(record.climb), averageWatts: Math.round(watts) })
  record = undefined
}

function speak(cue: Cue) {
  if (!canSpeak.value || !settings.coach) return
  voice ??= new Voice((body, signal) =>
    keys.value ? coachLine(JSON.stringify(body), keys.value, 'Laomedeia') : $fetch<{ text: string; audio: string }>('/api/voice/coach', { method: 'POST', body, signal, retry: 0 }),
  )
  voice.onLine = (text) => (line.value = text)
  voice.onError = (message) => (error.value = `声がけを作れません: ${message}`)
  voice.say(cue, {
    km: Math.round(hud.odo / 100) / 10,
    leftKm: isLoop.value ? undefined : Math.round((course.value!.length - hud.s) / 100) / 10,
    minutes: Math.round(hud.time / 60),
    speedKmh: Math.round(hud.speed),
    watts: hud.power,
    bpm: hud.hr,
    gradePercent: Math.round(hud.grade),
  })
}

/** Once a second: is there anything to say? */
function listen(c: Course, s: number) {
  if (!canSpeak.value || !settings.coach) return
  coach ??= new Coach(c, isLoop.value)
  if (s > namedTo - 1000 || s < namedTo - 4000) {
    namedTo = s + 3000
    const mine = coach
    findLandmarks(c, s, namedTo).then((l) => (mine.landmarks = l), (e) => console.warn('Could not look up places', e))
  }
  const cue = coach.tick({ time: hud.time, s, odo: hud.odo, speed: hud.speed / 3.6, power: hud.power, grade: hud.grade, hr: hud.hr })
  if (cue?.kind === 'place') spot.value = coach.spot
  if (cue) speak(cue)
  else void voice?.next()
}

function useKeys() {
  keys.value = { gemini: keyForm.gemini.trim(), tts: keyForm.tts.trim() || undefined }
  keepKeys(keys.value, keyForm.remember)
  Object.assign(keyForm, { gemini: '', tts: '' })
  error.value = ''
}

function forgetKeys() {
  keepKeys(undefined, false)
  keys.value = undefined
  voice?.close()
  voice = undefined
  line.value = ''
}

function exportFit() {
  const r = done.value!
  download(`${r.name}.fit`, encodeRide(r.samples, r.climb) as Uint8Array<ArrayBuffer>, 'application/octet-stream')
}

/** Phones may not have it at all */
const canFill = document.fullscreenEnabled
const filled = ref(!!document.fullscreenElement)
const onFill = () => (filled.value = !!document.fullscreenElement)
async function fill() {
  try {
    await (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen())
  } catch (e) {
    error.value = `全画面にできません: ${(e as Error).message}`
  }
}

const onKey = (ev: KeyboardEvent) => {
  if (ev.target instanceof HTMLInputElement) return
  if (ev.key === 'ArrowUp') demoPower.value = Math.min(1000, demoPower.value + 10)
  else if (ev.key === 'ArrowDown') demoPower.value = Math.max(0, demoPower.value - 10)
  else if (ev.key === 'f' && canFill && !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.repeat) void fill()
  else if (ev.key === 'c') {
    const names = Object.keys(CAMERAS) as CameraName[]
    camera.value = names[(names.indexOf(camera.value) + 1) % names.length]!
  } else return
  ev.preventDefault()
}

const unit = ([e, n]: [number, number], or: [number, number]): [number, number] => {
  const l = Math.hypot(e, n)
  return l > 0.01 ? [e / l, n / l] : or
}
/** From the rider to what's behind them, or so many radians on round their left */
const round = ([e, n]: [number, number], turn: number): [number, number] => [-e * Math.cos(turn) - n * Math.sin(turn), -n * Math.cos(turn) + e * Math.sin(turn)]

function start(c: Course, stage: Stage, calm: boolean) {
  let s = 0
  let v = 0
  let open = 1
  const gusts = Math.random() * 1000
  let crank = 0
  let wheel = 0
  let lean = 0
  let ground: number | undefined
  let left = 0
  let bend = 1
  let cam = { ...CAMERAS[camera.value], turn: 0 } as { back: number; up: number; ahead: number; turn: number }
  // The drone: how long it has been up, which way it takes to be ahead (slower to turn than the road), and how it keeps clear of roofs
  let aloft = 0
  let steady = headingAt(c, 0)
  let clear = { near: 1, high: 1 }
  let wanted = clear
  let clearedAt = -Infinity
  let heading = headingAt(c, 0)
  let last = performance.now()
  let hudAt = 0
  let sampleAt = 0
  let savedAt = 0
  let gradeAt = 0
  let wasInside = false
  let fov = FOV
  let builtAt = -Infinity
  let builtS = -Infinity
  let soughtAt = last
  /** To another place at once: nothing glides there from where it was */
  jump = (time) => {
    played = time
    s = replay!.at(time).s
    soughtAt = performance.now()
    ground = undefined
    lean = left = 0
    steady = heading = pathHeading(c, s)
    builtAt = builtS = -Infinity
  }

  const terrainAt = (p: [number, number]) => stage.ground.heightAt(p)

  const step = (now: number) => {
    frame = requestAnimationFrame(step)
    const real = (now - last) / 1000
    last = now
    // A hidden tab stops drawing: ride through short gaps in small steps, drop long ones
    let due = Math.min(real, 5)
    const grade = valueAt(c, c.grade, s)
    // None of it gets into a tunnel
    open += ((tunnelAt(c, s) ? 0 : 1) - open) * (1 - Math.exp(-real))
    const then = replay?.at(played)
    // What blew then isn't in the record
    const blowing = then ? [0, 0] as const : windAt(settings.windFrom, settings.windForce, gusts + now / 1000)
    const wind: Wind = [blowing[0] * open, blowing[1] * open]
    const road = pathHeading(c, s)
    const air = felt(wind, road)
    const rider = { mass: settings.rider + settings.bike, crr: 0.004, cda: 0.32 }
    const live = !!trainer && now - readingAt < STALE_MS
    // What the pedals say comes before what the trainer works out
    const pedalling = pedals && now - pedals.at < STALE_MS ? pedals : undefined
    const measured = !!trainer || !!meter
    const power = then ? then.power : measured ? Math.max(0, pedalling?.power ?? (live ? (reading.power ?? 0) : 0)) : demoPower.value
    const cadence = then ? then.cadence : measured ? (pedalling?.cadence ?? (live ? reading.cadence : undefined)) : demoPower.value > 0 ? 85 : 0

    if (then) {
      const there = stage.road.heightAt(s) !== undefined || now - soughtAt > PATIENCE_MS
      loading.value = running.value && !there
      if (running.value && there) {
        played = Math.min(replay!.duration, played + due)
        if (played >= replay!.duration) running.value = false
        crank += ((then.cadence ?? (then.speed > 1 ? 80 : 0)) / 60) * Math.PI * 2 * real
        wheel += (then.speed / 0.33) * real
      }
      const at = replay!.at(played)
      s = at.s
      v = running.value && there ? at.speed : 0
      Object.assign(hud, { odo: at.odo, time: played, lap: at.lap })
    } else if (running.value) {
      hud.time += due
      while (due > 0) {
        const dt = Math.min(due, 0.05)
        due -= dt
        if (trainer && !meter && reading.power === undefined && reading.speed !== undefined) v += ((live ? reading.speed / 3.6 : 0) - v) * Math.min(1, dt * 2)
        else v = nextSpeed(v, power, valueAt(c, c.grade, s), dt, rider, air)
        s += v * dt
        hud.odo += v * dt
        record!.climb += Math.max(0, valueAt(c, c.grade, s) / 100) * v * dt
        if (s >= c.length) {
          if (isLoop.value) {
            s -= c.length
            hud.lap++
            trace?.clear()
          } else {
            s = c.length
            v = 0
            void finish()
            break
          }
        }
      }
      if (record && now - sampleAt >= 1000) {
        sampleAt = now
        const [lng, lat] = pointAt(c, s)
        const sample: Sample = { t: Date.now(), lng, lat, ele: valueAt(c, c.ele, s), dist: hud.odo, speed: v, power }
        if (cadence !== undefined) sample.cadence = cadence
        if (heart && now - heart.at < 5000) sample.hr = heart.bpm
        record.samples.push(sample)
        trace!.add(s, { power, speed: v * 3.6, hr: sample.hr })
        draw()
        listen(c, s)
      }
      if (now - savedAt > AUTOSAVE_MS) {
        savedAt = now
        void persist()
      }
      if (now - gradeAt > 500) {
        gradeAt = now
        trainer?.setGrade(((valueAt(c, c.grade, s + v * TRAINER_LAG) + windGrade(v, air, rider)) * settings.difficulty) / 100)
      }
      crank += ((cadence ?? 0) / 60) * Math.PI * 2 * real
      wheel += (v / 0.33) * real
    } else v = 0

    const soft = (k: number) => 1 - Math.exp(-k * Math.min(real, 0.5))
    // Everything on screen follows the drawn road, which isn't quite the smoothed course
    stage.road.update(s)
    stage.milestones.update(hud.odo, s, stage.road, now / 1000)
    stage.signs.update(s, stage.road, stage.city)
    stage.place.update(spot.value && isAhead(spot.value, s) ? spot.value : undefined, stage.road)
    left += (stage.road.keepLeft(s) - left) * soft(1.5)
    const onRoad = (d: number) => {
      const [e, n] = pathHeading(c, d)
      return offset(pathAt(c, d), -n * left, e * left)
    }
    const at = onRoad(s)
    const surface = stage.road.heightAt(s)
    const here = surface ?? terrainAt(at) ?? ground ?? valueAt(c, c.ele, s)
    ground = ground === undefined || Math.abs(here - ground) > 30 ? here : surface ?? ground + (here - ground) * soft(8)
    if (Math.abs(s - builtS) > 60 || now - builtAt > 3000) {
      builtS = s
      builtAt = now
      stage.scenery.rebuild(stage.ground, c, s, (p) => stage.road.covers(p))
      stage.city.update(pointAt(c, s))
      stage.water.update(pointAt(c, s))
      stage.labels.update(pointAt(c, s), stage.ground)
    }
    const to = pathHeading(c, s)
    // Eyes on the road ahead, not straight on
    const gaze = s + 15 < c.length ? direction(at, onRoad(s + 25)) : to
    const h: [number, number] = [heading[0] + (gaze[0] - heading[0]) * soft(4), heading[1] + (gaze[1] - heading[1]) * soft(4)]
    const l = Math.hypot(...h)
    heading = l > 0.01 ? [h[0] / l, h[1] / l] : to
    lean += (leanAt(c, s + v * 0.25, v) - lean) * soft(4)

    // No room for a drone in a tunnel: it comes down behind the rider on the way in
    const bore = c.tunnels?.find(([a, b]) => s > a - Math.max(50, v * 5) && s < b + 12)
    const view = bore && camera.value === 'drone' ? 'chase' : camera.value
    const much = rush.value
    const want: { back: number; up: number; ahead: number } = { ...CAMERAS[view] }
    if (view === 'rider') want.up = eyesAt(v)
    steady = unit([steady[0] + (to[0] - steady[0]) * soft(0.6), steady[1] + (to[1] - steady[1]) * soft(0.6)], to)
    let facing = 0
    if (view === 'drone') {
      const shot = droneAt(calm ? 0 : aloft)
      aloft += Math.min(real, 0.5)
      facing = shot.turn
      if (now - clearedAt > 400) {
        clearedAt = now
        const out = round(steady, shot.turn)
        wanted = clearView(shot, (m) => stage.city.roofAt(offset(at, out[0] * m, out[1] * m)) - ground!)
      }
      const k = soft(0.8)
      clear = { near: clear.near + (wanted.near - clear.near) * k, high: clear.high + (wanted.high - clear.high) * k }
      Object.assign(want, { back: shot.back * clear.near, up: shot.up * clear.high, ahead: shot.ahead })
    } else aloft = 0
    if (view === 'chase') for (const k of ['back', 'up', 'ahead'] as const) want[k] = Math.max(k === 'back' ? 6.5 : k === 'up' ? 2.6 : 0, want[k] + (CLOSE[k] - want[k]) * much)
    if (bore && view === 'chase') Object.assign(want, { back: Math.min(9, want.back), up: 2.7 })
    const k = soft(2.5)
    // Round by the shorter way
    const veer = Math.atan2(Math.sin(facing - cam.turn), Math.cos(facing - cam.turn))
    cam = { back: cam.back + (want.back - cam.back) * k, up: cam.up + (want.up - cam.up) * k, ahead: cam.ahead + (want.ahead - cam.ahead) * k, turn: cam.turn + veer * k }
    // In a bend it closes up, before the corner comes between
    const before = pathHeading(c, Math.max(0, s - cam.back))
    bend += (0.5 + 0.5 * Math.max(0, before[0] * to[0] + before[1] * to[1]) - bend) * soft(4)
    // Close behind, the camera keeps to the road already ridden, clear of the corner buildings
    const behind = round(view === 'drone' ? steady : heading, cam.turn)
    const straight = offset(at, behind[0] * cam.back, behind[1] * cam.back)
    const trail = s - cam.back * bend
    const from = (view === 'chase' || bore) && trail > 0 ? onRoad(trail) : straight
    const inside = !!bore && trail > 0 && !!tunnelAt(c, trail) && stage.road.heightAt(trail) !== undefined
    if (wasInside && !inside) flash.value++
    wasInside = inside
    // The chase camera looks past the rider, so they stay in the middle
    const past = direction(from, at)
    const aim = view === 'chase' ? [past[0] * 0.8 + heading[0] * 0.2, past[1] * 0.8 + heading[1] * 0.2] : view === 'drone' ? steady : heading
    const target = offset(at, aim[0]! * cam.ahead, aim[1]! * cam.ahead)
    // Never under a hillside
    const deck = stage.road.heightAt(Math.max(0, trail)) ?? ground
    const eye = bore ? deck + Math.min(cam.up, 3.2) : Math.max(ground + cam.up, (terrainAt(from) ?? ground) + Math.min(cam.up, view === 'drone' ? 12 : 3))
    const slope = slopeAt(stage.road.heightAt, s, c.length) ?? grade / 100
    const sight = ground + Math.min(slope * cam.ahead * 0.6, eye - ground + (view === 'rider' ? 1 : -0.5))
    const near = (p: [number, number], y: number): [number, number, number] => [(p[0] - at[0]) * 111_195 * Math.cos((at[1] * Math.PI) / 180), y - ground!, -(p[1] - at[1]) * 111_195]
    // The faster, the wider: what's beside the road goes by quicker
    const pace = Math.min(1, v / 15)
    const still = calm || view === 'drone' ? 0 : much
    fov += (FOV + 20 * still * pace - fov) * soft(1.5)
    const roll = -lean * 0.3 * still
    if (!calm) stage.streaks.update(Math.min(real, 0.1), wind, [heading[0] * v * Math.min(real, 0.1), heading[1] * v * Math.min(real, 0.1)], near(from, eye))
    stage.render({ visible: camera.value !== 'rider', at, altitude: ground, heading: to, grade: (slopeAt(stage.road.heightAt, s, c.length, 4) ?? grade / 100) * 100, camera: near(from, eye), target: near(target, sight), inside, lean, fov, roll, crank, wheel, effort: hud.power / 320, sway: hud.speed / 45 })

    if (now - hudAt > 200) {
      // On the small map it stays a little longer, and while it's being spoken of
      if (spot.value && !isAhead(spot.value, s - 60) && (!line.value || Math.abs(s - spot.value.s) > 400)) spot.value = undefined
      hudAt = now
      Object.assign(hud, { power: Math.round(power), cadence: cadence === undefined ? undefined : Math.round(cadence), hr: then ? then.hr : heart && now - heart.at < 5000 ? heart.bpm : undefined, speed: v * 3.6, grade, s, wind: Math.hypot(...wind), windTurn: (Math.atan2(air.cross, -air.head) * 180) / Math.PI })
    }
  }
  frame = requestAnimationFrame(step)
}

/** On another course: everything is built for the one there is, so the page starts anew */
async function choose(id: string) {
  const ride = replayed.value!
  running.value = false
  choosing.value = true
  error.value = ''
  try {
    await rides.put(id ? { ...ride, routeId: id, planned: true } : { ...(await withTrack(ride, true)), planned: false })
    location.reload()
  } catch (e) {
    choosing.value = false
    error.value = `コースを変えられません: ${(e as Error).message}`
  }
}

/** Plays on from a place on the profile */
function seek(s: number) {
  if (!replay || !jump) return
  // At the very end there would be nothing left to see
  jump(Math.min(replay.timeAt(s, played), Math.max(0, replay.duration - 3)))
  running.value = true
  void keepAwake()
}

function toggle() {
  error.value = ''
  if (replay) {
    if (!running.value && played >= replay.duration) jump?.(0)
    running.value = !running.value
    if (running.value) void keepAwake()
    return
  }
  record ??= { id: crypto.randomUUID(), routeId: route.value!.id, name: route.value!.name, startedAt: Date.now(), climb: 0, samples: [] }
  running.value = !running.value
  if (running.value) void keepAwake()
  else {
    trainer?.setGrade(0)
    void persist()
  }
}

watch(settings, (v) => localStorage.setItem(SETTINGS_KEY, JSON.stringify(v)))
/** Light, haze and sky, as the settings have them */
function air() {
  if (!ready) return
  const sky = SKIES[settings.sky] ?? SKIES.now
  setLight(sky.light ?? lightAt(new Date(), course.value!.points[0]!), rush.value)
  outside.value = blend(lightNow(), OUTSIDE)
}
watch([rush, () => settings.sky], air)
const minute = setInterval(() => settings.sky === 'now' && air(), 60_000)

onMounted(async () => {
  if (!hasServer) keys.value = loadKeys()?.keys
  bluetooth.value = hasWebBluetooth()
  try {
    Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}'))
  } catch {
    // Defaults will do
  }
  const over = asked.replay ? await toPlay(asked.id) : undefined
  const ridden = over?.ride
  const saved = asked.replay ? over?.plan : await routes.get(asked.id)
  const found = saved ?? (over && { id: over.ride.id, name: over.ride.name, course: over.course })
  if (!found) return void (missing.value = true)
  if (saved && !saved.course.tunnels) {
    // Saved before tunnels and bridges were looked up: its slopes go over the hills
    try {
      saved.course = await buildCourse(saved.course.points)
      await routes.put(saved)
    } catch (e) {
      console.warn('Could not look up tunnels', e)
    }
  }
  const c = found.course
  trace = new Trace(c.length)
  if (ridden) {
    replay = new Replay(c, ridden.samples, !over!.plan)
    plans.value = over!.plans
    plan.value = over!.plan?.id ?? ''
    unridden.value = replay.left
    replayed.value = ridden
    powerless.value = !replay.hasPower
    hud.s = replay.at(0).s
    for (const [s, sample] of replay.places()) trace.add(s, { speed: sample.speed * 3.6, hr: sample.hr, power: replay.hasPower ? sample.power : undefined })
    draw()
  }
  route.value = found
  ready = true
  air()
  const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
  const mine = (stage = buildStage(el.value!, c, isLoop.value, calm))
  const wait = () => {
    mine.ground.follow(c.points[0]!, c.ele[0]!)
    frame = requestAnimationFrame(wait)
  }
  wait()
  void mine.ground.ready.then(() => {
    if (stage !== mine) return // gone meanwhile
    cancelAnimationFrame(frame)
    start(c, mine, calm)
  })
  if (hasServer && !ridden) serverSpeaks.value = await $fetch('/api/voice/status').then((r) => r.configured, () => false)
  window.addEventListener('keydown', onKey)
  document.addEventListener('visibilitychange', onVisible)
  document.addEventListener('fullscreenchange', onFill)
})
const onVisible = () => {
  if (running.value) void keepAwake()
}

onBeforeUnmount(() => {
  cancelAnimationFrame(frame)
  clearInterval(minute)
  clearInterval(turning)
  voice?.close()
  window.removeEventListener('keydown', onKey)
  document.removeEventListener('visibilitychange', onVisible)
  document.removeEventListener('fullscreenchange', onFill)
  void persist()
  trainer?.setGrade(0)
  const t = trainer
  trainer = undefined
  // Give the last write a moment, so the trainer isn't left on a climb
  if (t) setTimeout(() => t.disconnect(), 500)
  monitor?.disconnect()
  const m = meter
  meter = undefined
  m?.disconnect()
  void lock?.release()
  stage?.dispose()
  stage = undefined
})
</script>

<template>
  <main class="fill">
    <div ref="el" class="fill" />
    <p class="credits">
      © <a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a>
      © <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a>
      © <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>
      © <a href="https://mapterhorn.com/attribution" target="_blank" rel="noopener">Mapterhorn</a>
      標高: 国土地理院（測量法に基づく国土地理院長承認（使用）R 8JHs 131）
    </p>
    <div v-if="flash" :key="flash" class="fill flash" :style="{ background: outside }" />

    <p v-if="missing" class="panel center">{{ asked.replay ? 'この走行記録か、走ったルートが' : 'このルートは' }}見つかりません。<NuxtLink to="/">戻る</NuxtLink></p>

    <template v-if="course">
      <div class="panel stats">
        <div class="hero"><b>{{ powerless ? '–' : hud.power }}</b><small>W</small></div>
        <div><b>{{ hud.speed.toFixed(1) }}</b><small>km/h</small></div>
        <div><b>{{ hud.cadence ?? '–' }}</b><small>rpm</small></div>
        <div><b>{{ hud.hr ?? '–' }}</b><small>bpm</small></div>
        <div><b>{{ hud.grade.toFixed(1) }}</b><small>% 勾配</small></div>
        <div v-if="settings.windForce && !replayed" class="wind"><b><i :style="{ rotate: `${hud.windTurn}deg` }" aria-hidden="true">↑</i>{{ hud.wind.toFixed(0) }}</b><small>m/s {{ windName }}</small></div>
        <div><b>{{ (hud.odo / 1000).toFixed(2) }}</b><small>km</small></div>
        <div><b>{{ clock }}</b><small>{{ isLoop ? `${hud.lap} 周目` : `残り ${((course.length - hud.s) / 1000).toFixed(1)} km` }}</small></div>
      </div>

      <button v-if="canFill" class="panel fill-screen" :aria-pressed="filled" :aria-label="filled ? '全画面をやめる' : '全画面で表示'" :title="`${filled ? '全画面をやめる' : '全画面で表示'}（f）`" @click="fill">
        <svg viewBox="0 0 16 16" aria-hidden="true"><path :d="filled ? 'M6 2v4H2M10 2v4h4M6 14v-4H2M10 14v-4h4' : 'M2 6V2h4M14 6V2h-4M2 10v4h4M14 10v4h-4'" /></svg>
      </button>

      <div class="controls">
        <div class="panel">
          <div class="row">
            <NuxtLink class="button" to="/">← ルート</NuxtLink>
            <button class="primary" @click="toggle">{{ running ? '一時停止' : replayed ? '再生' : hud.odo ? '再開' : 'スタート' }}</button>
            <button v-if="hud.odo && !replayed" @click="finish">終了</button>
          </div>
          <p v-if="replayed" class="muted">{{ loading ? '景色を準備しています…' : `走行記録の再現: ${replayed.name}（${new Date(replayed.startedAt).toLocaleString('ja-JP', { dateStyle: 'short', timeStyle: 'short' })}）` }}</p>
          <template v-if="replayed">
            <label v-if="plans.length" class="plan">コース <select :value="plan" :disabled="choosing" @change="choose(($event.target as HTMLSelectElement).value)">
              <option v-for="p in plans" :key="p.id" :value="p.id">予定: {{ p.name }}（{{ (p.course.length / 1000).toFixed(1) }} km）</option>
              <option value="">走った分だけ</option>
            </select></label>
            <p v-else class="muted">予定していたコースをルートに保存すると、ここで選べます</p>
            <p v-if="choosing" class="muted" role="status">コースを準備しています…</p>
            <p v-else-if="plan && unridden > 100" class="muted">予定の {{ (course.length / 1000).toFixed(1) }} km のうち、残り {{ (unridden / 1000).toFixed(1) }} km で終了</p>
          </template>
          <p v-else-if="!trainerName && meterName" class="muted">パワーメーターで走行（負荷は変わりません）</p>
          <p v-else-if="!trainerName" class="muted">デモ走行 {{ demoPower }} W（↑ / ↓ で変更）</p>
          <p v-else-if="!controllable" class="muted">パワーの読み取りのみ（負荷は変えられません）</p>
          <p v-if="error" class="error" role="alert">{{ error }}</p>
        </div>

        <!-- Back on a pause, which is also what a lost trainer brings about -->
        <section v-if="!running && !replayed" class="panel" aria-labelledby="before">
          <h2 id="before">走る前の準備</h2>
          <button :disabled="!bluetooth || !!pairing.what" @click="toggleTrainer">{{ waiting('trainer') || (trainerName ? `✓ ${trainerName}` : 'トレーナー接続') }}</button>
          <button :disabled="!bluetooth || !!pairing.what" @click="toggleMeter">{{ waiting('meter') || (meterName ? `✓ ${meterName}` : 'パワーメーター接続') }}</button>
          <button :disabled="!bluetooth || !!pairing.what" @click="toggleHeart">{{ waiting('heart') || (hrName ? `✓ ${hrName}` : '心拍計接続') }}</button>
          <p v-if="!bluetooth" class="muted">Bluetooth 接続には Chrome / Edge が必要です</p>
          <div class="row">
            <label>体重 <input v-model.number="settings.rider" type="number" min="30" max="200" /> kg</label>
            <label>バイク <input v-model.number="settings.bike" type="number" min="4" max="40" /> kg</label>
          </div>
          <details v-if="!hasServer">
            <summary>AI コーチの声がけ{{ keys ? '（使えます）' : '' }}</summary>
            <template v-if="keys">
              <p class="muted">API キーはこのブラウザの中だけにあります。</p>
              <button @click="forgetKeys">キーを消す</button>
            </template>
            <form v-else @submit.prevent="useKeys">
              <p class="muted">自分の API キーを入れると、コーチが話します。キーはこのブラウザから Google にだけ送られます。料金はキーの持ち主にかかります。</p>
              <label>Gemini のキー <input v-model="keyForm.gemini" type="password" required autocomplete="off" spellcheck="false" /></label>
              <p class="muted"><a href="https://aistudio.google.com/api-keys" target="_blank" rel="noopener">Google AI Studio で作る</a></p>
              <label>Text-to-Speech のキー（任意） <input v-model="keyForm.tts" type="password" autocomplete="off" spellcheck="false" /></label>
              <p class="muted">Gemini が混雑や上限で話せないときの予備</p>
              <label><input v-model="keyForm.remember" type="checkbox" /> このブラウザに覚えておく</label>
              <p class="muted">{{ keyForm.remember ? '共用の端末では使わないでください。' : 'タブを閉じると消えます。' }}</p>
              <button>使う</button>
            </form>
          </details>
        </section>

        <section class="panel" aria-labelledby="view">
          <h2 id="view">表示と設定</h2>
          <div class="group" role="group" aria-labelledby="g-camera">
            <h3 id="g-camera">カメラ</h3>
            <div class="row">
              <button v-for="(c, k) in CAMERAS" :key="k" :aria-pressed="camera === k" @click="camera = k">{{ c.label }}</button>
            </div>
            <label class="slide">疾走感 {{ settings.thrill }}%<input v-model.number="settings.thrill" type="range" min="0" max="100" step="10" /></label>
          </div>
          <div class="group" role="group" aria-labelledby="g-sky">
            <h3 id="g-sky">{{ replayed ? '時間帯' : '時間帯と風' }}</h3>
            <div class="row times">
              <button v-for="(k, name) in SKIES" :key="name" :aria-pressed="settings.sky === name" @click="settings.sky = name">{{ k.label }}</button>
            </div>
            <details v-if="!replayed">
              <summary>風: {{ settings.windForce ? `${QUARTERS[settings.windFrom]}から ${FORCES[settings.windForce]!.label}` : 'なし' }}</summary>
              <div class="breeze">
                <div class="rose" role="group" aria-label="風の吹いてくる方角">
                  <button v-for="(q, i) in QUARTERS" :key="q" :style="{ gridArea: ROSE[i] }" :aria-pressed="settings.windFrom === i" @click="settings.windFrom = i">{{ q }}</button>
                </div>
                <p class="muted">この方角から吹く</p>
              </div>
              <label>強さ {{ settings.windForce }}（{{ FORCES[settings.windForce]!.label }}<template v-if="settings.windForce">、平均 {{ FORCES[settings.windForce]!.speed }} m/s</template>）<input v-model.number="settings.windForce" type="range" min="0" :max="FORCES.length - 1" step="1" /></label>
            </details>
          </div>
          <div v-if="!replayed" class="group" role="group" aria-labelledby="g-ride">
            <h3 id="g-ride">{{ canSpeak ? '負荷とコーチ' : '負荷' }}</h3>
            <label class="slide">勾配の再現度 {{ settings.difficulty }}%<input v-model.number="settings.difficulty" type="range" min="0" max="100" step="10" /></label>
            <label v-if="canSpeak"><input v-model="settings.coach" type="checkbox" /> AI コーチの声がけ</label>
          </div>
        </section>
      </div>

      <MiniMap class="corner" :course="course" :at="hud.s" :place="spot" />

      <p v-if="line" class="panel line" aria-live="polite">{{ line }}</p>

      <div class="panel bottom"><ElevationProfile :course="course" :at="hud.s" :trace="drawn" :action="replayed && 'クリックでここから再生'" @pick="seek" /></div>

      <div v-if="done" class="panel center">
        <h2>おつかれさまでした</h2>
        <p>{{ ((done.samples.at(-1)?.dist ?? 0) / 1000).toFixed(2) }} km ・ {{ clock }} ・ ↑{{ done.climb.toFixed(0) }} m</p>
        <div class="row">
          <button class="primary" @click="exportFit">FIT をダウンロード</button>
          <a class="button" href="https://connect.garmin.com/modern/import-data" target="_blank" rel="noopener">Garmin Connect に取り込む</a>
          <NuxtLink class="button" to="/">ルートへ戻る</NuxtLink>
        </div>
      </div>
    </template>
  </main>
</template>

<style scoped>
.flash { opacity: 0; pointer-events: none; animation: flash 0.9s ease-out; }
@keyframes flash { from { opacity: 0.85; } }
@media (prefers-reduced-motion: reduce) { .flash { display: none; } }
p { margin: 0; }
.credits { position: absolute; right: 0; bottom: 0; padding: 1px 6px; font-size: 10px; color: var(--ink-2); background: rgb(14 17 38 / 55%); }
.credits a { color: inherit; }
.stats { position: absolute; top: 14px; left: 50%; transform: translateX(-50%); width: max-content; display: flex; gap: 22px; padding: 8px 22px; align-items: end; white-space: nowrap; }
.stats div { display: grid; justify-items: center; line-height: 1.1; }
.stats b { font-size: 26px; font-variant-numeric: tabular-nums; min-width: 2.2ch; text-align: center; }
.stats .hero b { font-size: 44px; color: var(--accent); min-width: 3ch; }
.stats small { color: var(--ink-2); font-size: 11px; }
.controls { position: absolute; top: 14px; left: 14px; width: 270px; max-height: calc(100% - 160px); overflow-y: auto; display: grid; gap: 8px; }
.controls > .panel { padding: 12px; display: grid; gap: 8px; }
.controls h2 { margin: 0; font-size: 12px; font-weight: 600; color: var(--ink-2); }
.controls, .controls > .panel, .group { grid-template-columns: minmax(0, 1fr); }
.group { display: grid; gap: 6px; padding-top: 7px; border-top: 1px solid var(--line); }
.group h3 { margin: 0; font-size: 13px; font-weight: 600; }
.group label { font-size: 13px; }
.group .slide { display: flex; gap: 8px; align-items: center; white-space: nowrap; }
.group .slide input { flex: 1; min-width: 0; }
/* All five in a row */
.group .times { flex-wrap: nowrap; gap: 4px; }
.times button { padding: 6px 7px; font-size: 12px; white-space: nowrap; }
.controls input[type='number'] { width: 58px; }
.controls [aria-pressed='true'] { border-color: var(--accent); }
/* Two figures wide at most, or the whole row would shift with every gust */
.stats .wind { min-width: 84px; }
.wind i { display: inline-block; font-style: normal; color: var(--accent); margin-right: 4px; transition: rotate 0.3s; }
.rose { display: grid; grid-template: repeat(3, auto) / repeat(3, 1fr); gap: 4px; }
.fill-screen { position: absolute; top: 14px; right: 14px; padding: 10px; }
.fill-screen:hover:not(:disabled) { background: #2a3060; }
.fill-screen svg { display: block; width: 18px; height: 18px; fill: none; stroke: currentColor; stroke-width: 1.8; }
.plan { display: flex; gap: 8px; align-items: center; white-space: nowrap; font-size: 13px; }
.plan select { flex: 1; min-width: 0; padding: 4px 6px; border: 1px solid var(--line); border-radius: 8px; background: #171b36; }
.controls .rose button { margin: 0; padding: 4px 0; font-size: 12px; }
.breeze { margin-top: 8px; }
details label { display: block; margin-top: 8px; }
details input[type='password'] { width: 100%; }
details p { margin-top: 4px; }
details button { margin-top: 8px; }
details input[type='range'] { width: 100%; }
/* Just above the profile: both say where you are */
.corner { position: absolute; right: 14px; bottom: 138px; }
.bottom { position: absolute; left: 14px; right: 14px; bottom: 34px; padding: 8px; --profile-h: 76px; }
/* What the coach is saying, for when it can't be heard */
.line { position: absolute; bottom: 146px; left: 50%; transform: translateX(-50%); max-width: min(620px, 100vw - 456px); padding: 8px 18px; font-size: 17px; }
.center { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); padding: 22px 28px; display: grid; gap: 14px; }
.center h2 { margin: 0; }
/* Under the figures, where there's no room beside them */
@media (max-width: 1330px) {
  .controls { top: 100px; max-height: calc(100% - 246px); }
}
@media (max-width: 900px) {
  .stats { gap: 12px; padding: 8px 12px; }
  .stats b { font-size: 18px; }
  .stats .hero b { font-size: 28px; }
}
</style>
