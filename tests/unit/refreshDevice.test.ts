import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import { STORAGE_KEY } from '../../src/lib/constants'
import type { SupportedStorage } from '../../src/lib/types'

// A refresh carries the device id (`X-Faable-Device`), as sign-ins do: auth
// records it on the `token.issued` row, so a token can be tied to a device
// between two logins weeks apart (auth, 2026-12-21).

const h = vi.hoisted(() => {
  const loc = {
    href: 'https://app.example.com/area',
    origin: 'https://app.example.com',
    assign: (_url: string) => {}
  }
  return {
    loc,
    fakeWindow: {
      location: loc,
      history: { state: null, replaceState: () => {} },
      addEventListener: () => {},
      removeEventListener: () => {}
    }
  }
})

const net = vi.hoisted(() => ({
  calls: [] as { url: string; init: any }[],
  impl: async (_url: string, _init: any): Promise<any> => ({
    ok: true,
    status: 200,
    json: async () => ({})
  })
}))

vi.mock('../../src/lib/globals', () => ({
  window: h.fakeWindow,
  document: {},
  fetch: async (url: string, init: any) => {
    net.calls.push({ url, init })
    return net.impl(url, init)
  }
}))

// Outside a browser getDeviceId() is undefined by design (a server must never
// send one); what this test checks is that the refresh call passes it on.
vi.mock('../../src/lib/device_id', () => ({
  getDeviceId: () => 'dev_AAAAAAAAAAAAAAAAAAAA',
  deviceHeaders: () => ({ 'X-Faable-Device': 'dev_AAAAAAAAAAAAAAAAAAAA' })
}))

const CLIENT_ID = 'test-client'

const storageWithSession = () => {
  const store = new Map<string, string>()
  const storage: SupportedStorage = {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: k => void store.delete(k)
  }
  storage.setItem(
    `${STORAGE_KEY}-${CLIENT_ID}`,
    JSON.stringify({
      access_token: 'at_1',
      refresh_token: 'rt_1',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      expires_in: 3600,
      token_type: 'bearer',
      user: { sub: 'user_1' }
    })
  )
  return storage
}

const client = (storage: SupportedStorage) =>
  createClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: CLIENT_ID,
    storage,
    autoRefreshToken: false
  })

beforeEach(() => {
  vi.restoreAllMocks()
  net.calls.length = 0
})

describe('refreshSession()', () => {
  it('sends X-Faable-Device on POST /oauth/token', async () => {
    net.impl = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        access_token: 'at_2',
        refresh_token: 'rt_2',
        expires_in: 3600,
        token_type: 'bearer'
      })
    })
    await client(storageWithSession()).refreshSession()

    const call = net.calls.find(c => c.url.endsWith('/oauth/token'))
    expect(call).toBeDefined()
    expect(JSON.parse(call!.init.body)).toMatchObject({
      grant_type: 'refresh_token',
      refresh_token: 'rt_1'
    })
    const headers = call!.init.headers as Record<string, string>
    const device = Object.entries(headers).find(
      ([k]) => k.toLowerCase() === 'x-faable-device'
    )?.[1]
    expect(device).toBe('dev_AAAAAAAAAAAAAAAAAAAA')
  })
})
