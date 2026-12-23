// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createClient } from '../../src/createClient'
import { _post } from '../../src/lib/fetch'
import {
  TRAP_FIELD_NAME,
  addTrapField,
  readTrapField
} from '../../src/lib/trap_field'
import type { SupportedStorage } from '../../src/lib/types'

// auth §672 F1: the hidden trap field goes as `hp` with signup and
// passwordless start; nothing is sent when the page has no field.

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

const form = () => {
  const f = document.createElement('form')
  f.innerHTML = '<input name="email" type="email">'
  document.body.appendChild(f)
  return f
}

const sentBodies = () =>
  mPost.mock.calls
    .filter(([url]) =>
      /\/(dbconnections\/signup|passwordless\/start)$/.test(String(url))
    )
    .map(([, body]) => body as Record<string, unknown>)

beforeEach(() => {
  mPost.mockClear()
  document.body.innerHTML = ''
})

afterEach(() => {
  document.body.innerHTML = ''
})

describe('trap field', () => {
  it('adds one hidden input, out of the tab order and of autofill', () => {
    const f = form()
    const a = addTrapField(f)
    const b = addTrapField(f)
    expect(a).toBe(b)
    expect(f.querySelectorAll(`input[name="${TRAP_FIELD_NAME}"]`)).toHaveLength(
      1
    )
    expect(a.tabIndex).toBe(-1)
    expect(a.autocomplete).toBe('off')
    expect(a.closest('[aria-hidden="true"]')).not.toBeNull()
  })

  it('reads a value, a form, or every trap field of the page', () => {
    expect(readTrapField('x')).toBe('x')
    expect(readTrapField()).toBeUndefined()
    const f = form()
    expect(readTrapField(f)).toBeUndefined()
    const input = addTrapField(f)
    expect(readTrapField(f)).toBe('')
    expect(readTrapField()).toBe('')
    addTrapField(form())
    input.value = 'https://spam.example'
    expect(readTrapField()).toBe('https://spam.example')
  })

  it('goes as hp with signup() and signInWithPasswordless()', async () => {
    addTrapField(form()).value = 'https://spam.example'
    const auth = client()
    await auth.signup({ email: 'laura@ejemplo.com' })
    await auth.signInWithPasswordless({
      email: 'laura@ejemplo.com',
      type: 'code'
    })
    const bodies = sentBodies()
    expect(bodies).toHaveLength(2)
    for (const body of bodies) expect(body.hp).toBe('https://spam.example')
  })

  it('an empty field goes as an empty hp', async () => {
    addTrapField(form())
    await client().signup({ email: 'laura@ejemplo.com' })
    expect(sentBodies()[0].hp).toBe('')
  })

  it('an explicit trap wins over the page', async () => {
    addTrapField(form()).value = 'filled'
    await client().signup({ email: 'laura@ejemplo.com', trap: '' })
    expect(sentBodies()[0].hp).toBe('')
  })

  it('is not sent without a trap field', async () => {
    form()
    const auth = client()
    await auth.signup({ email: 'laura@ejemplo.com' })
    await auth.signInWithPasswordless({
      email: 'laura@ejemplo.com',
      type: 'code'
    })
    for (const body of sentBodies()) expect(body).not.toHaveProperty('hp')
  })

  it('is exported for forms the page builds', async () => {
    const entry = await import('../../src/entry')
    expect(entry.addTrapField).toBe(addTrapField)
    expect(entry.readTrapField).toBe(readTrapField)
  })
})
