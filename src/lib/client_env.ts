import { readInteraction, trackInteraction } from '@faable/challenge'
import type { Interaction } from '@faable/challenge'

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
 * How the page is used before the send, as counters (`ix`). They are Faable
 * Challenge's own (`@faable/challenge`, `interaction.ts`), so both products
 * read a form the same way: focus events (`f`), a key (`k`), a paste (`p`),
 * moves (`m`) and taps (`t`). Never what was typed nor where.
 *
 * The client calls `trackInteraction` when it is created in a browser; the
 * counters go with the next signup or passwordless start.
 */
export { trackInteraction }
export type { Interaction }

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
