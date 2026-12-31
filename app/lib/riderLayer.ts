// A cyclist on the map, in Three.js, sharing MapLibre's WebGL context and depth buffer
import { BoxGeometry, CapsuleGeometry, Camera, Color, CylinderGeometry, DirectionalLight, Group, HemisphereLight, Matrix4, Mesh, MeshStandardMaterial, PerspectiveCamera, Scene, SphereGeometry, TorusGeometry, Vector3, WebGLRenderer } from 'three'
import type { CustomLayerInterface } from 'maplibre-gl'
import type { Course } from './course'
import type { LngLat } from './geo'
import { maplibregl } from './map'
import { City } from './city'
import { Road } from './road'
import { Scenery } from './scenery'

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
  /** Radians */
  crank: number
  wheel: number
}

const UP = new Vector3(0, 1, 0)
/** Lays a unit-long mesh (along y) from a to b */
function span(mesh: Mesh, a: Vector3, b: Vector3) {
  mesh.position.addVectors(a, b).multiplyScalar(0.5)
  mesh.scale.y = a.distanceTo(b)
  mesh.quaternion.setFromUnitVectors(UP, new Vector3().subVectors(b, a).normalize())
}

// Metres; forward is -z, up is y
function buildCyclist() {
  const root = new Group()
  const mat = (color: string, emissive = 0) => new MeshStandardMaterial({ color, roughness: 0.55, emissive: new Color(color), emissiveIntensity: emissive })
  const frame = mat('#35f0d8', 0.6)
  const dark = mat('#15182c')
  const rim = mat('#ff7ab8', 0.9)
  const jersey = mat('#ff5d73', 0.35)
  const skin = mat('#f2c3a0', 0.1)
  const helmet = mat('#ffffff', 0.4)
  const limb = (r: number, m: MeshStandardMaterial) => {
    const mesh = new Mesh(new CylinderGeometry(r, r, 1, 10), m)
    root.add(mesh)
    return mesh
  }
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

  const wheels = [-0.5, 0.5].map((z) => {
    const w = new Group()
    w.add(new Mesh(new TorusGeometry(0.33, 0.018, 8, 36).rotateY(Math.PI / 2), dark))
    w.add(new Mesh(new TorusGeometry(0.3, 0.012, 8, 36).rotateY(Math.PI / 2), rim))
    for (let i = 0; i < 4; i++) w.add(new Mesh(new BoxGeometry(0.006, 0.6, 0.006).rotateX((i * Math.PI) / 4), rim))
    w.position.set(0, 0.34, z)
    root.add(w)
    return w
  })
  const bb = v(0, 0.28, 0.08)
  const seat = v(0, 0.95, 0.27)
  const head = v(0, 0.86, -0.36)
  for (const [a, b, r] of [
    [bb, seat, 0.018],
    [bb, head, 0.024],
    [v(0, 0.82, 0.23), head, 0.018],
    [bb, v(0, 0.34, 0.5), 0.012],
    [v(0, 0.82, 0.23), v(0, 0.34, 0.5), 0.01],
    [head, v(0, 0.34, -0.5), 0.016],
  ] as const) span(limb(r, frame), a, b)
  const saddle = new Mesh(new BoxGeometry(0.12, 0.04, 0.26), dark)
  saddle.position.copy(seat)
  const bar = new Mesh(new CylinderGeometry(0.014, 0.014, 0.42, 8).rotateZ(Math.PI / 2), dark)
  bar.position.set(0, 0.95, -0.42)
  root.add(saddle, bar)

  const hip = v(0, 1.0, 0.22)
  const shoulder = v(0, 1.36, -0.2)
  const torso = new Mesh(new CapsuleGeometry(0.13, 0.42, 6, 14), jersey)
  torso.position.addVectors(hip, shoulder).multiplyScalar(0.5)
  torso.quaternion.setFromUnitVectors(UP, new Vector3().subVectors(shoulder, hip).normalize())
  const skull = new Mesh(new SphereGeometry(0.1, 16, 12), skin)
  skull.position.set(0, 1.53, -0.31)
  const lid = new Mesh(new SphereGeometry(0.125, 16, 10, 0, Math.PI * 2, 0, Math.PI / 1.9), helmet)
  lid.scale.set(0.95, 0.9, 1.25)
  lid.position.set(0, 1.55, -0.3)
  root.add(torso, skull, lid)
  const tail = new Mesh(new SphereGeometry(0.035, 10, 8), mat('#ff2040', 3))
  tail.position.set(0, 0.86, 0.36)
  root.add(tail)

  const legs = [-1, 1].map((side) => ({ side, thigh: limb(0.062, dark), shin: limb(0.042, skin), foot: root.add(new Mesh(new BoxGeometry(0.08, 0.05, 0.24), helmet)).children.at(-1) as Mesh }))
  for (const side of [-1, 1]) {
    const elbow = v(side * 0.24, 1.12, -0.28)
    span(limb(0.04, jersey), v(side * 0.17, 1.34, -0.2), elbow)
    span(limb(0.032, skin), elbow, v(side * 0.2, 0.98, -0.45))
  }

  const pose = (crank: number, wheel: number) => {
    for (const w of wheels) w.rotation.x = -wheel
    for (const { side, thigh, shin, foot } of legs) {
      const a = crank + (side > 0 ? Math.PI : 0)
      const ankle = v(side * 0.1, bb.y + 0.06 + Math.cos(a) * 0.17, bb.z - Math.sin(a) * 0.17)
      const top = v(side * 0.09, hip.y - 0.03, hip.z)
      // Knee: two links meeting ahead of the line from hip to ankle
      const d = top.distanceTo(ankle)
      const upper = 0.42
      const lower = 0.45
      const along = (upper ** 2 - lower ** 2 + d ** 2) / (2 * d)
      const out = Math.sqrt(Math.max(0, upper ** 2 - along ** 2))
      const dir = new Vector3().subVectors(ankle, top).normalize()
      const knee = top.clone().addScaledVector(dir, along).add(v(0, -dir.z, dir.y).multiplyScalar(out))
      span(thigh, top, knee)
      span(shin, knee, ankle)
      foot.position.set(ankle.x, ankle.y - 0.05, ankle.z - 0.05)
    }
  }
  return { root, pose }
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
  cyclist.root.rotation.order = 'YXZ'
  cyclist.root.scale.setScalar(1.6) // a little larger than life, to read from the chase camera
  const sun = new DirectionalLight('#ffd0b0', 2.4)
  sun.position.set(-3, 4, 1)
  scene.add(cyclist.root, scenery.group, city.group, road.group, sun, new HemisphereLight('#b9b4ff', '#3a2a55', 2))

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
