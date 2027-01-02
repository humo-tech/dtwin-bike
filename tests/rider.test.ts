import { describe, expect, it } from 'vitest'
import { Vector3 } from 'three'
import { ARM, CRANK, FORE, LEG, SHANK, SIDES, THIGH, UPPER, bonesAt, facing, limbSkin, trunkSkin } from '../app/lib/rider'

const turns = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2)

describe('bonesAt', () => {
  it('keeps the feet on the pedals and the hands on the bar, with bones of one length', () => {
    for (const a of turns) for (const effort of [0, 1]) {
      const { legs, arms } = bonesAt(a, effort, effort)
      for (const { top, joint, end, pedal } of legs) {
        expect(top.distanceTo(joint)).toBeCloseTo(THIGH, 3)
        expect(joint.distanceTo(end)).toBeCloseTo(SHANK, 3)
        expect(Math.hypot(pedal.y - CRANK.y, pedal.z - CRANK.z)).toBeCloseTo(CRANK.long)
        expect(joint.z).toBeLessThan((top.z + end.z) / 2)
      }
      for (const { top, joint, end } of arms) {
        expect(top.distanceTo(joint)).toBeCloseTo(UPPER, 3)
        expect(joint.distanceTo(end)).toBeCloseTo(FORE, 3)
        expect(end.y).toBeCloseTo(0.995)
      }
    }
  })
  it('sinks the hip of the leg that pushes, more so when riding fast', () => {
    const dip = (effort: number) => { const [l, r] = bonesAt(Math.PI / 2, 0.5, effort).legs; return r!.top.y - l!.top.y }
    expect(dip(0)).toBeGreaterThan(0.001)
    expect(dip(1)).toBeGreaterThan(dip(0))
  })
  it('moves the blades against each other', () => {
    const { blades } = bonesAt(Math.PI / 2, 0.5, 0.5)
    expect(blades[0]).toBeGreaterThan(0)
    expect(blades[1]).toBeCloseTo(-blades[0]!)
  })
  it('pulls with the arm of the side whose leg comes up', () => {
    for (const [i, up] of [[0, -Math.PI / 2], [1, Math.PI / 2]] as const) {
      const [now, later, down] = [bonesAt(up, 0.5, 1), bonesAt(up + 0.1, 0.5, 1), bonesAt(up + Math.PI, 0.5, 1)]
      expect(later.legs[i]!.pedal.y).toBeGreaterThan(now.legs[i]!.pedal.y)
      expect(now.blades[i]).toBeLessThan(0)
      expect(now.arms[i]!.top.z).toBeGreaterThan(down.arms[i]!.top.z + 0.005)
      expect(now.arms[i]!.joint.z).toBeGreaterThan(down.arms[i]!.joint.z + 0.005)
    }
  })
})

describe('skins', () => {
  const at = (out: Float32Array, i: number) => new Vector3().fromArray(out, i * 3)
  it('lie round their bones at every turn of the crank', () => {
    const [leg, arm, trunk] = [limbSkin(LEG), limbSkin(ARM), trunkSkin()]
    for (const a of turns) {
      const now = bonesAt(a, 1, 1)
      for (const [skin, chains] of [[leg, now.legs], [arm, now.arms]] as const) for (const c of chains) {
        const out = new Float32Array(skin.rings * SIDES * 3)
        skin.place({ chain: c, side: c.side, push: 1, calf: 1 }, out)
        for (let i = 0; i < out.length / 3; i++) {
          const p = at(out, i)
          expect(Math.min(...[c.top, c.joint, c.end, c.top.clone().lerp(c.joint, 0.5), c.joint.clone().lerp(c.end, 0.5)].map((q) => q.distanceTo(p)))).toBeLessThan(0.19)
        }
      }
      const out = new Float32Array(trunk.rings * SIDES * 3)
      trunk.place(now, out)
      expect(out.every(Number.isFinite)).toBe(true)
    }
  })
  it('bulge at the calf behind, when it works', () => {
    const leg = limbSkin(LEG)
    const c = bonesAt(Math.PI, 1, 1).legs[0]!
    const back = (calf: number) => { const out = new Float32Array(leg.rings * SIDES * 3); leg.place({ chain: c, side: -1, calf }, out); return Math.max(...Array.from({ length: out.length / 3 }, (_, i) => at(out, i)).filter((p) => Math.abs(p.y - c.joint.y + 0.12) < 0.02).map((p) => p.z)) }
    expect(back(1)).toBeGreaterThan(back(0) + 0.002)
  })
  it('face outward', () => {
    const now = bonesAt(1, 1, 1)
    const check = (at: Float32Array, rings: number, flip: boolean) => {
      const n = new Float32Array(at.length)
      facing(at, rings, flip, n)
      let out = 0
      for (let i = 2; i < rings - 2; i++) {
        const middle = new Vector3()
        for (let k = 0; k < SIDES; k++) middle.add(new Vector3().fromArray(at, (i * SIDES + k) * 3))
        middle.divideScalar(SIDES)
        for (let k = 0; k < SIDES; k++) if (new Vector3().fromArray(at, (i * SIDES + k) * 3).sub(middle).dot(new Vector3().fromArray(n, (i * SIDES + k) * 3)) > 0) out++
      }
      expect(out / ((rings - 4) * SIDES)).toBeGreaterThan(0.95)
    }
    const trunk = trunkSkin()
    const at = new Float32Array(trunk.rings * SIDES * 3)
    trunk.place(now, at)
    check(at, trunk.rings, false)
    for (const [build, chains, left] of [[LEG, now.legs, true], [ARM, now.arms, false]] as const) chains.forEach((chain, i) => {
      const skin = limbSkin(build)
      const at = new Float32Array(skin.rings * SIDES * 3)
      skin.place({ chain, side: chain.side }, at)
      check(at, skin.rings, (i === 0) === left)
    })
  })
})
