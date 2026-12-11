// @vitest-environment jsdom
import React from 'react'
import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CALLBACK_INITIALIZE_TIMEOUT_MS,
  SessionContextProvider,
  useSessionContext
} from '../../../src/react/SessionContext'

const SESSION = { access_token: 'at', user: { sub: 'user_1' } }
const FAILED = Object.assign(new Error('Could not fetch user info'), {
  __isAuthError: true,
  name: 'AuthRetryableFetchError'
})

/** An auth client whose `initialize()` settles when the test says so. */
const fakeClient = () => {
  let finish!: (result: { error: unknown }) => void
  let fail!: (err: unknown) => void
  let session: unknown = null
  let listener: (event: string, session: unknown) => void = () => {}
  const pending = new Promise<{ error: unknown }>((resolve, reject) => {
    finish = resolve
    fail = reject
  })
  const client = {
    initialize: () => pending,
    getSession: async () => ({ data: { session }, error: null }),
    onAuthStateChange: (cb: typeof listener) => {
      listener = cb
      return { data: { subscription: { unsubscribe: () => {} } } }
    }
  }
  return {
    client: client as any,
    finish: (error: unknown, next: unknown = null) =>
      act(async () => {
        session = next
        finish({ error })
      }),
    fail: (err: unknown) => act(async () => fail(err)),
    emit: (event: string, next: unknown) =>
      act(async () => {
        session = next
        listener(event, next)
      })
  }
}

const mount = (client: any) => {
  let seen!: ReturnType<typeof useSessionContext>
  const Probe = () => {
    seen = useSessionContext()
    return null
  }
  const view = render(
    <SessionContextProvider faableauthClient={client}>
      <Probe />
    </SessionContextProvider>
  )
  return { state: () => seen, unmount: view.unmount }
}

const advance = (ms: number) =>
  act(async () => void (await vi.advanceTimersByTimeAsync(ms)))
const pastDeadline = () => advance(CALLBACK_INITIALIZE_TIMEOUT_MS)
const at = (path: string) => window.history.replaceState(null, '', path)

beforeEach(() => {
  vi.useFakeTimers()
  at('/?code=abc')
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('a callback that takes too long', () => {
  it('stops loading with callback_timeout at the deadline', async () => {
    const { state } = mount(fakeClient().client)
    await advance(CALLBACK_INITIALIZE_TIMEOUT_MS - 1)
    expect(state().isLoading).toBe(true)
    await advance(1)
    expect(state().isLoading).toBe(false)
    expect(state().error?.code).toBe('callback_timeout')
  })

  it('surfaces the real error when it fails late', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await pastDeadline()
    await auth.finish(FAILED)
    expect(state().error).toBe(FAILED)
  })

  it('surfaces a late rejection too', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await pastDeadline()
    await auth.fail(new Error('boom'))
    expect(state().error).toMatchObject({ message: 'boom', code: undefined })
  })

  it('takes the session when it succeeds late', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await pastDeadline()
    await auth.finish(null, SESSION)
    expect(state().error).toBeNull()
    expect(state().session).toBe(SESSION)
  })

  it('keeps a sign-in that arrived first, whatever the callback says', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await pastDeadline()
    await auth.emit('SIGNED_IN', SESSION)
    await auth.finish(FAILED, SESSION)
    expect(state().error).toBeNull()
    expect(state().session).toBe(SESSION)
  })

  it('drops the timeout when it ends with neither session nor error', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await pastDeadline()
    await auth.finish(null)
    expect(state()).toMatchObject({
      isLoading: false,
      session: null,
      error: null
    })
  })
})

describe('a callback that finishes in time', () => {
  it('signs in, and the deadline never fires', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await auth.finish(null, SESSION)
    expect(state().session).toBe(SESSION)
    await pastDeadline()
    expect(state().error).toBeNull()
  })

  it('surfaces its error', async () => {
    const auth = fakeClient()
    const { state } = mount(auth.client)
    await auth.finish(FAILED)
    expect(state().error).toBe(FAILED)
    await pastDeadline()
    expect(state().error).toBe(FAILED)
  })
})

it('a page load without a code has no deadline', async () => {
  at('/')
  const { state } = mount(fakeClient().client)
  await pastDeadline()
  expect(state().isLoading).toBe(true)
})

it('leaves no timer behind when unmounted', async () => {
  const { unmount } = mount(fakeClient().client)
  unmount()
  expect(vi.getTimerCount()).toBe(0)
})

describe('a hook without its provider', () => {
  it('says so instead of loading forever', () => {
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const Lost = () => <>{String(useSessionContext().isLoading)}</>
    expect(() => render(<Lost />)).toThrow(/SessionContextProvider/)
    quiet.mockRestore()
  })
})
