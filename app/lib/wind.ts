// Streaks of light going by, so speed shows even where the road has nothing beside it
import { AdditiveBlending, BoxGeometry, Color, InstancedMesh, Matrix4, MeshBasicMaterial, Quaternion, Vector3 } from 'three'

const COUNT = 70
const LENGTH = 70
const hash = (n: number) => {
  const x = Math.sin(n * 91.7 + 13.1) * 43758.5453
  return x - Math.floor(x)
}

export function buildWind() {
  const material = new MeshBasicMaterial({ color: new Color('#cfe8ff'), transparent: true, opacity: 0, blending: AdditiveBlending, depthWrite: false })
  const mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), material, COUNT)
  mesh.frustumCulled = false
  mesh.renderOrder = 10
  const m = new Matrix4()
  const q = new Quaternion()
  /** `gone` metres ridden, at `speed` m/s; `strength` 0..1 */
  const blow = (gone: number, speed: number, strength: number) => {
    const force = strength * Math.max(0, Math.min(1, (speed - 5) / 9))
    mesh.visible = force > 0.01
    if (!mesh.visible) return
    material.opacity = 0.2 * force
    const long = 0.4 + speed * 0.16
    for (let i = 0; i < COUNT; i++) {
      const side = i % 2 ? 1 : -1
      // Faster than the road: the air comes to meet you
      const z = ((hash(i) * LENGTH + gone * (1.1 + hash(i + 0.7) * 0.5)) % LENGTH) - LENGTH * 0.8
      m.compose(new Vector3(side * (1.6 + hash(i + 0.3) * 5), 0.3 + hash(i + 0.5) * 3.6, z), q, new Vector3(0.012, 0.012, long))
      mesh.setMatrixAt(i, m)
    }
    mesh.instanceMatrix.needsUpdate = true
  }
  return { mesh, blow }
}
