// A cyclist on the map, in Three.js, sharing MapLibre's WebGL context and depth buffer
import { Camera, DirectionalLight, HemisphereLight, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import type { CustomLayerInterface } from 'maplibre-gl'
import type { Course } from './course'
import type { LngLat } from './geo'
import { maplibregl } from './map'
import { between, blend, onLight } from './light'
import { City } from './city'
import { buildCyclist } from './cyclist'
import { CornerSigns } from './cornerSigns'
import { Foliage } from './foliage'
import { Milestones } from './milestones'
import { Road } from './road'
import { Scenery } from './scenery'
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
  /** The camera is in a tunnel, where the map can't follow */
  inside: boolean
  lean: number
  /** Radians the view tips, clockwise */
  roll: number
  /** Radians */
  crank: number
  wheel: number
}

export function riderLayer(course: Course, loop: boolean, calm: boolean): CustomLayerInterface & { state?: RiderState; scenery: Scenery; city: City; road: Road; milestones: Milestones; signs: CornerSigns; water: Water; streaks: WindStreaks } {
  const foliage = new Foliage()
  const road = new Road(course, loop, foliage)
  const city = new City()
  const scenery = new Scenery(foliage)
  const milestones = new Milestones(course, loop, calm)
  const signs = new CornerSigns(course, loop)
  const water = new Water()
  const streaks = new WindStreaks()
  let renderer: WebGLRenderer
  let map: maplibregl.Map
  const scene = new Scene()
  const camera = new Camera()
  const cyclist = buildCyclist()
  cyclist.root.rotation.order = 'YXZ'
  cyclist.root.scale.setScalar(1.35) // a little larger than life, to read from the chase camera
  const sun = new DirectionalLight('#ffd0b0', 2.4)
  const sky = new HemisphereLight('#b9b4ff', '#3a2a55', 2)
  const unlight = onLight((l) => {
    sun.color.set(blend(l, ['#ffd0b0', '#fff4e0', '#a9b8ff']))
    sun.intensity = between(l, [2.4, 3.1, 0.9])
    // From behind the camera's side at dusk, or everything would be a silhouette
    sun.position.set(-0.6, 0.8, 0.2).lerp(new Vector3(...l.sun).normalize(), l.day)
    sky.color.set(blend(l, ['#b9b4ff', '#dcecff', '#7f8ccc']))
    sky.groundColor.set(blend(l, ['#3a2a55', '#8c9a70', '#1c1a38']))
    sky.intensity = between(l, [2, 2.6, 1.3])
  })
  scene.add(cyclist.root, scenery.group, city.group, road.group, milestones.group, signs.group, water.group, streaks.group, sun, sky)

  return {
    id: 'rider',
    type: 'custom',
    renderingMode: '3d',
    state: undefined,
    scenery,
    city,
    road,
    milestones,
    signs,
    water,
    streaks,
    onAdd(m, gl) {
      map = m as maplibregl.Map
      renderer = new WebGLRenderer({ canvas: map.getCanvas(), context: gl as WebGL2RenderingContext, antialias: true })
      renderer.autoClear = false
    },
    render(_gl, args) {
      const s = this.state
      if (!s) return
      cyclist.root.visible = s.visible
      scenery.follow(s.at, s.altitude)
      road.follow(s.at, s.altitude, s.camera, s.inside)
      city.group.visible = scenery.group.visible = milestones.group.visible = signs.group.visible = water.group.visible = !s.inside
      milestones.follow(s.at, s.altitude)
      signs.follow(s.at, s.altitude)
      city.follow(s.at, s.altitude, s.camera, performance.now() / 1000)
      water.follow(s.at, s.altitude, s.camera, performance.now() / 1000)
      // These live round the rider, and hide themselves when it's calm
      if (s.inside) streaks.group.visible = false
      cyclist.pose(s.crank, s.wheel)
      // Yaw from -z (north) to the heading; the nose up on a climb; into the bend
      cyclist.root.rotation.set(Math.atan(s.grade / 100), Math.atan2(-s.heading[0], s.heading[1]), s.lean)
      const m = maplibregl.MercatorCoordinate.fromLngLat(s.at, s.altitude)
      const k = m.meterInMercatorCoordinateUnits()
      // Local metres (x east, y up, -z north) to Mercator (x east, y south, z up)
      const local = new Matrix4().makeTranslation(m.x, m.y, m.z).scale(new Vector3(k, -k, k)).multiply(new Matrix4().makeRotationX(Math.PI / 2))
      camera.projectionMatrix.fromArray(args.defaultProjectionData.mainMatrix as unknown as number[]).multiply(local)
      renderer.resetState()
      renderer.clearStencil()
      if (s.inside) {
        // MapLibre keeps its camera above ground: down here the view is all ours
        const { width, height } = map.getCanvas()
        const view = new PerspectiveCamera((args.fov * 180) / Math.PI, width / height, 0.1, 4000)
        view.position.set(...s.camera)
        view.lookAt(...s.target)
        view.rotateZ(-s.roll)
        view.updateMatrixWorld()
        camera.projectionMatrix.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse)
        renderer.setClearColor('#3a1a0a')
        renderer.clear()
      }
      renderer.render(scene, camera)
      renderer.resetState()
    },
    onRemove() {
      city.dispose()
      road.dispose()
      foliage.dispose()
      milestones.dispose()
      signs.dispose()
      water.dispose()
      streaks.dispose()
      unlight()
      scene.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose()
          o.material.dispose()
        }
      })
      renderer.dispose()
    },
  }
}
