// Getting through to a Bluetooth device. Chrome often fails just after connecting, and says no more
// than "GATT operation failed for unknown reason": a fresh connection a moment later mostly works

// Just the slice of the Web Bluetooth API used here (lib.dom doesn't type it)
export interface Characteristic extends EventTarget {
  value?: DataView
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

const WAITS_MS = [500, 1200, 2500]
/** Chrome itself never gives up on a device that doesn't answer */
const PATIENCE_MS = 12_000

export type Step = '接続' | '機能の確認' | '測定値の受信' | '負荷の操作'

const ADVICE = 'ほかのアプリ・サイクルコンピューター・時計とつながっていたら切り、クランクを数回まわして起こしてから、もう一度お試しください'

/** Says where it failed, and what to try */
export class GattError extends Error {
  constructor(readonly step: Step, override readonly cause: unknown) {
    const why = cause instanceof Error ? cause.message : String(cause)
    super((cause as Error)?.name === 'NotFoundError' ? `この機器には必要な機能がありません（${step}: ${why}）` : `「${step}」で失敗しました。${ADVICE}（${why}）`)
    this.name = 'GattError'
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
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      const work = async () => {
        const server = await gatt.connect()
        // Too late: nobody waits for it any more
        if (over) throw new Error('timed out')
        await setUp(server, (s) => (step = s))
        if (!gatt.connected) throw new Error('disconnected')
      }
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('応答がありません')), PATIENCE_MS)
      })
      return await Promise.race([work(), late])
    } catch (e) {
      over = true
      if (!shared) gatt.disconnect()
      const name = (e as Error)?.name
      if (attempt === WAITS_MS.length || name === 'NotFoundError' || name === 'SecurityError') throw new GattError(step, e)
      console.warn(`Bluetooth, attempt ${attempt + 1}: ${step}`, e)
      await new Promise((r) => setTimeout(r, WAITS_MS[attempt]))
    } finally {
      clearTimeout(timer)
    }
  }
}
