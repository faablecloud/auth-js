/**
 * What the page reads of its own browser, sent as `client_env` with
 * `/dbconnections/signup` and `/passwordless/start` (auth arch §672, F0).
 * Faable Auth turns it into automation signals for its bot-protection risk
 * score — today only RECORDED, never a reason to reject a signup.
 *
 * ⚠️ The same `ClientEnv` as the Faable Challenge widget
 * (`challenge-js/src/env.ts`) and the same reading on the server
 * (`challenge/src/risk/automation.ts`, copied in auth
 * `services/signup_protection/automation.ts`): change one, change all.
 *
 * Nothing here identifies a person: no canvas, no fonts, no audio — only
 * what says "this browser is driven by a program", the number of CPU cores
 * (measured against the proof of work's speed) and how the page was used,
 * as counters (`ix`, below). It never throws and never waits more than a few
 * milliseconds.
 *
 * Exported for clients that build these requests themselves (the hosted login
 * screens, auth-ui): send it as `client_env` in the body.
 */
export type ClientEnv = {
  wd?: boolean
  ua?: string
  brands?: string[]
  mobile?: boolean
  pl?: number
  lang?: number
  chrome?: boolean
  ow?: number
  oh?: number
  np?: string
  pq?: string
  /** navigator.hardwareConcurrency */
  hc?: number
  /** How the page was used before the send: see {@link trackInteraction}. */
  ix?: Interaction
}

/**
 * Counters only, never what was typed nor where: focus events on fields
 * (`f`), whether a key was pressed (`k`) or something pasted (`p`), and how
 * many pointer or touch moves there were (`m`; a script's click() makes one
 * or two, a person dozens). Only events the browser itself raised count.
 */
export type Interaction = { f: number; k: boolean; p: boolean; m: number }

const MAX_COUNT = 999
/** Counters from less than this are not sent: a client created at the moment
 * of the send would say «no interaction» of a person who did interact. */
export const MIN_TRACKED_MS = 2_000

let tracking: { since: number; ix: Interaction } | null = null
// Tests only: jsdom cannot raise a trusted event.
let acceptUntrusted = false

/**
 * Starts counting how the page is used (once per page). The client calls it
 * when it is created in a browser; the counters go with the next signup or
 * passwordless start as `client_env.ix`.
 */
export const trackInteraction = (): void => {
  if (tracking || !inPage() || typeof document.addEventListener !== 'function')
    return
  const ix: Interaction = { f: 0, k: false, p: false, m: 0 }
  tracking = { since: Date.now(), ix }
  const on = (type: string, fn: () => void) =>
    document.addEventListener(
      type,
      ev => {
        if (ev.isTrusted !== false || acceptUntrusted) fn()
      },
      { capture: true, passive: true }
    )
  on('focusin', () => (ix.f = Math.min(ix.f + 1, MAX_COUNT)))
  on('keydown', () => (ix.k = true))
  on('paste', () => (ix.p = true))
  const move = () => (ix.m = Math.min(ix.m + 1, MAX_COUNT))
  on('pointermove', move)
  on('touchmove', move)
}

/** The counters so far, or `undefined` when they did not run long enough. */
const readInteraction = (): Interaction | undefined =>
  tracking && Date.now() - tracking.since >= MIN_TRACKED_MS
    ? { ...tracking.ix }
    : undefined

/** For tests: forget the counters (the listeners already added stay, and
 * count into nothing). `untrusted` counts script-raised events too. */
export const __resetInteraction = (untrusted = false) => {
  tracking = null
  acceptUntrusted = untrusted
}

/**
 * A real page only. Node 21+ has a global `navigator` whose userAgent
 * ("Node.js/22") differs from what its fetch sends: read there, a backend
 * calling signup() would look like a rewritten User-Agent.
 */
const inPage = () =>
  typeof window !== 'undefined' &&
  typeof document !== 'undefined' &&
  typeof navigator !== 'undefined'

/** The page's environment, or `undefined` outside a browser page. */
export const collectClientEnv = async (
  timeoutMs = 50
): Promise<ClientEnv | undefined> => {
  if (!inPage()) return undefined
  const env: ClientEnv = {}
  try {
    const n = navigator as Navigator & {
      userAgentData?: { brands?: { brand: string }[]; mobile?: boolean }
    }
    env.wd = n.webdriver === true
    env.ua = n.userAgent
    if (n.plugins) env.pl = n.plugins.length
    if (n.languages) env.lang = n.languages.length
    if (n.userAgentData) {
      env.brands = (n.userAgentData.brands ?? []).map(b => b.brand)
      env.mobile = !!n.userAgentData.mobile
    }
    if (typeof n.hardwareConcurrency === 'number')
      env.hc = n.hardwareConcurrency
    const ix = readInteraction()
    if (ix) env.ix = ix
    env.chrome = 'chrome' in window
    env.ow = window.outerWidth
    env.oh = window.outerHeight
    if (typeof Notification !== 'undefined') env.np = Notification.permission
    if (n.permissions?.query) {
      const state = await Promise.race([
        n.permissions
          .query({ name: 'notifications' as PermissionName })
          .then(s => s.state as string),
        new Promise<undefined>(r => setTimeout(() => r(undefined), timeoutMs))
      ]).catch(() => undefined)
      if (state) env.pq = state
    }
  } catch {
    // An exotic browser: send what we have.
  }
  return env
}
