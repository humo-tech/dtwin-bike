// The wind to be seen: pale streaks that drift with it past the rider
import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, ShaderMaterial } from 'three'
import { lightUniforms } from './light'
import type { Wind } from './wind'

const COUNT = 140
/** The box round the rider they live in, metres */
const BOX = 56
const TOP = 7
const WIDTH = 0.015

export class WindStreaks {
  group = new Group()
  private spots = Array.from({ length: COUNT }, () => ({ x: (Math.random() - 0.5) * BOX, y: 0.4 + Math.random() ** 1.5 * TOP, z: (Math.random() - 0.5) * BOX, long: 0.6 + Math.random() * 0.8, sway: Math.random() * 6.3 }))
  private at = new Float32Array(COUNT * 4 * 3)
  private glow = new Float32Array(COUNT * 4)
  private geometry = new BufferGeometry()
  private material = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: { uLight: lightUniforms.uLight },
    vertexShader: 'attribute float aGlow; varying float vGlow; void main() { vGlow = aGlow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uLight; varying float vGlow; void main() { gl_FragColor = vec4(mix(uLight, vec3(1.0), 0.6), vGlow); }',
  })

  constructor() {
    this.geometry.setAttribute('position', new BufferAttribute(this.at, 3))
    this.geometry.setAttribute('aGlow', new BufferAttribute(this.glow, 1))
    this.geometry.setIndex(Array.from({ length: COUNT }, (_, i) => [0, 1, 2, 2, 1, 3].map((k) => i * 4 + k)).flat())
    const mesh = new Mesh(this.geometry, this.material)
    mesh.frustumCulled = false
    this.group.add(mesh)
    this.group.visible = false
  }

  /** `moved` is the rider's own way since the last frame, metres east and north */
  update(dt: number, [e, n]: Wind, moved: [number, number], camera: [number, number, number]) {
    const speed = Math.hypot(e, n)
    this.group.visible = speed > 0.3
    if (!this.group.visible) return
    const wrap = (v: number) => v - Math.round(v / BOX) * BOX
    this.spots.forEach((p, i) => {
      p.x = wrap(p.x + e * dt - moved[0])
      p.z = wrap(p.z - n * dt + moved[1])
      p.sway += dt * 1.7
      const y = p.y + Math.sin(p.sway) * 0.25
      // Longer and plainer the harder it blows
      const long = (0.5 + speed * 0.28) * p.long
      const [dx, dz] = [(e / speed) * long, (-n / speed) * long]
      const away = Math.hypot(p.x - camera[0], y - camera[1], p.z - camera[2])
      // Broad enough not to break up far off; none right before the eyes, none popping up at the edge
      const w = WIDTH * Math.max(1, away / 9)
      const edge = Math.max(Math.abs(p.x), Math.abs(p.z)) / (BOX / 2)
      const shown = Math.min(1, Math.max(0, (away - 2.5) / 4)) * Math.min(1, (1 - edge) * 5) * Math.min(0.6, 0.2 + speed * 0.045)
      this.at.set([p.x - dx, y - w, p.z - dz, p.x - dx, y + w, p.z - dz, p.x, y - w, p.z, p.x, y + w, p.z], i * 12)
      this.glow.set([0, 0, shown, shown], i * 4)
    })
    this.geometry.attributes.position!.needsUpdate = true
    this.geometry.attributes.aGlow!.needsUpdate = true
  }

  dispose() {
    this.geometry.dispose()
    this.material.dispose()
  }
}
