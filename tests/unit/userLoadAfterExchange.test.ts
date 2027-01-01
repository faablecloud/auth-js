import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FaableAuthClient } from '../../src/FaableAuthClient'
import { saveCodeVerifier } from '../../src/lib/pkce_storage'
import type { SupportedStorage } from '../../src/lib/types'

// The code is exchanged and then `/me` fails. The code is spent and the token
// is good, so this is the one failure worth retrying — and when it is final,
// it must leave like any other failed callback: an AuthError and a clean URL
// (2026-12-10: a phone lost its sign-in here, with `?code=` still in the URL).
type Reply = { status: number; body?: unknown } | 'network' | 'hang'

const h = vi.hoisted(() => {
  const loc = { href: '', origin: 'https://app.example.com' }
  return {
    loc,
    fetch: null as unknown as ReturnType<typeof import('vitest').vi.fn>,
    fakeWindow: {
      location: loc,
      history: {
        state: null,
        replaceState: (_s: unknown, _t: string, url: string) => {
          loc.href = url
        }
      },
      addEventListener: () => {},
      removeEventListener: () => {}
    }
  }
})
vi.mock('../../src/lib/globals', () => ({
  window: h.fakeWindow,
  document: {},
  fetch: (...args: unknown[]) => h.fetch(...args)
}))

const inMemoryStorage = (): SupportedStorage => {
  const store = new Map<string, string>()
  return {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: k => void store.delete(k)
  }
}

const TOKENS = {
  access_token: 'at',
  refresh_token: 'rt',
  expires_in: 3600,
  token_type: 'bearer'
}
const USER = { sub: 'user_1', email: 'a@example.com' }
const OK: Reply = { status: 200, body: USER }

const response = (status: number, body: unknown) => ({
  ok: status < 300,
  status,
  headers: { get: () => 'application/json' },
  json: async () => body
})

/** `/me` answers with each reply in turn; the last one repeats. */
const server = (...replies: Reply[]) => {
  const times: number[] = []
  h.fetch = vi.fn((url: string, init: RequestInit = {}) => {
    if (url.endsWith('/oauth/token')) {
      return Promise.resolve(response(200, TOKENS))
    }
    if (!url.endsWith('/me')) return Promise.resolve(response(204, {}))
    times.push(Date.now())
    const reply = replies[Math.min(times.length, replies.length) - 1]
    if (reply === 'network') {
      return Promise.reject(new TypeError('Failed to fetch'))
    }
    if (reply === 'hang') {
      return new Promise((_, reject) => {
        init.signal?.addEventListener('abort', () =>
          reject(new Error('aborted'))
        )
      })
    }
    return Promise.resolve(response(reply.status, reply.body))
  })
  return times
}

const client = async () => {
  const storage = inMemoryStorage()
  await saveCodeVerifier(storage, 'faableauth-test-client-code-verifier', {
    verifier: 'verifier_abc',
    sentState: true
  })
  return new FaableAuthClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: 'test-client',
    storage,
    autoRefreshToken: false,
    flowType: 'pkce'
  })
}

const signIn = async () => {
  h.loc.href = 'https://app.example.com/area?code=abc'
  const auth = await client()
  const done = auth.initialize()
  await vi.advanceTimersByTimeAsync(60_000)
  const { error } = await done
  const { data } = await auth.getSession()
  return { error, session: data.session, url: h.loc.href }
}

// The PKCE challenge is a real SHA-256, which the fake clock does not drive:
// moving it before the grant leaves would run no retry at all.
const grantSent = () =>
  vi.waitFor(() =>
    expect(
      h.fetch.mock.calls.some(([url]) => String(url).endsWith('/oauth/token'))
    ).toBe(true)
  )

const CLEAN = 'https://app.example.com/area'

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('document', {})
  vi.stubGlobal('window', h.fakeWindow)
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('reading the user after the code exchange', () => {
  it.each<[string, Reply[]]>([
    ['a network failure', ['network', OK]],
    ['a 503', [{ status: 503, body: { message: 'down' } }, OK]],
    ['two failures in a row', ['network', 'network', OK]],
    ['a request that hangs', ['hang', OK]]
  ])('signs in after %s', async (_label, replies) => {
    const calls = server(...replies)
    const { error, session, url } = await signIn()

    expect(error).toBeNull()
    expect(session?.user).toEqual(USER)
    expect(url).toBe(CLEAN)
    expect(calls).toHaveLength(replies.length)
  })

  it.each<[string, Reply]>([
    ['the network never works', 'network'],
    ['the server stays down', { status: 503, body: { message: 'down' } }],
    ['every request hangs', 'hang']
  ])('gives up after three attempts when %s', async (_label, reply) => {
    const calls = server(reply)
    const { error, session, url } = await signIn()

    expect(calls).toHaveLength(3)
    expect(error?.name).toBe('AuthRetryableFetchError')
    expect(session).toBeNull()
    expect(url).toBe(CLEAN)
  })

  it('waits ten seconds for each attempt', async () => {
    const calls = server('hang')
    await signIn()
    expect(calls[1] - calls[0]).toBe(10_200)
    expect(calls[2] - calls[1]).toBe(10_400)
  })

  it('a denial is final, and says why', async () => {
    const calls = server({
      status: 403,
      body: { message: 'Suspended', error_code: 'user_suspended' }
    })
    const { error, session, url } = await signIn()

    expect(calls).toHaveLength(1)
    expect(error).toMatchObject({
      name: 'AuthApiError',
      status: 403,
      code: 'user_suspended',
      message: 'Suspended'
    })
    expect(session).toBeNull()
    expect(url).toBe(CLEAN)
  })

  it('reports a stall at the stage it is really in', async () => {
    server('hang')
    await signIn()
    const reports = h.fetch.mock.calls
      .filter(([url]) => String(url).endsWith('/sdk/report'))
      .map(([, init]) => JSON.parse((init as RequestInit).body as string))
    expect(reports[0]).toMatchObject({
      event: 'callback_stalled',
      stage: 'user_loading'
    })
  })

  it('a one-time code gets the same retries', async () => {
    const calls = server('network', OK)
    h.loc.href = 'https://app.example.com/login'
    const auth = await client()
    const done = auth.signInWithOtp({ username: 'a@example.com', otp: '123' })
    await grantSent()
    await vi.advanceTimersByTimeAsync(60_000)
    const { data, error } = await done

    expect(error).toBeNull()
    expect(data.session?.user).toEqual(USER)
    expect(calls).toHaveLength(2)
  })

  it('a one-time code that cannot load its user returns an AuthError', async () => {
    server('network')
    h.loc.href = 'https://app.example.com/login'
    const auth = await client()
    const done = auth.signInWithOtp({ username: 'a@example.com', otp: '123' })
    await grantSent()
    await vi.advanceTimersByTimeAsync(60_000)
    const { data, error } = await done

    expect(data.session).toBeNull()
    expect(error?.name).toBe('AuthRetryableFetchError')
  })
})
