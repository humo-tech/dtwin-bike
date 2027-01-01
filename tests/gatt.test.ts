import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { GattError, reach, subscribe, type Characteristic, type Device, type Server } from '../app/lib/gatt'

const UNKNOWN = Object.assign(new Error('GATT operation failed for unknown reason.'), { name: 'NotSupportedError' })
function device(connected = false) {
  const gatt = { connected, connects: 0, cuts: 0, connect: async () => ((gatt.connected = true), gatt.connects++, {} as Server), disconnect: () => ((gatt.connected = false), void gatt.cuts++) }
  return { d: { gatt } as unknown as Device, gatt }
}
beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => void vi.useRealTimers())

it('tries again on a fresh connection', async () => {
  const { d, gatt } = device()
  let fails = 1
  const tries: number[] = []
  const done = reach(d, async () => {
    if (fails-- > 0) throw UNKNOWN
  }, (n) => tries.push(n))
  await vi.runAllTimersAsync()
  await done
  expect(tries).toEqual([0, 1])
  expect(gatt).toMatchObject({ connects: 2, cuts: 1, connected: true })
})

it('says which step failed in the end, and why', async () => {
  const { d, gatt } = device()
  const done = reach(d, async (_, at) => {
    at('測定値の受信')
    throw UNKNOWN
  }).catch((e) => e)
  await vi.runAllTimersAsync()
  const e = await done
  expect(e).toBeInstanceOf(GattError)
  expect(e.step).toBe('測定値の受信')
  expect(e.message).toContain('unknown reason')
  expect(gatt.connects).toBe(3)
})

it('gives up at once on a device without the service, and does not pass for a closed chooser', async () => {
  const { d, gatt } = device()
  const e = await reach(d, async () => {
    throw Object.assign(new Error('No Services matching UUID'), { name: 'NotFoundError' })
  }).catch((e) => e)
  expect(gatt.connects).toBe(1)
  expect(e.name).toBe('GattError')
})

it('does not wait for ever', async () => {
  const { d } = device()
  d.gatt!.connect = () => new Promise(() => {})
  const done = reach(d, async () => {}).catch((e) => e)
  await vi.runAllTimersAsync()
  expect((await done).step).toBe('接続')
})

it('leaves a line alone that something else of ours is using', async () => {
  const { d, gatt } = device(true)
  const done = reach(d, async () => {
    throw UNKNOWN
  }).catch((e) => e)
  await vi.runAllTimersAsync()
  await done
  expect(gatt.cuts).toBe(0)
})

it('waits for a device that wants pairing without cutting the line', async () => {
  const { d, gatt } = device()
  let refusals = 4
  const c = { startNotifications: async () => {
    if (refusals-- > 0) throw UNKNOWN
  } } as unknown as Characteristic
  const done = reach(d, async () => void (await subscribe(c)))
  await vi.runAllTimersAsync()
  await done
  expect(gatt).toMatchObject({ connects: 1, cuts: 0 })
})

it('does not ask again once the line is gone', async () => {
  let asked = 0
  const c = { startNotifications: async () => {
    asked++
    throw Object.assign(new Error('gone'), { name: 'NetworkError' })
  } } as unknown as Characteristic
  await expect(subscribe(c)).rejects.toThrow('gone')
  expect(asked).toBe(1)
})

it('tells owners of Rally pedals about their setting, when the readings are refused', () => {
  const refused = new GattError('測定値の受信', UNKNOWN, 'Rallyx10').message
  expect(refused).toMatch(/Pairing Mode.*Allow Open Connections/)
  expect(refused).not.toContain('登録を削除')
  expect(new GattError('接続', UNKNOWN, 'Rallyx10').message).not.toContain('Open')
  expect(new GattError('測定値の受信', UNKNOWN, 'Other').message).not.toContain('Open')
})
