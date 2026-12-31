// A cyclist on the map, in Three.js, sharing MapLibre's WebGL context and depth buffer
import { Camera, DirectionalLight, HemisphereLight, Matrix4, Mesh, PerspectiveCamera, Scene, Vector3, WebGLRenderer } from 'three'
import type { CustomLayerInterface } from 'maplibre-gl'
import type { Course } from './course'
import type { LngLat } from './geo'
import { maplibregl } from './map'
import { City } from './city'
import { buildCyclist } from './cyclist'
import { Road } from './road'
import { Scenery } from './scenery'
import { buildWind } from './wind'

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
  /** m/s */
  speed: number
  /** Metres ridden */
  gone: number
  /** How much is made of the speed, 0 to 1 */
  rush: number
  /** Radians */
  crank: number
  wheel: number
}

export function riderLayer(course: Course, loop: boolean): CustomLayerInterface & { state?: RiderState; scenery: Scenery; city: City; road: Road } {
  const road = new Road(course, loop)
  const city = new City()
  const scenery = new Scenery()
  let renderer: WebGLRenderer
  let map: maplibregl.Map
  const scene = new Scene()
  const camera = new Camera()
  const cyclist = buildCyclist()
  const wind = buildWind()
  wind.mesh.rotation.order = 'YXZ'
  cyclist.root.rotation.order = 'YXZ'
  cyclist.root.scale.setScalar(1.35) // a little larger than life, to read from the chase camera
  const sun = new DirectionalLight('#ffd0b0', 2.4)
  sun.position.set(-3, 4, 1)
  scene.add(cyclist.root, wind.mesh, scenery.group, city.group, road.group, sun, new HemisphereLight('#b9b4ff', '#3a2a55', 2))

  return {
    id: 'rider',
    type: 'custom',
    renderingMode: '3d',
    state: undefined,
    scenery,
    city,
    road,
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
      city.group.visible = scenery.group.visible = !s.inside
      city.follow(s.at, s.altitude, s.camera, performance.now() / 1000)
      cyclist.pose(s.crank, s.wheel)
      // Yaw from -z (north) to the heading; the nose up on a climb; into the bend
      cyclist.root.rotation.set(Math.atan(s.grade / 100), Math.atan2(-s.heading[0], s.heading[1]), s.lean)
      wind.mesh.rotation.copy(cyclist.root.rotation)
      wind.mesh.rotation.z = 0
      wind.blow(s.gone, s.speed, s.rush)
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
