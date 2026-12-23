// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MIN_TRACKED_MS,
  __resetInteraction,
  collectClientEnv,
  trackInteraction
} from '../../src/lib/client_env'

// auth §672 F0: how the page was used, as counters, with client_env.

const fire = (type: string, target: EventTarget = document.body) =>
  target.dispatchEvent(new Event(type, { bubbles: true }))

beforeEach(() => {
  vi.useFakeTimers()
  document.body.innerHTML = '<input name="email">'
})

afterEach(() => {
  __resetInteraction()
  vi.useRealTimers()
})

describe('interaction counters', () => {
  it('counts focus and moves, and says whether a key or a paste happened', async () => {
    __resetInteraction(true)
    trackInteraction()
    const input = document.querySelector('input')!
    fire('focusin', input)
    fire('focusin', input)
    for (let i = 0; i < 30; i++) fire('pointermove')
    fire('touchmove')
    fire('keydown', input)
    vi.advanceTimersByTime(MIN_TRACKED_MS)
    const env = await collectClientEnv()
    expect(env?.ix).toEqual({ f: 2, k: true, p: false, m: 31 })
  })

  it('a filled-in-by-script form reads as no key, no paste, no moves', async () => {
    __resetInteraction(true)
    trackInteraction()
    const input = document.querySelector('input')!
    input.value = 'bot@example.com'
    fire('input', input)
    vi.advanceTimersByTime(MIN_TRACKED_MS)
    expect((await collectClientEnv())?.ix).toEqual({
      f: 0,
      k: false,
      p: false,
      m: 0
    })
  })

  it('events a script raises do not count', async () => {
    trackInteraction()
    fire('keydown')
    fire('paste')
    fire('pointermove')
    vi.advanceTimersByTime(MIN_TRACKED_MS)
    expect((await collectClientEnv())?.ix).toEqual({
      f: 0,
      k: false,
      p: false,
      m: 0
    })
  })

  it('counters younger than MIN_TRACKED_MS are not sent', async () => {
    trackInteraction()
    vi.advanceTimersByTime(MIN_TRACKED_MS - 1)
    expect((await collectClientEnv())?.ix).toBeUndefined()
  })

  it('sends the number of cores', async () => {
    expect((await collectClientEnv())?.hc).toBe(navigator.hardwareConcurrency)
  })

  it('the client starts them when it is created in a page', async () => {
    const { createClient } = await import('../../src/createClient')
    createClient({
      domain: 'https://tenant.auth.faable.link',
      clientId: 'c',
      autoRefreshToken: false as const
    })
    vi.advanceTimersByTime(MIN_TRACKED_MS)
    expect((await collectClientEnv())?.ix).toBeDefined()
  })
})
