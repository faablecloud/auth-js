import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import { collectClientEnv } from '../../src/lib/client_env'
import { _post } from '../../src/lib/fetch'
import type { SupportedStorage } from '../../src/lib/types'

// auth §672 F0: the page's environment goes with signup and passwordless
// start, and never from a backend.

vi.mock('../../src/lib/fetch', () => ({
  _post: vi.fn(async () => ({
    data: { status: 'created', user_id: 'user_1' },
    error: null,
    status: 200
  })),
  _get: vi.fn(async () => ({ data: null, error: null }))
}))

const mPost = _post as unknown as ReturnType<typeof vi.fn>

const storage = (): SupportedStorage => {
  const m = new Map<string, string>()
  return {
    getItem: k => m.get(k) ?? null,
    setItem: (k, v) => void m.set(k, v),
    removeItem: k => void m.delete(k)
  }
}

const client = () =>
  createClient({
    domain: 'https://tenant.auth.faable.link',
    clientId: 'test-client',
    storage: storage(),
    autoRefreshToken: false as const
  })

const HEADLESS_UA =
  'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/131.0.0.0 Safari/537.36'

const fakePage = () => {
  vi.stubGlobal('window', { outerWidth: 0, outerHeight: 0 })
  vi.stubGlobal('document', {})
  vi.stubGlobal('navigator', {
    webdriver: true,
    userAgent: HEADLESS_UA,
    plugins: { length: 0 },
    languages: ['en-US']
  })
}

beforeEach(() => {
  mPost.mockClear()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('client_env', () => {
  it('is undefined outside a page, even with a global navigator (Node 21+)', async () => {
    vi.stubGlobal('navigator', { userAgent: 'Node.js/22' })
    expect(await collectClientEnv()).toBeUndefined()
  })

  it('reads the page: webdriver, UA, plugins, window size', async () => {
    fakePage()
    expect(await collectClientEnv()).toMatchObject({
      wd: true,
      ua: HEADLESS_UA,
      pl: 0,
      lang: 1,
      chrome: false,
      ow: 0,
      oh: 0
    })
  })

  it('goes with signup() and signInWithPasswordless() in a page', async () => {
    fakePage()
    const auth = client()
    await auth.signup({ email: 'laura@ejemplo.com' })
    await auth.signInWithPasswordless({
      email: 'laura@ejemplo.com',
      type: 'code'
    })
    const bodies = mPost.mock.calls
      .filter(([url]) =>
        /\/(dbconnections\/signup|passwordless\/start)$/.test(String(url))
      )
      .map(([, body]) => body as Record<string, unknown>)
    expect(bodies).toHaveLength(2)
    for (const body of bodies) {
      expect(body.client_env).toMatchObject({ wd: true, ua: HEADLESS_UA })
    }
  })

  it('is exported for clients that build their own requests (auth-ui)', async () => {
    const entry = await import('../../src/entry')
    expect(entry.collectClientEnv).toBe(collectClientEnv)
  })

  it('is not sent from a backend', async () => {
    const auth = client()
    await auth.signup({ email: 'laura@ejemplo.com' })
    const [, body] = mPost.mock.calls.find(([url]) =>
      String(url).endsWith('/dbconnections/signup')
    )!
    expect(body).not.toHaveProperty('client_env')
  })
})
