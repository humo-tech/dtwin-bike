// Over Web Bluetooth (Chrome): a smart trainer (the Fitness Machine Service: power, cadence and
// speed, and the slope it should ride), a power meter (the Cycling Power Service), and a heart
// rate monitor.
import { DEVICE_INFORMATION, reach, subscribe, type Characteristic, type Device } from './gatt'

const FTMS = 0x1826
const INDOOR_BIKE_DATA = 0x2ad2
const CONTROL_POINT = 0x2ad9
const CYCLING_POWER = 0x1818
const CYCLING_POWER_MEASUREMENT = 0x2a63

interface Bluetooth {
  requestDevice(options: { filters: { services: number[] }[]; optionalServices?: number[] }): Promise<Device>
}

export interface TrainerData {
  power?: number // W
  cadence?: number // rpm
  speed?: number // km/h
}

export const hasWebBluetooth = () => typeof navigator !== 'undefined' && 'bluetooth' in navigator

// FTMS Indoor Bike Data: a flags word, then only the fields it flags, in order
export function parseIndoorBikeData(view: DataView): TrainerData {
  const flags = view.getUint16(0, true)
  const out: TrainerData = {}
  let i = 2
  if (!(flags & 0x0001)) {
    out.speed = view.getUint16(i, true) / 100
    i += 2
  }
  if (flags & 0x0002) i += 2 // average speed
  if (flags & 0x0004) {
    out.cadence = view.getUint16(i, true) / 2
    i += 2
  }
  if (flags & 0x0008) i += 2 // average cadence
  if (flags & 0x0010) i += 3 // total distance
  if (flags & 0x0020) i += 2 // resistance level
  if (flags & 0x0040) out.power = view.getInt16(i, true)
  return out
}

export interface CrankTurns {
  /** Whole turns so far; wraps at 65536 */
  turns: number
  /** When the last one ended, in 1/1024 s; wraps too */
  at: number
}

// Cycling Power Measurement: flags and power, then only the fields it flags, in order
export function parseCyclingPower(view: DataView): { power: number; crank?: CrankTurns } {
  const flags = view.getUint16(0, true)
  const power = view.getInt16(2, true)
  if (!(flags & 0x20)) return { power }
  let i = 4
  if (flags & 0x01) i += 1 // pedal balance
  if (flags & 0x04) i += 2 // accumulated torque
  if (flags & 0x10) i += 6 // wheel turns
  return { power, crank: { turns: view.getUint16(i, true), at: view.getUint16(i + 2, true) } }
}

/** rpm between two readings; undefined if no turn ended between them */
export function cadenceBetween(a: CrankTurns, b: CrankTurns): number | undefined {
  const turns = (b.turns - a.turns) & 0xffff
  const ticks = (b.at - a.at) & 0xffff
  return turns && ticks ? (turns * 60 * 1024) / ticks : undefined
}

export class Trainer {
  name = ''
  /** Whether the trainer takes the slope, or only reports power */
  controllable = false
  onData?: (data: TrainerData) => void
  onDisconnect?: () => void
  /** Each time it tries to get through, from 0 */
  onTry?: (attempt: number) => void

  private device?: Device
  private control?: Characteristic
  private writing = false
  private pendingGrade?: number
  private sentGrade = Number.NaN

  async connect() {
    const bluetooth = (navigator as unknown as { bluetooth: Bluetooth }).bluetooth
    const device = await bluetooth.requestDevice({
      filters: [{ services: [FTMS] }],
      optionalServices: [DEVICE_INFORMATION],
    })
    this.device = device
    this.name = device.name ?? 'Trainer'
    await reach(device, async (server, at) => {
      at('機能の確認')
      const ftms = await server.getPrimaryService(FTMS)
      const data = await ftms.getCharacteristic(INDOOR_BIKE_DATA)
      const control = await ftms.getCharacteristic(CONTROL_POINT).catch((e: Error) => {
        // Some only report; any other failure is worth another try
        if (e.name !== 'NotFoundError') throw e
      })
      at('測定値の受信')
      data.oncharacteristicvaluechanged = () => this.onData?.(parseIndoorBikeData(data.value!))
      await subscribe(data)
      if (!control) return
      at('負荷の操作')
      // The control point answers by indication; it has to be on before anything is written
      await subscribe(control)
      await control.writeValueWithResponse(new Uint8Array([0x00])) // Request Control
      await control.writeValueWithResponse(new Uint8Array([0x07])) // Start or Resume
      this.control = control
      this.controllable = true
    }, this.onTry)
    device.addEventListener('gattserverdisconnected', () => this.onDisconnect?.())
  }

  /**
   * The slope to ride, in %. Writes go one at a time; while one is in flight only the latest
   * slope waits, and changes under 0.1% aren't sent at all.
   */
  setGrade(percent: number) {
    if (!this.control) return
    const rounded = Math.round(percent * 10) / 10
    if (rounded === this.sentGrade && this.pendingGrade === undefined) return
    this.pendingGrade = rounded
    if (!this.writing) void this.flush()
  }

  private async flush() {
    this.writing = true
    while (this.pendingGrade !== undefined && this.control) {
      const grade = this.pendingGrade
      this.pendingGrade = undefined
      if (grade === this.sentGrade) continue
      // Set Indoor Bike Simulation Parameters: wind (0.001 m/s), grade (0.01%),
      // rolling resistance (0.0001) and wind resistance coefficient (0.01 kg/m)
      const msg = new DataView(new ArrayBuffer(7))
      msg.setUint8(0, 0x11)
      msg.setInt16(1, 0, true)
      msg.setInt16(3, Math.round(grade * 100), true)
      msg.setUint8(5, 40) // Crr 0.004
      msg.setUint8(6, 20) // 0.5 · ρ · CdA ≈ 0.20 kg/m
      try {
        await this.control.writeValueWithResponse(msg)
        this.sentGrade = grade
      } catch {
        // A busy trainer drops a write now and then; the next slope change tries again
      }
    }
    this.writing = false
  }

  disconnect() {
    this.control = undefined
    this.device?.gatt?.disconnect()
  }
}

const COASTING_MS = 2500

/** Pedals, cranks or a hub that measure power, read only. */
export class PowerMeter {
  name = ''
  onData?: (data: { power: number; cadence?: number }) => void
  onDisconnect?: () => void
  /** Each time it tries to get through, from 0 */
  onTry?: (attempt: number) => void
  private device?: Device
  private crank?: CrankTurns
  private turnedAt = 0
  private cadence?: number

  async connect() {
    const bluetooth = (navigator as unknown as { bluetooth: Bluetooth }).bluetooth
    const device = await bluetooth.requestDevice({ filters: [{ services: [CYCLING_POWER] }], optionalServices: [DEVICE_INFORMATION] })
    this.device = device
    this.name = device.name ?? 'Power meter'
    await reach(device, async (server, at) => {
      at('機能の確認')
      const measurement = await (await server.getPrimaryService(CYCLING_POWER)).getCharacteristic(CYCLING_POWER_MEASUREMENT)
      at('測定値の受信')
      measurement.oncharacteristicvaluechanged = () => this.read(measurement.value!, performance.now())
      await subscribe(measurement)
    }, this.onTry)
    device.addEventListener('gattserverdisconnected', () => this.onDisconnect?.())
  }

  private read(view: DataView, now: number) {
    const { power, crank } = parseCyclingPower(view)
    if (crank) {
      const rpm = this.crank && cadenceBetween(this.crank, crank)
      if (rpm !== undefined) {
        // The first turn after a stop has the stop in it
        if (now - this.turnedAt < COASTING_MS) this.cadence = rpm
        this.turnedAt = now
      } else if (now - this.turnedAt > COASTING_MS) this.cadence = 0
      this.crank = crank
    }
    this.onData?.({ power, cadence: this.cadence })
  }

  disconnect() {
    this.device?.gatt?.disconnect()
  }
}

/** A heart rate strap, or a watch broadcasting its heart rate (Garmin watches can), read only. */
export class HeartRateMonitor {
  name = ''
  onData?: (bpm: number) => void
  onDisconnect?: () => void
  /** Each time it tries to get through, from 0 */
  onTry?: (attempt: number) => void
  private device?: Device

  async connect() {
    const bluetooth = (navigator as unknown as { bluetooth: Bluetooth }).bluetooth
    const device = await bluetooth.requestDevice({ filters: [{ services: [0x180d] }], optionalServices: [DEVICE_INFORMATION] })
    this.device = device
    this.name = device.name ?? 'Heart rate'
    await reach(device, async (server, at) => {
      at('機能の確認')
      const measurement = await (await server.getPrimaryService(0x180d)).getCharacteristic(0x2a37)
      at('測定値の受信')
      measurement.oncharacteristicvaluechanged = () => {
        const v = measurement.value!
        this.onData?.(v.getUint8(0) & 1 ? v.getUint16(1, true) : v.getUint8(1))
      }
      await subscribe(measurement)
    }, this.onTry)
    device.addEventListener('gattserverdisconnected', () => this.onDisconnect?.())
  }

  disconnect() {
    this.device?.gatt?.disconnect()
  }
}
