// The ride, in Three.js: the land, all that stands on it, and the cyclist, who is always in the middle
import { ACESFilmicToneMapping, Color, DirectionalLight, HemisphereLight, Mesh, PCFShadowMap, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import type { Course } from './course'
import type { LngLat } from './geo'
import { between, blend, onLight, setAir } from './light'
import { City } from './city'
import { buildCyclist } from './cyclist'
import { CornerSigns } from './cornerSigns'
import { Foliage } from './foliage'
import { clearAir, fog } from './haze'
import { Ground } from './ground'
import { Labels } from './labels'
import { Milestones } from './milestones'
import { PlaceSign } from './placeSign'
import { Post } from './post'
import { regionAt } from './region'
import { Road } from './road'
import { Shadows } from './shadows'
import { Scenery } from './scenery'
import { Sky } from './sky'
import { Water } from './water'
import { WindStreaks } from './windStreaks'

export interface RiderState {
  /** False in first person */
  visible: boolean
  at: LngLat
  /** Metres above sea level */
  altitude: number
  /** East/north unit vector */
  heading: [number, number]
  grade: number
  /** From the rider, in metres: east, up, south */
  camera: [number, number, number]
  /** Where the camera looks, likewise */
  target: [number, number, number]
  /** The camera is in a tunnel, where nothing outside is seen */
  inside: boolean
  lean: number
  /** Degrees, from top to bottom */
  fov: number
  /** Radians the view tips, clockwise */
  roll: number
  /** Radians */
  crank: number
  wheel: number
  /** How hard the rider works, 0 to 1 */
  effort: number
  /** How much the body moves along, 0 to 1 */
  sway: number
}

/** The sun's light early in the morning */
const GOLDEN = new Color('#ffcf8e')
/** What's seen where the land and the sky aren't */
const DARK = new Color('#3a1a0a')
/** The curve darkens what's in the middle */
const EXPOSURE = 1.1
/** Sharper than this costs more than it shows */
const SHARPEST = 2

export type Stage = ReturnType<typeof buildStage>

export function buildStage(container: HTMLElement, course: Course, loop: boolean, calm: boolean) {
  const renderer = new WebGLRenderer({ antialias: false, depth: false, powerPreference: 'high-performance' })
  renderer.setClearColor(DARK)
  // The soft one: in this version of Three.js PCFSoftShadowMap is only another name for it, with a warning
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = PCFShadowMap
  // Applied at the very end (`post.ts`), to our shaders and Three.js's materials alike
  renderer.toneMapping = ACESFilmicToneMapping
  renderer.toneMappingExposure = EXPOSURE
  container.append(renderer.domElement)
  const post = new Post()
  const ground = new Ground(course)
  const background = new Sky()
  const labels = new Labels()
  const foliage = new Foliage()
  const region = regionAt(course.points[0]!)
  const road = new Road(course, loop, foliage, region)
  const city = new City()
  let gone = false
  void region.then((r) => {
    if (gone) return
    city.dress(r)
    setAir(r.air)
  })
  const scenery = new Scenery(foliage)
  const milestones = new Milestones(course, loop, calm)
  const signs = new CornerSigns(course, loop, region)
  const place = new PlaceSign(course, calm)
  const water = new Water()
  const streaks = new WindStreaks()
  const scene = new Scene()
  scene.fog = fog
  const camera = new PerspectiveCamera(37, 1, 0.3, 60_000)
  const cyclist = buildCyclist()
  cyclist.root.rotation.order = 'YXZ'
  cyclist.root.scale.setScalar(1.35) // a little larger than life, to read from the chase camera
  const sun = new DirectionalLight('#ffd0b0', 2.4)
  const sky = new HemisphereLight('#b9b4ff', '#3a2a55', 2)
  const toSun = new Vector3()
  const shadows = new Shadows(sun, course.points[0]!)
  cyclist.root.traverse((o) => (o.castShadow = o.receiveShadow = true))
  const unlight = onLight((l) => {
    sun.color.set(blend(l, ['#ffd0b0', '#fff4e0', '#a9b8ff']))
    const dawn = (l.dawn ?? 0) * l.day
    sun.color.lerp(GOLDEN, dawn)
    sun.intensity = between(l, [2.4, 4.3, 0.9])
    // From behind the camera's side at dusk, or everything would be a silhouette
    toSun.set(-0.6, 0.8, 0.2).lerp(new Vector3(...l.sun).normalize(), l.day)
    sky.color.set(blend(l, ['#b9b4ff', '#dcecff', '#7f8ccc']))
    sky.groundColor.set(blend(l, ['#3a2a55', '#8c9a70', '#1c1a38']))
    // The rest of the sky's light comes from the environment
    sky.intensity = between(l, [1.2, 0.9, 0.8])
    scene.environmentIntensity = between(l, [0.9, 0.55, 1])
  })
  scene.add(ground.group, background.mesh, labels.group, cyclist.root, scenery.group, city.group, road.group, milestones.group, signs.group, place.group, water.group, streaks.group, sun, sun.target, sky)

  const fit = () => {
    const { clientWidth: w, clientHeight: h } = container
    if (!w || !h) return
    renderer.setPixelRatio(Math.min(SHARPEST, devicePixelRatio))
    renderer.setSize(w, h)
    camera.aspect = w / h
  }
  const resized = new ResizeObserver(fit)
  resized.observe(container)
  fit()

  return {
    ground,
    labels,
    scenery,
    city,
    road,
    milestones,
    signs,
    place,
    water,
    streaks,
    render(s: RiderState) {
      const now = performance.now() / 1000
      cyclist.root.visible = s.visible
      for (const o of [ground, scenery, city, milestones, signs, water, labels]) o.group.visible = !s.inside
      background.mesh.visible = !s.inside
      // A tunnel's air is clear
      clearAir(s.inside)
      ground.follow(s.at, s.altitude)
      labels.follow(s.at, s.altitude)
      scenery.follow(s.at, s.altitude)
      road.follow(s.at, s.altitude, s.camera, s.inside)
      milestones.follow(s.at, s.altitude)
      signs.follow(s.at, s.altitude)
      place.follow(s.at, s.altitude, s.camera, now)
      if (s.inside) place.group.visible = false
      city.follow(s.at, s.altitude, s.camera, now)
      water.follow(s.at, s.altitude, s.camera, now)
      // These live round the rider, and hide themselves when it's calm
      if (s.inside) streaks.group.visible = false
      if (s.visible) cyclist.pose(s.crank, s.wheel, s.effort, s.sway)
      // Yaw from -z (north) to the heading; the nose up on a climb; into the bend
      cyclist.root.rotation.set(Math.atan(s.grade / 100), Math.atan2(-s.heading[0], s.heading[1]), s.lean)
      shadows.aim(s.at, s.altitude, s.heading, toSun, s.inside)
      camera.fov = s.fov
      camera.position.set(...s.camera)
      camera.lookAt(...s.target)
      camera.rotateZ(-s.roll)
      camera.updateProjectionMatrix()
      scene.environment = background.environment(renderer)
      post.render(renderer, scene, camera)
    },
    dispose() {
      gone = true
      resized.disconnect()
      post.dispose()
      ground.dispose()
      background.dispose()
      labels.dispose()
      city.dispose()
      road.dispose()
      foliage.dispose()
      milestones.dispose()
      signs.dispose()
      place.dispose()
      water.dispose()
      streaks.dispose()
      shadows.dispose()
      unlight()
      scene.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose()
          o.material.dispose()
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
    },
  }
}
