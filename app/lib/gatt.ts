// Getting through to a Bluetooth device. On a Mac, Chrome has one message for whatever goes wrong,
// "GATT operation failed for unknown reason": a device that's busy, or asleep, or wants pairing first

// Just the slice of the Web Bluetooth API used here (lib.dom doesn't type it)
export interface Characteristic extends EventTarget {
  value?: DataView
  properties?: { notify: boolean; indicate: boolean; broadcast: boolean }
  readValue(): Promise<DataView>
  oncharacteristicvaluechanged: (() => void) | null
  startNotifications(): Promise<Characteristic>
  writeValueWithResponse(value: BufferSource): Promise<void>
}
export interface Service {
  getCharacteristic(uuid: number): Promise<Characteristic>
}
export interface Server {
  getPrimaryService(uuid: number): Promise<Service>
}
export interface Device extends EventTarget {
  name?: string
  gatt?: {
    connected: boolean
    connect(): Promise<Server>
    disconnect(): void
  }
}

const WAITS_MS = [800, 2000]
/** Between tries on the same line. Cutting it would call off a pairing that's being asked about */
const ASK_AGAIN_MS = [300, 1000, 3000, 5000]
/** Chrome itself never gives up on a device that doesn't answer */
const PATIENCE_MS = 25_000
/** Maker, model and firmware, which a page may read if it has asked for the service */
export const DEVICE_INFORMATION = 0x180a
const ABOUT = [0x2a29, 0x2a24, 0x2a26]

export type Step = '接続' | '機能の確認' | '測定値の受信' | '負荷の操作'

const ADVICE = 'ほかのアプリ・サイクルコンピューター・時計とつながっていたら切り、クランクを数回まわして起こしてから、もう一度お試しください'
const PAIRING = '。ペアリングの確認が出たら許可してください。パソコンの Bluetooth 設定にこの機器が残っていれば、登録を削除すると直ることがあります'
/** Garmin's Rally 110/210 pedals take only secure pairing until told otherwise, and only in pairing mode. Else they
 * refuse the readings and hang up, of which Chrome says no more than of anything else. Menus are the English manual's */
const RALLY = 'Rally ペダルは、先に安全なペアリングが必要です。クランクをまわして起こし、Garmin Connect アプリの Garmin デバイス → Rally → ペアリングモード（Pairing Mode）で有効にして、LED が赤紫に点滅したら、もう一度接続し、パソコンに出る確認を許可してください。それでもだめなら、同じ画面の接続タイプ（Connection Type）で「オープン接続を許可」（Allow Open Connections）にすると、ペアリングなしでつながります'

/** Says where it failed, and what to try */
export class GattError extends Error {
  constructor(readonly step: Step, override readonly cause: unknown, about = '') {
    const why = cause instanceof Error ? cause.message : String(cause)
    const advice = step !== '測定値の受信' ? ADVICE : /rally/i.test(about) ? RALLY : ADVICE + PAIRING
    super((cause as Error)?.name === 'NotFoundError' ? `この機器には必要な機能がありません（${step}: ${why}）` : `「${step}」で失敗しました。${advice}（${[why, about].filter(Boolean).join(' / ')}）`)
    this.name = 'GattError'
  }
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** Turns the readings on, asking again for a while if the device won't yet */
export async function subscribe(c: Characteristic) {
  for (const wait of ASK_AGAIN_MS) {
    try {
      return await c.startNotifications()
    } catch (e) {
      // The line is gone, or it can't be done at all
      if (['NetworkError', 'SecurityError', 'InvalidStateError'].includes((e as Error).name)) throw e
      console.warn('Bluetooth: no readings yet', c.properties, e)
      await pause(wait)
    }
  }
  return c.startNotifications()
}

/** What the device says it is, for a report of what went wrong */
async function describe(server: Server): Promise<string> {
  try {
    const service = await server.getPrimaryService(DEVICE_INFORMATION)
    const said: string[] = []
    for (const id of ABOUT) {
      const v = await service.getCharacteristic(id).then((c) => c.readValue()).catch(() => undefined)
      if (v) said.push(new TextDecoder().decode(v).replace(/\0/g, '').trim())
    }
    return said.filter(Boolean).join(' ')
  } catch {
    return ''
  }
}

/** Connects and sets up, over again if need be. `setUp` says which step it's at as it goes */
export async function reach(device: Device, setUp: (server: Server, at: (step: Step) => void) => Promise<void>, onTry?: (attempt: number) => void) {
  const gatt = device.gatt!
  // A trainer may be our power meter too: then the line is in use, and not ours to cut
  const shared = gatt.connected
  for (let attempt = 0; ; attempt++) {
    onTry?.(attempt)
    let step: Step = '接続'
    let over = false
    let line: Server | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const work = async () => {
        const server = await gatt.connect()
        // Too late: nobody waits for it any more
        if (over) throw new Error('timed out')
        line = server
        await setUp(server, (s) => (step = s))
        if (!gatt.connected) throw new Error('disconnected')
      }
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('応答がありません')), PATIENCE_MS)
      })
      return await Promise.race([work(), late])
    } catch (e) {
      over = true
      const name = (e as Error)?.name
      const last = attempt === WAITS_MS.length || name === 'NotFoundError' || name === 'SecurityError'
      const about = last && line && gatt.connected ? await Promise.race([describe(line), pause(2000).then(() => '')]) : ''
      if (!shared) gatt.disconnect()
      if (last) throw new GattError(step, e, [device.name, about].filter(Boolean).join(' '))
      console.warn(`Bluetooth, attempt ${attempt + 1}: ${step}`, e)
      await pause(WAITS_MS[attempt]!)
    } finally {
      clearTimeout(timer)
    }
  }
}
