// @vitest-environment jsdom
import { MIN_TRACKED_MS } from '@faable/challenge'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import { collectClientEnv } from '../../src/lib/client_env'

// auth §672 F0: how the page was used, as counters, with client_env. What each
// one counts is tested where they live (`@faable/challenge`); here, that the
// client starts them and that they travel.

beforeEach(() => {
  vi.useFakeTimers()
})

afterEach(() => {
  vi.useRealTimers()
})

// One test: the counters start once per page.
describe('interaction counters', () => {
  it('start with the client and go with client_env, taps included, once they ran enough', async () => {
    expect((await collectClientEnv())?.ix).toBeUndefined()
    createClient({
      domain: 'https://tenant.auth.faable.link',
      clientId: 'c',
      autoRefreshToken: false as const
    })
    // Raised by a script: they do not count.
    for (const type of ['keydown', 'pointermove', 'touchstart'])
      document.body.dispatchEvent(new Event(type, { bubbles: true }))
    vi.advanceTimersByTime(MIN_TRACKED_MS - 1)
    expect((await collectClientEnv())?.ix).toBeUndefined()
    vi.advanceTimersByTime(1)
    expect((await collectClientEnv())?.ix).toEqual({
      f: 0,
      k: false,
      p: false,
      m: 0,
      t: 0
    })
  })

  it('sends the number of cores', async () => {
    expect((await collectClientEnv())?.hc).toBe(navigator.hardwareConcurrency)
  })
})
