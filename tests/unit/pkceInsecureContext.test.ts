import { webcrypto } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import {
  AuthPKCEInsecureContextError,
  isAuthPKCEInsecureContextError
} from '../../src/lib/errors'
import { _post } from '../../src/lib/fetch'
import {
  generatePKCEChallenge,
  getCodeChallengeAndMethod
} from '../../src/lib/helpers'
import { loadCodeVerifier, saveCodeVerifier } from '../../src/lib/pkce_storage'
import type { SupportedStorage } from '../../src/lib/types'

// A page served over HTTP (backlog §600): the browser has
// `crypto.getRandomValues` but no `crypto.subtle`. auth-js used to fall back
// to a `plain` challenge, which Faable Auth refuses at `/authorize` («Only
// S256 method is supported»), so the login died without saying why
// (admin.faable.com, 02-12). Now it fails before storing or navigating, with
// `pkce_requires_secure_context`.

const h = vi.hoisted(() => {
  const fakeWindow: any = {
    location: {
      href: 'http://app.example.com/',
      origin: 'http://app.example.com',
      assign: () => {}
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  }
  return { fakeWindow }
})
vi.mock('../../src/lib/globals', () => ({
  window: h.fakeWindow,
  document: {}
}))

vi.mock('../../src/lib/fetch', () => ({
  _post: vi.fn(),
  _get: vi.fn(async () => ({ data: null, error: null }))
}))
const mPost = _post as unknown as ReturnType<typeof vi.fn>

const inMemoryStorage = (): SupportedStorage => {
  const store = new Map<string, string>()
  return {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: k => void store.delete(k)
  }
}

const KEY = 'faable-auth-token-test-client-code-verifier'

const makeClient = (storage: SupportedStorage) =>
  createClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: 'test-client',
    storage,
    storageKey: 'faable-auth-token',
    autoRefreshToken: false,
    redirectUri: 'http://app.example.com/cb'
  } as any)

const insecureCrypto = {
  getRandomValues: <T extends Uint8Array | Uint32Array>(a: T) =>
    webcrypto.getRandomValues(a)
}

let assign: ReturnType<typeof vi.fn>

beforeEach(() => {
  vi.stubGlobal('document', {})
  vi.stubGlobal('window', h.fakeWindow)
  vi.stubGlobal('crypto', insecureCrypto)
  assign = vi.fn()
  h.fakeWindow.location = {
    href: 'http://app.example.com/',
    origin: 'http://app.example.com',
    assign
  }
  mPost.mockReset()
  mPost.mockResolvedValue({ data: null, error: 'nope', status: 400 })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('PKCE without WebCrypto (an insecure context)', () => {
  it('generatePKCEChallenge throws instead of returning the verifier as a plain challenge', async () => {
    await expect(generatePKCEChallenge('v'.repeat(56))).rejects.toBeInstanceOf(
      AuthPKCEInsecureContextError
    )
  })

  it('getCodeChallengeAndMethod throws and leaves the verifier of a login in flight alone', async () => {
    const storage = inMemoryStorage()
    await saveCodeVerifier(storage, KEY, { verifier: 'in-flight' })

    const err = await getCodeChallengeAndMethod(
      storage,
      'faable-auth-token-test-client'
    ).catch(e => e)

    expect(isAuthPKCEInsecureContextError(err)).toBe(true)
    expect(err.code).toBe('pkce_requires_secure_context')
    expect((await loadCodeVerifier(storage, KEY))?.verifier).toBe('in-flight')
  })

  it('signInWithOauthConnection returns the error and does not navigate', async () => {
    const storage = inMemoryStorage()
    const auth = makeClient(storage)

    const { data, error } = await auth.signInWithOauthConnection({
      connection: 'google'
    })

    expect(data.url).toBeNull()
    expect(error?.code).toBe('pkce_requires_secure_context')
    expect(assign).not.toHaveBeenCalled()
    expect(await loadCodeVerifier(storage, KEY)).toBeFalsy()
  })

  it('getTokenSilently reports the PKCE error, not login_required', async () => {
    const auth = makeClient(inMemoryStorage())

    const { error } = await auth.getTokenSilently()

    expect(error?.code).toBe('pkce_requires_secure_context')
    expect(assign).not.toHaveBeenCalled()
  })

  it('the password login keeps the token response: no PKCE asked, nothing stored', async () => {
    const storage = inMemoryStorage()
    const auth = makeClient(storage)

    await auth.signInWithUsernamePassword({ username: 'a@b.c', password: 'x' })

    const body = mPost.mock.calls.find(c =>
      String(c[0]).endsWith('/usernamepassword/login')
    )?.[1] as Record<string, unknown>
    expect(body.response_type).toBeUndefined()
    expect(body.code_challenge).toBeUndefined()
    expect(body.code_challenge_method).toBeUndefined()
    expect(await loadCodeVerifier(storage, KEY)).toBeFalsy()
  })

  it('with WebCrypto, the challenge is S256 and differs from the verifier', async () => {
    vi.stubGlobal('crypto', webcrypto)
    const storage = inMemoryStorage()

    const [challenge, method] = await getCodeChallengeAndMethod(
      storage,
      'faable-auth-token-test-client'
    )

    expect(method).toBe('S256')
    expect(challenge).not.toBe((await loadCodeVerifier(storage, KEY))?.verifier)
  })
})
