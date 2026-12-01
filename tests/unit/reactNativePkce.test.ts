import { createHash, webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import { _get, _post } from '../../src/lib/fetch'
import { loadCodeVerifier } from '../../src/lib/pkce_storage'
import type { SupportedStorage } from '../../src/lib/types'

// auth §593: outside a browser the SDK asked for `response_type=token`
// (implicit), which a tenant enforcing OAuth 2.1 refuses, had no public way
// to finish a PKCE login, and initialize() threw in React Native (a `window`
// without `location`). These tests run the client the way React Native sees
// it: no `document`, a bare `window`, and no WebCrypto unless injected.

vi.mock('../../src/lib/fetch', () => ({
  _post: vi.fn(async () => ({ data: null, error: null })),
  _get: vi.fn(async () => ({ data: null, error: null }))
}))
const mPost = _post as unknown as ReturnType<typeof vi.fn>
const mGet = _get as unknown as ReturnType<typeof vi.fn>

const inMemoryStorage = (): SupportedStorage => {
  const store = new Map<string, string>()
  return {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: k => void store.delete(k)
  }
}

// What an app passes from expo-crypto; here backed by Node's WebCrypto.
const injected = {
  getRandomValues: <T extends Uint8Array | Uint32Array>(a: T): T =>
    webcrypto.getRandomValues(a),
  digest: (algorithm: 'SHA-256', data: Uint8Array) =>
    webcrypto.subtle.digest(algorithm, data)
}

const REDIRECT = 'myapp://callback'
const VERIFIER_KEY = 'faable-auth-token-test-client-code-verifier'

const makeClient = (storage: SupportedStorage, extra: object = {}) =>
  createClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: 'test-client',
    storage,
    storageKey: 'faable-auth-token',
    autoRefreshToken: false,
    ...extra
  } as any)

beforeEach(() => {
  // React Native: a global `window` with no `location`, no `document`, and
  // no WebCrypto (Hermes).
  vi.stubGlobal('window', {})
  vi.stubGlobal('crypto', undefined)
  mPost.mockReset()
  mGet.mockReset()
  mPost.mockResolvedValue({ data: null, error: null })
  mGet.mockResolvedValue({ data: null, error: null })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('React Native (auth §593)', () => {
  it('initialize() does not fail without window.location', async () => {
    const auth = makeClient(inMemoryStorage(), { crypto: injected })
    const { error } = await auth.initialize()
    expect(error).toBeNull()
    const { data } = await auth.getSession()
    expect(data.session).toBeNull()
  })

  it('with injected crypto, sign-in asks for a code with an S256 challenge', async () => {
    const storage = inMemoryStorage()
    const auth = makeClient(storage, { crypto: injected })

    const { data } = await auth.signIn({
      redirectTo: REDIRECT,
      skipBrowserRedirect: true
    })

    const url = new URL(data!.url!)
    expect(url.searchParams.get('response_type')).toBe('code')
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    const stored = await loadCodeVerifier(storage, VERIFIER_KEY)
    const expected = createHash('sha256')
      .update(stored!.verifier)
      .digest('base64url')
    expect(url.searchParams.get('code_challenge')).toBe(expected)
    expect(stored?.redirectUri).toBe(REDIRECT)
  })

  it('without any crypto it keeps the old implicit request', async () => {
    const auth = makeClient(inMemoryStorage())
    const { data } = await auth.signIn({
      redirectTo: REDIRECT,
      skipBrowserRedirect: true
    })
    const url = new URL(data!.url!)
    expect(url.searchParams.get('response_type')).toBe('token')
    expect(url.searchParams.has('code_challenge')).toBe(false)
  })

  it('exchangeCodeForSession(callbackUrl) trades the code and saves the session', async () => {
    const storage = inMemoryStorage()
    const auth = makeClient(storage, { crypto: injected })
    await auth.signIn({ redirectTo: REDIRECT, skipBrowserRedirect: true })
    const { verifier } = (await loadCodeVerifier(storage, VERIFIER_KEY))!

    mPost.mockImplementation(async (url: string) =>
      url.endsWith('/oauth/token')
        ? {
            data: {
              access_token: 'at',
              refresh_token: 'rt',
              token_type: 'Bearer',
              expires_in: 3600
            },
            error: null
          }
        : { data: null, error: null }
    )
    mGet.mockResolvedValue({
      data: { id: 'user_1', email: 'a@example.com' },
      error: null
    })
    const events: string[] = []
    auth.onAuthStateChange(event => {
      events.push(event)
    })

    const { data, error } = await auth.exchangeCodeForSession(
      `${REDIRECT}?code=the-code`
    )

    expect(error).toBeNull()
    expect(data.session?.access_token).toBe('at')
    expect(data.user?.id).toBe('user_1')
    const tokenCall = mPost.mock.calls.find(c =>
      String(c[0]).endsWith('/oauth/token')
    )
    expect(tokenCall?.[1]).toMatchObject({
      grant_type: 'authorization_code',
      code: 'the-code',
      code_verifier: verifier,
      redirect_uri: REDIRECT
    })
    expect(events).toContain('SIGNED_IN')
    expect((await auth.getSession()).data.session?.refresh_token).toBe('rt')
  })

  it('exchangeCodeForSession returns the error the tenant sent back', async () => {
    const auth = makeClient(inMemoryStorage(), { crypto: injected })
    const { data, error } = await auth.exchangeCodeForSession(
      `${REDIRECT}?error=access_denied&error_description=The+user+cancelled`
    )
    expect(data.session).toBeNull()
    expect(error?.message).toBe('The user cancelled')
    expect(mPost).not.toHaveBeenCalledWith(
      expect.stringMatching(/oauth\/token$/),
      expect.anything()
    )
  })

  it('stopAutoRefresh() is public and stops the refresh timer', async () => {
    const auth = makeClient(inMemoryStorage(), { crypto: injected })
    await auth.initialize()
    await auth.startAutoRefresh()
    expect((auth as any).autoRefreshTicker).not.toBeNull()
    await auth.stopAutoRefresh()
    expect((auth as any).autoRefreshTicker).toBeNull()
  })
})
