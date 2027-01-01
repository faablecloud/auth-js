import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import {
  AuthInteractionRequiredError,
  isAuthInteractionRequiredError
} from '../../src/lib/errors'
import { _post } from '../../src/lib/fetch'
import { loadCodeVerifier, saveCodeVerifier } from '../../src/lib/pkce_storage'
import type { SupportedStorage } from '../../src/lib/types'

// A post-login Action that redirects ("complete your profile") used to leave
// the emailed code with no way in: the grant is JSON and there was nowhere to
// go. The client now says how to come back, and follows the URL it gets.

const h = vi.hoisted(() => ({
  fakeWindow: {
    location: {
      href: 'https://app.example.com/login',
      origin: 'https://app.example.com',
      assign: vi.fn()
    },
    addEventListener: () => {},
    removeEventListener: () => {}
  } as any
}))
vi.mock('../../src/lib/globals', () => ({
  window: h.fakeWindow,
  document: {}
}))
vi.mock('../../src/lib/fetch', () => ({
  _post: vi.fn(),
  _get: vi.fn(async () => ({ data: null, error: null }))
}))
const mPost = _post as unknown as ReturnType<typeof vi.fn>

const VERIFIER_KEY = 'faable-auth-token-test-client-code-verifier'
const REDIRECT = 'https://app.example.com/cb'
const URL_ = 'https://tenant.auth.faable.link/oauth/interaction?ticket=t'
const LOGIN = { username: 'a@b.c', otp: '123456' }

const memoryStorage = (): SupportedStorage => {
  const store = new Map<string, string>()
  return {
    getItem: k => store.get(k) ?? null,
    setItem: (k, v) => void store.set(k, v),
    removeItem: k => void store.delete(k)
  }
}

const client = (storage: SupportedStorage, extra = {}) =>
  createClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: 'test-client',
    storage,
    storageKey: 'faable-auth-token',
    redirectUri: REDIRECT,
    ...extra
  } as any)

const refusal = (body: Record<string, unknown>) => ({
  data: body,
  error: body.error_description ?? body.error,
  status: 403,
  code: body.error_code
})
const paused = refusal({
  error: 'interaction_required',
  error_code: 'interaction_required',
  error_description: 'one more step',
  interaction_url: URL_
})

const sent = () => mPost.mock.calls.at(-1)![1] as Record<string, unknown>

beforeEach(() => {
  vi.stubGlobal('document', {})
  h.fakeWindow.location.assign.mockReset()
  mPost.mockReset()
})

describe('signInWithOtp and an Action that redirects', () => {
  it('says how to come back, with the verifier kept only if it is needed', async () => {
    mPost.mockResolvedValue(refusal({ error: 'Invalid or expired OTP' }))
    const storage = memoryStorage()
    // Another login in flight in this browser.
    await saveCodeVerifier(storage, VERIFIER_KEY, { verifier: 'other-login' })

    const { error } = await client(storage).signInWithOtp(LOGIN)

    expect(error?.message).toBe('Invalid or expired OTP')
    expect(sent().redirect_uri).toBe(REDIRECT)
    expect(sent().code_challenge_method).toBe('S256')
    expect(sent().code_challenge).toBeTruthy()
    expect((await loadCodeVerifier(storage, VERIFIER_KEY))?.verifier).toBe(
      'other-login'
    )
  })

  it('navigates to the URL and never resolves', async () => {
    mPost.mockResolvedValue(paused)
    const settled = vi.fn()
    void client(memoryStorage()).signInWithOtp(LOGIN).then(settled, settled)
    await vi.waitFor(() =>
      expect(h.fakeWindow.location.assign).toHaveBeenCalledWith(URL_)
    )
    await new Promise(r => setTimeout(r, 20))
    expect(settled).not.toHaveBeenCalled()
  })

  it('skipBrowserRedirect hands the URL over, ready to land', async () => {
    mPost.mockResolvedValue(paused)
    const storage = memoryStorage()
    const { data, error } = await client(storage).signInWithOtp({
      ...LOGIN,
      redirectTo: 'https://app.example.com/other',
      returnTo: '/deploy',
      appState: { from: 'cli' },
      skipBrowserRedirect: true
    })

    expect(h.fakeWindow.location.assign).not.toHaveBeenCalled()
    expect(data.session).toBeNull()
    expect(isAuthInteractionRequiredError(error)).toBe(true)
    expect((error as AuthInteractionRequiredError).url).toBe(URL_)
    expect(sent().redirect_uri).toBe('https://app.example.com/other')
    expect(await loadCodeVerifier(storage, VERIFIER_KEY)).toMatchObject({
      verifier: expect.any(String),
      redirectUri: 'https://app.example.com/other',
      returnTo: '/deploy',
      appState: { from: 'cli' }
    })
  })

  it('a server that gives no URL is the same error as before', async () => {
    mPost.mockResolvedValue(
      refusal({
        error: 'interaction_required',
        error_code: 'interaction_required',
        error_description: 'Action x requires an interactive login to continue'
      })
    )
    const storage = memoryStorage()
    const { error } = await client(storage).signInWithOtp(LOGIN)
    expect(error?.name).toBe('AuthApiError')
    expect(error?.code).toBe('interaction_required')
    expect(await loadCodeVerifier(storage, VERIFIER_KEY)).toBeNull()
    expect(h.fakeWindow.location.assign).not.toHaveBeenCalled()
  })

  it('outside a browser nothing new is sent', async () => {
    vi.stubGlobal('document', undefined)
    mPost.mockResolvedValue(refusal({ error: 'nope' }))
    await client(memoryStorage()).signInWithOtp(LOGIN)
    expect(sent()).not.toHaveProperty('code_challenge')
    expect(sent()).not.toHaveProperty('redirect_uri')
  })
})
