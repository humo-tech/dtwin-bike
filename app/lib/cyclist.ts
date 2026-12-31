// The rider and the bike. Metres; forward is -z, up is y, right is x
import { BufferGeometry, CatmullRomCurve3, Color, CylinderGeometry, Float32BufferAttribute, Group, LatheGeometry, Mesh, MeshStandardMaterial, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3, type Material } from 'three'

const UP = new Vector3(0, 1, 0)
const v = (x: number, y: number, z: number) => new Vector3(x, y, z)

/** Lays a unit-long mesh (along y) from a to b */
function span(mesh: Mesh, a: Vector3, b: Vector3) {
  mesh.position.addVectors(a, b).multiplyScalar(0.5)
  mesh.scale.y = a.distanceTo(b)
  mesh.quaternion.setFromUnitVectors(UP, new Vector3().subVectors(b, a).normalize())
}

interface Ring {
  /** Up and back: the body bends only in the plane of travel */
  y: number
  z: number
  /** Half the width, and half the depth */
  w: number
  d: number
  color: string
}
/** A skin over rings strung along a curve, closed at both ends */
function loft(rings: Ring[]): BufferGeometry {
  const SIDES = 24
  const position: number[] = []
  const colors: number[] = []
  const index: number[] = []
  const color = new Color()
  rings.forEach((r, i) => {
    const a = rings[Math.max(0, i - 1)]!
    const b = rings[Math.min(rings.length - 1, i + 1)]!
    const l = Math.hypot(b.y - a.y, b.z - a.z) || 1
    const [ty, tz] = [(b.y - a.y) / l, (b.z - a.z) / l]
    color.set(r.color)
    for (let k = 0; k < SIDES; k++) {
      const t = (k / SIDES) * Math.PI * 2
      const deep = Math.sin(t) * r.d
      position.push(Math.cos(t) * r.w, r.y - tz * deep, r.z + ty * deep)
      colors.push(color.r, color.g, color.b)
      if (i) {
        const n = (k + 1) % SIDES
        const [p, q] = [(i - 1) * SIDES, i * SIDES]
        index.push(p + k, q + k, p + n, p + n, q + k, q + n)
      }
    }
  })
  const g = new BufferGeometry()
  g.setAttribute('position', new Float32BufferAttribute(position, 3))
  g.setAttribute('color', new Float32BufferAttribute(colors, 3))
  g.setIndex(index)
  g.computeVertexNormals()
  return g
}

const TEAL = '#35f0d8'
const PINK = '#ff4f8b'
const NIGHT = '#14172b'
const WHITE = '#f4f3ff'

export function buildCyclist() {
  const root = new Group()
  const mat = (color: string, glow = 0, roughness = 0.5) => new MeshStandardMaterial({ color, roughness, emissive: new Color(color), emissiveIntensity: glow })
  const carbon = mat('#1b1f38', 0.12, 0.3)
  const black = mat('#0d0f1c', 0.05, 0.6)
  const neon = mat(TEAL, 0.75)
  const pink = mat(PINK, 0.8)
  const steel = mat('#aab0cc', 0.15, 0.25)
  const skin = mat('#eab592', 0.12, 0.7)
  const lycra = mat(NIGHT, 0.12, 0.55)
  const white = mat(WHITE, 0.22, 0.4)
  const cloth = new MeshStandardMaterial({ vertexColors: true, roughness: 0.55, emissive: '#5a2a55', emissiveIntensity: 0.35 })
  const add = (geometry: BufferGeometry, material: Material, parent: Group = root) => {
    const mesh = new Mesh(geometry, material)
    parent.add(mesh)
    return mesh
  }
  /** A tube, thicker one way than the other: `wide` across, `deep` in the plane of the frame */
  const tube = (a: Vector3, b: Vector3, wide: number, deep: number, material: Material, parent = root) => {
    const mesh = add(new CylinderGeometry(1, 1, 1, 14), material, parent)
    span(mesh, a, b)
    mesh.scale.x = wide
    mesh.scale.z = deep
    return mesh
  }
  const ball = (r: number, at: Vector3, material: Material) => {
    const mesh = add(new SphereGeometry(r, 16, 12), material)
    mesh.position.copy(at)
    return mesh
  }

  // Wheels: deep carbon rims, a neon line, few spokes
  const R = 0.34
  const wheels = [-0.5, 0.49].map((z) => {
    const w = new Group()
    add(new TorusGeometry(R - 0.013, 0.013, 8, 48).rotateY(Math.PI / 2), black, w)
    const rim = [[0.255, 0], [0.27, 0.009], [0.3, 0.013], [0.32, 0.011]] as const
    const outline = [...rim.map(([r, x]) => new Vector2(r, x)), ...[...rim].reverse().map(([r, x]) => new Vector2(r, -x))]
    add(new LatheGeometry(outline, 48).rotateZ(Math.PI / 2), carbon, w)
    for (const x of [-0.0125, 0.0125]) {
      // Broken into arcs, so the wheel is seen to turn
      for (let k = 0; k < 3; k++) add(new TorusGeometry(0.292, 0.0045, 6, 16, 1.5).rotateZ((k * Math.PI * 2) / 3).rotateY(Math.PI / 2).translate(x, 0, 0), z < 0 ? neon : pink, w)
    }
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2
      tube(v(i % 2 ? 0.025 : -0.025, 0, 0), v(0, Math.cos(a) * 0.26, Math.sin(a) * 0.26), 0.0016, 0.0016, steel, w)
    }
    add(new CylinderGeometry(0.018, 0.018, 0.08, 12).rotateZ(Math.PI / 2), black, w)
    w.position.set(0, R, z)
    root.add(w)
    return w
  })

  // An aero frame: deep tubes, dropped stays
  const bb = v(0, 0.28, 0.08)
  const rear = v(0, R, 0.49)
  const front = v(0, R, -0.5)
  const seatTop = v(0, 0.8, 0.235)
  const headTop = v(0, 0.87, -0.355)
  const headLow = v(0, 0.72, -0.395)
  tube(headLow, bb, 0.022, 0.042, carbon)
  tube(headTop, seatTop, 0.017, 0.025, carbon)
  tube(bb, seatTop, 0.017, 0.034, carbon)
  tube(headLow.clone().setY(0.69), headTop, 0.023, 0.034, neon)
  tube(seatTop, v(0, 0.95, 0.27), 0.012, 0.024, black)
  // Paint along the down tube
  for (const x of [-0.021, 0.021]) tube(v(x, 0.62, -0.292), v(x, 0.42, -0.07), 0.003, 0.017, neon)
  for (const x of [-1, 1]) {
    tube(v(x * 0.02, 0.3, 0.1), v(x * 0.052, rear.y, rear.z), 0.008, 0.016, carbon)
    tube(v(x * 0.014, 0.62, 0.185), v(x * 0.05, rear.y, rear.z), 0.006, 0.012, neon)
    tube(v(x * 0.034, 0.71, -0.4), v(x * 0.046, front.y, front.z), 0.008, 0.023, carbon)
  }
  const saddle = add(loft([
    { y: 0.965, z: 0.4, w: 0.03, d: 0.01, color: NIGHT },
    { y: 0.972, z: 0.38, w: 0.068, d: 0.02, color: NIGHT },
    { y: 0.965, z: 0.28, w: 0.048, d: 0.022, color: NIGHT },
    { y: 0.965, z: 0.16, w: 0.019, d: 0.016, color: NIGHT },
    { y: 0.96, z: 0.13, w: 0.008, d: 0.008, color: NIGHT },
  ]), cloth)
  saddle.name = 'saddle'
  tube(headTop, v(0, 0.915, -0.45), 0.017, 0.02, black)
  for (const x of [-1, 1]) {
    const bend = new CatmullRomCurve3([v(0, 0.915, -0.45), v(x * 0.13, 0.915, -0.45), v(x * 0.195, 0.912, -0.47), v(x * 0.2, 0.9, -0.54), v(x * 0.205, 0.85, -0.57), v(x * 0.21, 0.79, -0.53), v(x * 0.21, 0.78, -0.45)])
    add(new TubeGeometry(bend, 32, 0.0135, 8), black)
    tube(v(x * 0.2, 0.905, -0.53), v(x * 0.2, 0.965, -0.585), 0.014, 0.02, black)
  }
  // Computer and lights
  tube(v(0, 0.935, -0.5), v(0, 0.942, -0.56), 0.026, 0.008, neon)
  ball(0.02, v(0, 0.88, -0.5), mat('#fff3d8', 2.5))
  const tail = ball(0.022, v(0, 0.87, 0.3), mat('#ff2040', 3))
  tail.scale.set(0.7, 1.8, 0.7)

  // Drivetrain
  const crankset = new Group()
  crankset.position.copy(bb)
  root.add(crankset)
  add(new TorusGeometry(0.095, 0.006, 6, 40).rotateY(Math.PI / 2).translate(0.045, 0, 0), steel, crankset)
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2 + 0.5
    tube(v(0.045, 0, 0), v(0.045, Math.cos(a) * 0.092, Math.sin(a) * 0.092), 0.005, 0.012, black, crankset)
  }
  for (const side of [-1, 1]) {
    const foot = v(side * 0.075, side > 0 ? -0.17 : 0.17, 0)
    tube(v(side * 0.06, 0, 0), foot, 0.009, 0.015, black, crankset)
  }
  add(new CylinderGeometry(0.042, 0.03, 0.022, 20).rotateZ(Math.PI / 2).translate(0.044, rear.y, rear.z), steel)
  tube(v(0.045, bb.y + 0.095, bb.z), v(0.045, rear.y + 0.04, rear.z), 0.003, 0.005, steel)
  tube(v(0.045, bb.y - 0.095, bb.z), v(0.045, rear.y - 0.1, rear.z + 0.02), 0.003, 0.005, steel)
  tube(v(0.05, rear.y - 0.02, rear.z), v(0.05, rear.y - 0.11, rear.z + 0.02), 0.008, 0.016, black)

  // The rider, low over the bars
  add(loft([
    { y: 0.965, z: 0.33, w: 0.05, d: 0.03, color: NIGHT },
    { y: 0.99, z: 0.32, w: 0.135, d: 0.085, color: NIGHT },
    { y: 1.045, z: 0.265, w: 0.158, d: 0.115, color: NIGHT },
    { y: 1.1, z: 0.2, w: 0.146, d: 0.11, color: NIGHT },
    { y: 1.118, z: 0.178, w: 0.141, d: 0.106, color: TEAL },
    { y: 1.13, z: 0.162, w: 0.139, d: 0.104, color: TEAL },
    { y: 1.142, z: 0.146, w: 0.138, d: 0.103, color: PINK },
    { y: 1.205, z: 0.05, w: 0.143, d: 0.102, color: PINK },
    { y: 1.255, z: -0.045, w: 0.163, d: 0.11, color: PINK },
    { y: 1.27, z: -0.075, w: 0.17, d: 0.112, color: WHITE },
    { y: 1.283, z: -0.105, w: 0.176, d: 0.113, color: WHITE },
    { y: 1.292, z: -0.13, w: 0.181, d: 0.112, color: PINK },
    { y: 1.315, z: -0.2, w: 0.178, d: 0.1, color: PINK },
    { y: 1.335, z: -0.25, w: 0.12, d: 0.08, color: PINK },
    { y: 1.35, z: -0.275, w: 0.062, d: 0.062, color: NIGHT },
  ]), cloth)
  tube(v(0, 1.33, -0.25), v(0, 1.42, -0.335), 0.05, 0.052, skin)
  const face = ball(0.092, v(0, 1.455, -0.375), skin)
  face.scale.set(0.84, 1.1, 1)
  // Wrap-round glasses
  const glasses = add(new SphereGeometry(0.1, 24, 6, Math.PI * 1.08, Math.PI * 0.84, Math.PI * 0.42, Math.PI * 0.17), new MeshStandardMaterial({ color: '#16305c', emissive: TEAL, emissiveIntensity: 0.55, roughness: 0.1, side: 2 }))
  glasses.scale.set(0.9, 1.05, 1.04)
  glasses.position.copy(face.position)
  // An aero helmet, drawn out behind, with vents down it
  const shell = (grow: number, color: string): Ring[] => [
    { y: 1.465, z: -0.488, w: 0.02, d: 0.012 },
    { y: 1.49, z: -0.48, w: 0.066, d: 0.034 },
    { y: 1.51, z: -0.44, w: 0.094, d: 0.058 },
    { y: 1.522, z: -0.38, w: 0.107, d: 0.071 },
    { y: 1.523, z: -0.31, w: 0.104, d: 0.072 },
    { y: 1.512, z: -0.24, w: 0.084, d: 0.056 },
    { y: 1.497, z: -0.185, w: 0.052, d: 0.032 },
    { y: 1.49, z: -0.165, w: 0.012, d: 0.01 },
  ].map((r) => ({ ...r, w: r.w * grow, d: r.d * grow, color }))
  add(loft(shell(1, WHITE)), white)
  for (const x of [-0.052, 0, 0.052]) {
    const lift = x ? 0.064 : 0.073
    tube(v(x, 1.52 + lift - 0.003, -0.42), v(x * 0.75, 1.52 + lift - 0.012, -0.27), 0.009, 0.007, x ? black : pink)
  }

  const joint = (r: number, material: Material) => add(new SphereGeometry(r, 14, 10), material)
  /** Tapered, `a` at its top end */
  const limb = (a: number, b: number, material: Material) => add(new CylinderGeometry(b, a, 1, 14), material)
  for (const side of [-1, 1]) {
    const shoulder = v(side * 0.165, 1.29, -0.19)
    const elbow = v(side * 0.215, 1.085, -0.335)
    const wrist = v(side * 0.198, 0.995, -0.525)
    ball(0.064, shoulder, mat(PINK, 0.3, 0.55))
    const cuff = shoulder.clone().lerp(elbow, 0.72)
    span(limb(0.06, 0.047, mat(PINK, 0.3, 0.55)), shoulder, cuff)
    span(limb(0.049, 0.048, white), cuff, shoulder.clone().lerp(elbow, 0.78))
    span(limb(0.043, 0.037, skin), cuff, elbow)
    ball(0.038, elbow, skin)
    span(limb(0.039, 0.025, skin), elbow, wrist)
    const glove = ball(0.034, v(side * 0.2, 0.985, -0.55), lycra)
    glove.scale.set(0.9, 0.8, 1.5)
  }

  const legs = [-1, 1].map((side) => ({
    side,
    short: limb(0.088, 0.066, lycra),
    band: limb(0.0665, 0.064, neon),
    thigh: limb(0.063, 0.05, skin),
    knee: joint(0.051, skin),
    calf: limb(0.047, 0.056, skin),
    shin: limb(0.056, 0.031, skin),
    sock: limb(0.037, 0.032, white),
    shoe: add(loft([
      { y: 0.02, z: 0.085, w: 0.022, d: 0.03, color: WHITE },
      { y: 0.018, z: 0.06, w: 0.034, d: 0.045, color: WHITE },
      { y: 0.01, z: 0, w: 0.036, d: 0.042, color: WHITE },
      { y: 0, z: -0.07, w: 0.043, d: 0.03, color: WHITE },
      { y: -0.006, z: -0.13, w: 0.034, d: 0.02, color: PINK },
      { y: -0.008, z: -0.155, w: 0.01, d: 0.008, color: PINK },
    ]), cloth),
  }))

  const pose = (crank: number, wheel: number) => {
    for (const w of wheels) w.rotation.x = -wheel
    crankset.rotation.x = -crank
    for (const { side, short, band, thigh, knee, calf, shin, sock, shoe } of legs) {
      const a = crank + (side > 0 ? Math.PI : 0)
      const pedal = v(side * 0.105, bb.y + Math.cos(a) * 0.17, bb.z - Math.sin(a) * 0.17)
      // Toes down on the way up
      const tilt = -0.18 + 0.22 * Math.sin(a)
      const ankle = pedal.clone().add(v(0, 0.105 - tilt * 0.12, 0.085))
      const top = v(side * 0.085, 1.0, 0.245)
      // Knee: two links meeting ahead of the line from hip to ankle
      const upper = 0.43
      const lower = 0.42
      const d = Math.min(top.distanceTo(ankle), upper + lower - 0.001)
      const along = (upper ** 2 - lower ** 2 + d ** 2) / (2 * d)
      const out = Math.sqrt(Math.max(0, upper ** 2 - along ** 2))
      const dir = new Vector3().subVectors(ankle, top).normalize()
      const bend = top.clone().addScaledVector(dir, along).add(v(0, -dir.z, dir.y).normalize().multiplyScalar(out))
      const on = (p: Vector3, q: Vector3, t: number) => p.clone().lerp(q, t)
      span(short, top, on(top, bend, 0.62))
      span(band, on(top, bend, 0.61), on(top, bend, 0.65))
      span(thigh, on(top, bend, 0.63), bend)
      knee.position.copy(bend)
      span(calf, bend, on(bend, ankle, 0.32))
      span(shin, on(bend, ankle, 0.31), ankle)
      span(sock, on(bend, ankle, 0.76), ankle)
      shoe.position.copy(pedal).add(v(0, 0.045, 0.03))
      shoe.rotation.x = tilt
    }
  }
  return { root, pose }
}
