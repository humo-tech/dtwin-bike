// What grows knee-high by the road: its blades and flowers are painted, several plants' worth to a picture, and the
// picture is put on a few curved sheets that lean out from one root. In the pictures the ground is at y = 0
import { BufferGeometry, Float32BufferAttribute } from 'three'
import { chance, paint, type Ink, type Pen } from './leafPaint'

export type Herb = 'grass' | 'sasa' | 'fern' | 'pampas' | 'cosmos' | 'flower' | 'sunflower'
type Levels = [BufferGeometry, BufferGeometry, BufferGeometry]

const S = 512
const pickOf = <T>(list: readonly T[], u: number) => list[Math.min(list.length - 1, Math.floor(u * list.length))]!

/** A blade that bows over: from the ground at `x0` to its tip, `bow` of the way up before it turns outward */
function blade(x: Pen, ink: Ink, x0: number, tipX: number, tipY: number, wide: number, foot: string, tip: string, bow = 0.62) {
  const [cx, cy] = [x0 + (tipX - x0) * 0.18, tipY * bow + tipY * 0.28]
  const fade = x.createLinearGradient(0, 0, 0, tipY)
  fade.addColorStop(0, ink(foot))
  fade.addColorStop(0.75, ink(tip))
  const half = (w: number) => {
    x.beginPath()
    x.moveTo(x0 - w * 0.6, 0)
    x.quadraticCurveTo(cx - w, cy, tipX, tipY)
    x.quadraticCurveTo(cx + wide, cy - wide * 0.5, x0 + wide * 0.6, 0)
    x.fill()
  }
  x.fillStyle = fade
  half(wide)
  // The fold down its middle
  x.globalAlpha = ink('#000000') === '#000000' ? 0.22 : 1
  x.fillStyle = ink('#10301c')
  half(-wide * 0.1)
  x.globalAlpha = 1
}

const GREENS = ['#7fb257', '#93bd62', '#6aa152', '#a9c56c', '#5d9450'] as const
function blades(x: Pen, ink: Ink, n: number, low: number, high: number, wide: number, seed: number, dry = 0.08) {
  for (let i = 0; i < n; i++) {
    const out = (chance(i, seed) - 0.5) * 2
    const x0 = S / 2 + out * S * 0.2 + (chance(i, seed + 1) - 0.5) * 30
    // The outer ones are lower, and lean the most
    const y = S * (low + (high - low) * chance(i, seed + 2)) * (1 - Math.abs(out) * 0.3)
    const tip = chance(i, seed + 3) < dry ? '#c9ba7c' : pickOf(GREENS, chance(i, seed + 4))
    blade(x, ink, x0, Math.max(4, Math.min(S - 4, x0 + out * S * 0.3 + (chance(i, seed + 5) - 0.5) * 60)), y, wide * (0.7 + chance(i, seed + 6) * 0.6), '#2c5432', tip)
  }
}

/** A stalk, thinner at its top; returns where it ends */
function stalk(x: Pen, ink: Ink, x0: number, x1: number, y: number, wide: number, colour: string) {
  x.strokeStyle = ink(colour)
  x.lineCap = 'round'
  x.lineWidth = wide
  x.beginPath()
  x.moveTo(x0, 0)
  x.quadraticCurveTo(x0 + (x1 - x0) * 0.2, y * 0.6, x1, y)
  x.stroke()
}

/** A flower seen from a little above: `flat` is how round it looks */
function bloom(x: Pen, ink: Ink, px: number, py: number, r: number, petals: number, colour: string, dark: string, eye: string, flat: number, turn: number) {
  x.save()
  x.translate(px, py)
  x.rotate((chance(px, py) - 0.5) * 0.7)
  x.scale(1, flat)
  for (let i = 0; i < petals; i++) {
    x.save()
    x.rotate(turn + (i / petals) * Math.PI * 2)
    const fade = x.createLinearGradient(0, 0, r, 0)
    fade.addColorStop(0.1, ink(dark))
    fade.addColorStop(0.6, ink(colour))
    x.fillStyle = fade
    x.beginPath()
    const w = (Math.PI * r * 1.05) / petals
    x.moveTo(r * 0.12, 0)
    x.bezierCurveTo(r * 0.4, -w, r * 0.95, -w * 1.1, r, -w * 0.3)
    x.lineTo(r * 0.94, 0)
    x.lineTo(r, w * 0.3)
    x.bezierCurveTo(r * 0.95, w * 1.1, r * 0.4, w, r * 0.12, 0)
    x.fill()
    x.restore()
  }
  x.fillStyle = ink(eye)
  x.beginPath()
  x.arc(0, 0, r * 0.22, 0, 7)
  x.fill()
  x.restore()
}

/** A lance-shaped leaf with a pale edge, as bamboo grass has */
function lance(x: Pen, ink: Ink, px: number, py: number, turn: number, long: number, wide: number, green: string) {
  x.save()
  x.translate(px, py)
  x.rotate(turn)
  const shape = (grow: number) => {
    x.beginPath()
    x.moveTo(0, 0)
    x.bezierCurveTo(long * 0.15, -wide * grow, long * 0.6, -wide * grow, long * (0.94 + grow * 0.06), 0)
    x.bezierCurveTo(long * 0.6, wide * grow, long * 0.15, wide * grow, 0, 0)
    x.fill()
  }
  x.fillStyle = ink('#cdd6a0')
  shape(1)
  x.fillStyle = ink(green)
  shape(0.8)
  x.strokeStyle = ink('#a9c184')
  x.lineWidth = 2
  x.beginPath()
  x.moveTo(0, 0)
  x.lineTo(long * 0.9, 0)
  x.stroke()
  x.restore()
}

const pictures: Record<Herb, () => ReturnType<typeof paint>> = {
  grass: () => paint((x, ink) => {
    blades(x, ink, 46, 0.45, 0.97, 9, 50)
    // A few have gone to seed
    for (let i = 0; i < 4; i++) {
      const [x0, x1, y] = [S * (0.35 + i * 0.1), S * (0.2 + i * 0.2), S * (0.8 + chance(i, 60) * 0.16)]
      stalk(x, ink, x0, x1, y, 3, '#a7b070')
      for (let k = 0; k < 9; k++) lance(x, ink, x1 + (x0 - x1) * k * 0.012, y - k * 9, Math.PI / 2 + (k % 2 ? 0.5 : -0.5), 17, 4, '#b9b377')
    }
  }, S, '#6f9a52'),

  sasa: () => paint((x, ink) => {
    for (let i = 0; i < 9; i++) {
      const out = (i - 4) / 4
      const [x0, x1, y] = [S / 2 + out * 90, S / 2 + out * 170, S * (0.5 + chance(i, 70) * 0.25 - Math.abs(out) * 0.1)]
      stalk(x, ink, x0, x1, y, 5, '#6f7d45')
      // A hand of leaves at the top of each cane, and one or two lower down
      for (let k = 0; k < 7; k++) {
        const low = k > 4
        const t = low ? 0.35 + (k - 5) * 0.3 : 1
        const turn = Math.PI / 2 - out * 0.35 + (low ? (k % 2 ? 1 : -1) * 1.1 : (k - 2) * 0.52) + (chance(i, k + 71) - 0.5) * 0.3
        const px = x0 + (x1 - x0) * t ** 1.6
        // Not past the picture's edge, which would show as a cut
        const [dx, dy] = [Math.cos(turn), Math.sin(turn)]
        const long = Math.min(118 + chance(i, k + 80) * 50, (S - 6 - y * t) / Math.max(0.2, dy), (dx > 0 ? S - 6 - px : px - 6) / Math.max(0.05, Math.abs(dx)))
        lance(x, ink, px, y * t, turn, long, 19, pickOf(['#4c8746', '#5b9650', '#417a41', '#6ba258'], chance(i, k + 90)))
      }
    }
  }, S, '#5b9650'),

  // One frond, with all its leaflets
  fern: () => paint((x, ink) => {
    const n = 25
    for (let i = 0; i < n; i++) {
      const t = i / n
      const long = S * 0.47 * Math.sin(Math.min(1, t * 2.6 + 0.42) * Math.PI / 2) * (1 - t) ** 0.72
      for (const side of [-1, 1]) {
        x.save()
        x.translate(S / 2, S * (0.06 + t * 0.92))
        x.rotate(side > 0 ? 0.32 : Math.PI - 0.32)
        const lobes = Math.max(4, Math.round(long / 15))
        for (let k = 0; k < lobes; k++) {
          const at = (k / lobes) * long
          const l = 15 * (1 - (k / lobes) * 0.75) * (1 - t * 0.35)
          x.fillStyle = ink(pickOf(['#4f9148', '#5fa052', '#448343', '#74ae5b'], chance(i * 2 + side, k)))
          for (const d of [-1, 1]) {
            x.beginPath()
            x.ellipse(at + l * 0.45, d * l * 0.42, l * 0.72, l * 0.3, d * 0.85, 0, 7)
            x.fill()
          }
        }
        x.strokeStyle = ink('#8fb26a')
        x.lineWidth = 2
        x.beginPath()
        x.moveTo(0, 0)
        x.lineTo(long * 0.95, 0)
        x.stroke()
        x.restore()
      }
    }
    stalk(x, ink, S / 2, S / 2, S * 0.97, 6, '#87955a')
  }, S, '#5a9a4e'),

  pampas: () => paint((x, ink) => {
    blades(x, ink, 44, 0.3, 0.72, 6, 110, 0.3)
    for (let i = 0; i < 5; i++) {
      const out = (i - 2) / 2
      const [x0, x1, y] = [S / 2 + out * 50, S / 2 + out * 165 + 12, S * (0.8 - Math.abs(out) * 0.1 + chance(i, 120) * 0.06)]
      stalk(x, ink, x0, x1 - 14, y * 0.86, 4, '#b5a877')
      // Plumes: hairs that hang to one side
      const way = out >= 0 ? 1 : -1
      for (let k = 0; k < 130; k++) {
        const t = chance(i * 200 + k, 121)
        const [px, py] = [x1 - 14 + way * t * 16, y * 0.72 + t * S * 0.3]
        const long = (14 + chance(k, 122) * 26) * Math.sin((0.12 + t * 0.85) * Math.PI) ** 0.6
        x.strokeStyle = ink(pickOf(['#efe3cc', '#dccbac', '#fbf4e4', '#cdb894'], chance(k, 123 + i)))
        x.lineWidth = 3
        x.beginPath()
        x.moveTo(px, py)
        x.quadraticCurveTo(px + way * long * 0.5, py + long * 0.55, px + way * long * (chance(k, 124) < 0.25 ? -0.5 : 0.95), Math.min(S - 3, py + long * 0.3))
        x.stroke()
      }
    }
  }, S, '#b9ad86'),

  cosmos: () => paint((x, ink) => {
    for (let i = 0; i < 15; i++) {
      const [x0, x1, y] = [S / 2 + (chance(i, 130) - 0.5) * 190, S * (0.09 + (i / 14) * 0.82), S * (0.48 + chance(i, 131) * 0.43)]
      stalk(x, ink, x0, x1, y, 4, '#6f9c52')
      // Leaves like threads
      for (let k = 0; k < 16; k++) {
        const t = 0.1 + chance(i, k + 132) * 0.72
        const [px, py] = [x0 + (x1 - x0) * t ** 1.7, y * t]
        const side = k % 2 ? 1 : -1
        x.strokeStyle = ink(pickOf(GREENS, chance(k, i)))
        x.lineWidth = 3
        for (const spread of [0.35, 0.75, 1.1]) {
          x.beginPath()
          x.moveTo(px, py)
          x.lineTo(px + side * 42 * spread, py + 40 * (1.2 - spread * 0.7))
          x.stroke()
        }
      }
    }
    for (let i = 0; i < 15; i++) {
      const [x1, y] = [S * (0.09 + (i / 14) * 0.82), S * (0.48 + chance(i, 131) * 0.43)]
      const [colour, dark] = pickOf([['#f58fc0', '#d9569b'], ['#fbd0e4', '#ef9cc6'], ['#fffafc', '#f2d3e2'], ['#d83f86', '#a51f62'], ['#f58fc0', '#d9569b']] as const, chance(i, 150))
      bloom(x, ink, Math.max(40, Math.min(S - 40, x1)), Math.min(S - 40, y), 31 + chance(i, 151) * 7, 8, colour, dark, '#f2c02e', 0.6 + chance(i, 152) * 0.35, i)
    }
  }, S, '#7fa864'),

  flower: () => paint((x, ink) => {
    blades(x, ink, 34, 0.35, 0.8, 7, 160)
    for (let i = 0; i < 17; i++) {
      const [x0, x1, y] = [S / 2 + (chance(i, 170) - 0.5) * 200, S * (0.08 + (i / 16) * 0.84), S * (0.4 + chance(i, 171) * 0.5)]
      stalk(x, ink, x0, x1, y, 3, '#6b964c')
      const kind = i % 4
      const r = [25, 21, 19, 22][kind]!
      const [colour, dark, eye] = ([['#ffffff', '#e4e6ea', '#f0b91f'], ['#ffd63c', '#f0a91a', '#b8741a'], ['#a795ee', '#7562c9', '#f4e28a'], ['#ff93bd', '#dc5a92', '#ffe9a0']] as const)[kind]!
      bloom(x, ink, Math.max(r, Math.min(S - r, x1)), Math.min(S - r, y), r, [13, 9, 6, 5][kind]!, colour, dark, eye, 0.62 + chance(i, 172) * 0.3, i)
    }
  }, S, '#7fa864'),

  // The left half is the stalk with its leaves; on the right a head, and above it the head's back
  sunflower: () => paint((x, ink) => {
    const c = S / 4
    stalk(x, ink, c, c, S * 0.99, 13, '#6f9447')
    for (let i = 0; i < 7; i++) {
      const side = i % 2 ? 1 : -1
      const y = S * (0.14 + i * 0.105)
      const long = 112 - i * 7
      x.save()
      x.translate(c, y)
      x.rotate(side > 0 ? 0.5 : Math.PI - 0.5)
      x.fillStyle = ink(i % 3 ? '#4d8a3f' : '#5f9c49')
      x.beginPath()
      x.moveTo(0, 0)
      x.bezierCurveTo(long * 0.25, -long * 0.5, long * 0.75, -long * 0.35, long, 0)
      x.bezierCurveTo(long * 0.75, long * 0.35, long * 0.25, long * 0.5, 0, 0)
      x.fill()
      x.strokeStyle = ink('#9abf6e')
      x.lineWidth = 3
      for (const [to, off] of [[0.92, 0], [0.55, 0.26], [0.55, -0.26]] as const) {
        x.beginPath()
        x.moveTo(long * 0.08, 0)
        x.lineTo(long * to, long * off)
        x.stroke()
      }
      x.restore()
    }
    const petals = (cy: number, n: number, r: number, colours: readonly string[], wide: number) => {
      for (let ring = 0; ring < 2; ring++) for (let i = 0; i < n; i++) {
        x.save()
        x.translate(S * 0.75, cy)
        x.rotate(((i + ring / 2) / n) * Math.PI * 2)
        x.fillStyle = ink(pickOf(colours, chance(i, ring + 180)))
        const l = r * (1 - ring * 0.1)
        x.beginPath()
        x.moveTo(r * 0.3, 0)
        x.quadraticCurveTo(r * 0.65, -wide, l, 0)
        x.quadraticCurveTo(r * 0.65, wide, r * 0.3, 0)
        x.fill()
        x.restore()
      }
    }
    petals(S / 4, 19, 122, ['#ffc81e', '#f7ad12', '#ffd94a'], 23)
    const disc = x.createRadialGradient(S * 0.75, S / 4, 0, S * 0.75, S / 4, 58)
    for (const [at, colour] of [[0, '#6b4a1e'], [0.45, '#3d2412'], [0.8, '#5c3616'], [1, '#8a5a1c']] as const) disc.addColorStop(at, ink(colour))
    x.fillStyle = disc
    x.beginPath()
    x.arc(S * 0.75, S / 4, 58, 0, 7)
    x.fill()
    // Its seeds lie in spirals
    for (let i = 0; i < 150; i++) {
      const r = Math.sqrt(i / 150) * 55
      x.fillStyle = ink(i % 3 ? '#8d6226' : '#2b170b')
      x.fillRect(S * 0.75 + Math.cos(i * 2.39996) * r - 1.5, S / 4 + Math.sin(i * 2.39996) * r - 1.5, 3, 3)
    }
    petals(S * 0.75, 19, 118, ['#d99a14', '#c98a10'], 22)
    petals(S * 0.75, 13, 78, ['#56883f', '#679a4a'], 20)
    x.fillStyle = ink('#5f8f45')
    x.beginPath()
    x.arc(S * 0.75, S * 0.75, 44, 0, 7)
    x.fill()
  }, S, '#8a9a3c'),
}

interface Sheet {
  /** Which way it leans, in radians */
  turn: number
  wide: number
  high: number
  /** Metres from the root its foot stands, and how far its top leans out */
  foot: number
  lean: number
  /** How far the top hangs down again */
  droop?: number
  steps: number
  /** The part of the picture: left, bottom, right, top */
  part?: [number, number, number, number]
}
const WHOLE: [number, number, number, number] = [0, 0, 1, 1]
/** Curved sheets, dark at the foot and lit like the ground, whichever way they face */
export function sheets(list: Sheet[]): BufferGeometry {
  const [position, normal, uv, color]: [number[], number[], number[], number[]] = [[], [], [], []]
  for (const { turn, wide, high, foot, lean, droop = 0, steps, part = WHOLE } of list) {
    const [ox, oz] = [Math.cos(turn), Math.sin(turn)]
    const corner = (k: number, t: number) => {
      const out = foot + lean * t ** 1.7
      position.push(ox * out - oz * k * wide * 0.5, high * t - droop * t ** 3, oz * out + ox * k * wide * 0.5)
      const l = Math.hypot(0.45, 1)
      normal.push((ox * 0.45) / l, 1 / l, (oz * 0.45) / l)
      uv.push(part[0] + ((part[2] - part[0]) * (k + 1)) / 2, part[1] + (part[3] - part[1]) * t)
      const shade = 0.5 + 0.5 * Math.min(1, t * 1.7)
      color.push(shade, shade, shade)
    }
    for (let i = 0; i < steps; i++) for (const [k, j] of [[-1, 0], [1, 0], [1, 1], [-1, 0], [1, 1], [-1, 1]] as const) corner(k, (i + j) / steps)
  }
  const g = new BufferGeometry()
  for (const [name, of, n] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]] as const) g.setAttribute(name, new Float32BufferAttribute(of, n))
  return g
}

/** A clump: so many sheets round one root, fewer and wider further off */
const clump = (n: [number, number, number], wide: number, high: number, lean: number): Levels =>
  n.map((count, l) => sheets(Array.from({ length: count }, (_, i): Sheet => ({
    turn: i * 2.39996, wide: wide * (1 + l * 0.12), high: high * (0.86 + chance(i, 190) * 0.14), foot: -0.05 + 0.13 * chance(i, 191), lean: lean * (0.5 + chance(i, 192) * 0.7), steps: 3 - l,
  })))) as Levels

const fronds = (n: number, steps: number, wide: number) =>
  sheets(Array.from({ length: n }, (_, i): Sheet => ({ turn: i * 2.39996 + chance(i, 193) * 0.4, wide: wide * (0.85 + chance(i, 194) * 0.3), high: 1.25 + chance(i, 195) * 0.35, foot: 0.03, lean: 0.85 + chance(i, 196) * 0.3, droop: 0.62 + chance(i, 197) * 0.3, steps })))

/** A head facing +z, its back behind it, on a stalk of two sheets crossed */
function sunflower(steps: number): BufferGeometry {
  const g = sheets([0, Math.PI / 2].map((turn) => ({ turn, wide: 0.52, high: 1.03, foot: 0, lean: 0, steps, part: [0, 0, 0.5, 1] })))
  const [position, normal, uv, color] = (['position', 'normal', 'uv', 'color'] as const).map((k) => Array.from(g.attributes[k]!.array)) as [number[], number[], number[], number[]]
  for (const [z, v, r] of [[0.05, 0, 0.245], [0.03, 0.5, 0.235]] as const) {
    // A shallow bowl of four faces round its middle
    const ring: [number, number][] = [[-1, -1], [1, -1], [1, 1], [-1, 1]]
    const put = (a: number, b: number, deep: number) => {
      // Tipped up a little, to the sky
      position.push(a * r, 1.02 + b * r * 0.97 + deep * 0.25, z + deep - b * r * 0.25)
      const l = Math.hypot(a * 0.25, 0.8, 0.9)
      normal.push((a * 0.25) / l, 0.8 / l, 0.9 / l)
      uv.push(0.5 + ((a + 1) / 2) * 0.5, v + ((b + 1) / 2) * 0.5)
      color.push(1, 1, 1)
    }
    ring.forEach((a, i) => {
      const b = ring[(i + 1) % 4]!
      put(0, 0, -0.03)
      put(a[0], a[1], 0.03)
      put(b[0], b[1], 0.03)
    })
  }
  const out = new BufferGeometry()
  for (const [name, of, n] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]] as const) out.setAttribute(name, new Float32BufferAttribute(of, n))
  return out
}

export const HERBS: Record<Herb, { picture: () => ReturnType<typeof paint>; levels: () => Levels }> = {
  grass: { picture: pictures.grass, levels: () => clump([6, 3, 2], 1.15, 1, 0.4) },
  sasa: { picture: pictures.sasa, levels: () => clump([6, 3, 2], 1.35, 1.05, 0.38) },
  fern: { picture: pictures.fern, levels: () => [fronds(11, 4, 0.68), fronds(7, 2, 0.8), fronds(5, 2, 0.95)] },
  pampas: { picture: pictures.pampas, levels: () => clump([5, 3, 2], 0.95, 1.1, 0.22) },
  cosmos: { picture: pictures.cosmos, levels: () => clump([4, 3, 2], 1, 1.1, 0.18) },
  flower: { picture: pictures.flower, levels: () => clump([5, 3, 2], 1.25, 1.05, 0.28) },
  sunflower: { picture: pictures.sunflower, levels: () => [sunflower(2), sunflower(1), sunflower(1)] },
}
