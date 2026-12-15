import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import {
  DEVICE_HEADER,
  DEVICE_STORAGE_KEY,
  _resetDeviceIdForTests,
  getDeviceId
} from '../../src/lib/device_id'
import { _post } from '../../src/lib/fetch'
import type { SupportedStorage } from '../../src/lib/types'

// auth §640: the sign-up protection follows the browser, and the cookie the
// server sets on its own host never travels on these cross-site calls. The
// id must ride on every call that signs someone in or up.

vi.mock('../../src/lib/fetch', () => ({
  _post: vi.fn(async () => ({ data: {}, error: null })),
  _get: vi.fn(async () => ({ data: null, error: null }))
}))

const mPost = _post as unknown as ReturnType<typeof vi.fn>

const memoryStorage = (): SupportedStorage & { map: Map<string, string> } => {
  const map = new Map<string, string>()
  return {
    map,
    getItem: k => map.get(k) ?? null,
    setItem: (k, v) => void map.set(k, v),
    removeItem: k => void map.delete(k)
  }
}

const g = globalThis as any
let local: ReturnType<typeof memoryStorage>

const client = () =>
  createClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: 'test-client',
    storage: memoryStorage(),
    autoRefreshToken: false as const
  })

const headersOfCall = (path: string) => {
  const call = mPost.mock.calls.find(c => String(c[0]).endsWith(path))
  expect(call, `no POST to ${path}`).toBeTruthy()
  return (call![2] ?? {}).headers ?? {}
}

describe('device id (§640)', () => {
  beforeEach(() => {
    mPost.mockClear()
    _resetDeviceIdForTests()
    local = memoryStorage()
    g.document = {}
    g.window = { location: { origin: 'https://app.example' } }
    g.localStorage = local
  })
  afterEach(() => {
    delete g.document
    delete g.window
    delete g.localStorage
  })

  it('is random base64url, persisted, and stable across calls', () => {
    const id = getDeviceId()
    expect(id).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(local.map.get(DEVICE_STORAGE_KEY)).toBe(id)
    expect(getDeviceId()).toBe(id)
  })

  it('keeps a stored id and replaces a malformed one', () => {
    local.map.set(DEVICE_STORAGE_KEY, 'abcdefghijklmnop_-12')
    expect(getDeviceId()).toBe('abcdefghijklmnop_-12')
    local.map.set(DEVICE_STORAGE_KEY, 'bad id')
    const fresh = getDeviceId()
    expect(fresh).not.toBe('bad id')
    expect(fresh).toMatch(/^[A-Za-z0-9_-]{22}$/)
  })

  it('is never sent from a server', () => {
    delete g.document
    expect(getDeviceId()).toBeUndefined()
  })

  it('rides on the emailed-code start and the code grant', async () => {
    const auth = client()
    const id = getDeviceId()
    await auth.signInWithPasswordless({ email: 'a@example.com', type: 'code' })
    expect(headersOfCall('/passwordless/start')[DEVICE_HEADER]).toBe(id)
    await auth.signInWithOtp({ username: 'a@example.com', otp: '123456' })
    expect(headersOfCall('/oauth/token')[DEVICE_HEADER]).toBe(id)
  })

  it('rides on signup and the password login', async () => {
    const auth = client()
    const id = getDeviceId()
    // signUp with a password signs in right after, and both then post the
    // returned form into the page; only the requests matter here.
    await auth
      .signUp({ email: 'a@example.com', password: 'x'.repeat(12) })
      .catch(() => undefined)
    expect(headersOfCall('/dbconnections/signup')[DEVICE_HEADER]).toBe(id)
    await auth
      .signInWithUsernamePassword({
        username: 'a@example.com',
        password: 'x'.repeat(12)
      })
      .catch(() => undefined)
    expect(headersOfCall('/usernamepassword/login')[DEVICE_HEADER]).toBe(id)
  })

  it('goes as `device` on the /authorize URL', () => {
    const auth = client()
    const url = new URL(auth.buildAuthorizeUrl({ redirectTo: 'https://a.b' }))
    expect(url.searchParams.get('device')).toBe(getDeviceId())
  })

  it('goes as `device` on a social login URL', async () => {
    const auth = client()
    const { data } = await auth.signInWithOauthConnection({
      connection: 'github',
      skipBrowserRedirect: true
    } as any)
    const url = new URL((data as any).url)
    expect(url.searchParams.get('device')).toBe(getDeviceId())
  })
})
