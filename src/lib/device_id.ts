import { isBrowser, supportsLocalStorage } from './helpers'

/**
 * A random id for this browser, sent to the auth server on the calls that
 * sign someone in or up (`X-Faable-Device`, and `device` on `/authorize`).
 *
 * Why: the server already marks each browser with a cookie on its own host,
 * but the calls an app makes with `fetch` (emailed code, password, signup)
 * are cross-site and that cookie never travels on them. Without this, the
 * tenant's sign-up protection cannot tell "a new account in the browser that
 * was just refused" from a stranger (auth §640).
 *
 * It is random, carries nothing about the person, lives in the app's own
 * `localStorage`, and the server keeps only its hash. Never sent from a
 * server: one id shared by every visitor of a server-side render would merge
 * them all into one browser.
 */
export const DEVICE_STORAGE_KEY = 'faable.device'
export const DEVICE_HEADER = 'X-Faable-Device'

const VALID = /^[A-Za-z0-9_-]{16,64}$/

let memory: string | undefined

const randomId = (): string | undefined => {
  const c = globalThis.crypto
  if (!c?.getRandomValues) return undefined
  const bytes = c.getRandomValues(new Uint8Array(16))
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** The id, created on first use; `undefined` outside a browser. */
export const getDeviceId = (): string | undefined => {
  if (!isBrowser()) return undefined
  if (supportsLocalStorage()) {
    try {
      const stored = globalThis.localStorage.getItem(DEVICE_STORAGE_KEY)
      if (stored && VALID.test(stored)) return stored
      const fresh = randomId()
      if (fresh) globalThis.localStorage.setItem(DEVICE_STORAGE_KEY, fresh)
      return fresh
    } catch {
      // Fall through to the in-memory id.
    }
  }
  memory ??= randomId()
  return memory
}

/** Headers to merge into a sign-in / sign-up request. */
export const deviceHeaders = (): Record<string, string> => {
  const id = getDeviceId()
  return id ? { [DEVICE_HEADER]: id } : {}
}

/** For tests only. */
export const _resetDeviceIdForTests = () => {
  memory = undefined
}
