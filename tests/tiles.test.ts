import { afterEach, expect, it, vi } from 'vitest'
import { ask } from '../app/lib/tiles'

afterEach(() => vi.unstubAllGlobals())

it('asks again when an answer breaks off half way', async () => {
  const broken = { ok: true, status: 200, arrayBuffer: () => Promise.reject(new Error('timed out')) }
  const fetch = vi.fn().mockResolvedValueOnce(broken).mockResolvedValueOnce(new Response('whole'))
  vi.stubGlobal('fetch', fetch)
  expect(new TextDecoder().decode((await ask('x')).data)).toBe('whole')
  expect(fetch).toHaveBeenCalledTimes(2)
})
it('takes a refusal for an answer, and gives up after the second silence', async () => {
  const fetch = vi.fn().mockResolvedValueOnce(new Response('', { status: 404 }))
  vi.stubGlobal('fetch', fetch)
  expect((await ask('x')).status).toBe(404)
  expect(fetch).toHaveBeenCalledTimes(1)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('timed out')))
  await expect(ask('x')).rejects.toThrow('応答がありません')
})
