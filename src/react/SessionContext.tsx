// This entry is bundled on its own, so anything imported from the rest of
// auth-js as a VALUE ends up duplicated in it: a class copied here is not the
// one the app holds and `instanceof` fails. Import types only.
import React, {
  PropsWithChildren,
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState
} from 'react'
import type { AuthError, FaableAuthClient, Session } from '../entry'
import type { JwtClaims } from '../lib/types'

export type SessionContext =
  | {
      isLoading: true
      session: null
      error: null
      faableauthClient: FaableAuthClient
    }
  | {
      isLoading: false
      session: Session
      error: null
      faableauthClient: FaableAuthClient
    }
  | {
      isLoading: false
      session: null
      error: AuthError
      faableauthClient: FaableAuthClient
    }
  | {
      isLoading: false
      session: null
      error: null
      faableauthClient: FaableAuthClient
    }

// `null`, not a "loading" value: a hook that finds no provider must say so. With
// a loading default, mixing the provider of the old `@faable/auth-helpers-react`
// with the hooks of this entry left the app loading forever, without an error.
const SessionContext = createContext<SessionContext | null>(null)

const useProvided = (hook: string): SessionContext => {
  const context = useContext(SessionContext)
  if (!context) {
    throw new Error(
      `${hook} must be used within the SessionContextProvider of @faable/auth-js/react. ` +
        `If the app has one, check that it is not imported from @faable/auth-helpers-react.`
    )
  }
  return context
}

/**
 * Anything the SDK threw, as the `AuthError` this context's type promises.
 *
 * Duck-typed on `__isAuthError`, which is what auth-js's own `isAuthError`
 * checks: the bundle breaks the Error prototype chain, so `instanceof` is not
 * reliable. A real AuthError passes through untouched, so consumers keep its
 * `code`; anything else is wrapped here, with the same brand, instead of with
 * `new AuthError()` — importing the class would duplicate it (see the top).
 */
const toAuthError = (err: unknown): AuthError => {
  if (err && typeof err === 'object' && '__isAuthError' in err) {
    return err as unknown as AuthError
  }
  const wrapped = new Error(
    err instanceof Error ? err.message : 'Could not resolve the session'
  )
  wrapped.name = 'AuthError'
  return Object.assign(wrapped, {
    code: undefined,
    status: undefined,
    __isAuthError: true
  }) as unknown as AuthError
}

/**
 * How long a sign-in callback (`?code=` in the URL) may keep the provider
 * loading before it gives up and surfaces an error.
 *
 * The exchange behind it is one round-trip. On 2026-09-30 an iPhone came back
 * to a customer site six times with a code and `initialize()` never settled —
 * not one `POST /oauth/token` left the browser — so the page sat on its
 * spinner with no way out: `isLoading` only drops when `initialize()` does.
 * Past this deadline the consumer gets an `error` and can offer a retry.
 *
 * Only callbacks are bounded: a plain page load may be refreshing an expired
 * session, and auth-js already puts its own deadline on that (40 s).
 * auth-js reports a stalled callback to the server at 15 s, so by the time
 * this fires the server already knows where it stopped.
 */
export const CALLBACK_INITIALIZE_TIMEOUT_MS = 20_000

const isCallbackUrl = (): boolean => {
  if (typeof window === 'undefined') return false
  try {
    return new URL(window.location.href).searchParams.has('code')
  } catch {
    return false
  }
}

const callbackTimeoutError = (): AuthError =>
  Object.assign(
    toAuthError(
      new Error('Signing in is taking longer than expected. Please try again.')
    ),
    { code: 'callback_timeout' }
  ) as AuthError

export interface SessionContextProviderProps {
  faableauthClient: FaableAuthClient
  initialSession?: Session | null
}

export const SessionContextProvider = ({
  faableauthClient,
  initialSession = null,
  children
}: PropsWithChildren<SessionContextProviderProps>) => {
  const [session, setSession] = useState<Session | null>(initialSession)
  const [isLoading, setIsLoading] = useState<boolean>(!initialSession)
  const [error, setError] = useState<AuthError>()

  useEffect(() => {
    if (!session && initialSession) {
      setSession(initialSession)
    }
  }, [session, initialSession])

  useEffect(() => {
    let mounted = true

    // Past the deadline the provider stops claiming it is loading. It does not
    // give up on the exchange: `loadSession` is still waiting for it, and what
    // it says in the end — a session or the real error — replaces this one.
    const deadline = isCallbackUrl()
      ? setTimeout(() => {
          if (!mounted) return
          setError(callbackTimeoutError())
          setIsLoading(false)
        }, CALLBACK_INITIALIZE_TIMEOUT_MS)
      : undefined

    async function loadSession() {
      try {
        // Wait for the SDK to finish consuming any OAuth / magic-link /
        // recovery redirect on the URL. Without this, a failed PKCE exchange
        // leaves the session null with no error, and the UI hangs forever on a
        // "Signing you in…" screen. Surfacing `initError` lets consumers show
        // the failure instead.
        const { error: initError } = await faableauthClient.initialize()

        const {
          data: { session },
          error
        } = await faableauthClient.getSession()

        // only update the react state if the component is still mounted
        if (!mounted) return

        // A redirect error only matters when we didn't end up with a session
        // (e.g. identity linking can error yet keep the existing session).
        const surfacedError = error ?? (session ? null : initError)
        // Set either way: with no error this drops a `callback_timeout` that
        // no longer holds.
        setError(surfacedError ?? undefined)
        if (surfacedError) return

        setSession(session)
      } catch (err) {
        // The SDK REJECTED instead of returning `{ data, error }`.
        //
        // It is not supposed to — every documented failure comes back as a
        // value — but "not supposed to" is not a guarantee, and the cost of
        // being wrong is total: `setIsLoading(false)` never ran, so `isLoading`
        // stayed true forever and every consumer gated on it sat on its loading
        // screen with no way out. Measured in the Faable dashboard on
        // 2026-09-04: 14 stuck screens in 48 h and the escape button pressed
        // zero times — people wait, then leave. The trigger there was a token
        // refresh that timed out and threw a plain Error (fixed in auth-js
        // 2.8.1), but the provider must survive the NEXT one on its own.
        if (!mounted) return
        setError(toAuthError(err))
      } finally {
        clearTimeout(deadline)
        // The one line this whole block exists for: whatever happened, the
        // provider stops claiming it is still loading.
        if (mounted) setIsLoading(false)
      }
    }

    loadSession()

    return () => {
      mounted = false
      clearTimeout(deadline)
    }
  }, [])

  useEffect(() => {
    const {
      data: { subscription }
    } = faableauthClient.onAuthStateChange((event, session) => {
      if (
        session &&
        (event === 'SIGNED_IN' ||
          event === 'TOKEN_REFRESHED' ||
          event === 'USER_UPDATED')
      ) {
        setSession(session)
        // A sign-in that lands after the callback deadline fired: the error
        // was about THIS sign-in taking too long, and it no longer applies.
        if (event === 'SIGNED_IN') setError(undefined)
      }

      if (event === 'SIGNED_OUT') {
        setSession(null)
      }
    })

    return () => {
      subscription.unsubscribe()
    }
  }, [])

  const value: SessionContext = useMemo(() => {
    if (isLoading) {
      return {
        isLoading: true,
        session: null,
        error: null,
        faableauthClient
      }
    }

    if (error) {
      return {
        isLoading: false,
        session: null,
        error,
        faableauthClient
      }
    }

    return {
      isLoading: false,
      session,
      error: null,
      faableauthClient
    }
  }, [isLoading, session, error])

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  )
}

export const useSessionContext = () => {
  const context = useProvided('useSessionContext')

  return context
}

export function useFaableAuthClient() {
  const context = useProvided('useFaableAuthClient')

  return context.faableauthClient
}

export const useSession = () => {
  const context = useProvided('useSession')

  return context.session
}

export const useUser = () => {
  const context = useProvided('useUser')

  return context.session?.user ?? null
}

export type { JwtClaims } from '../lib/types'

/**
 * Claims of the current session's access token, decoded locally — the
 * standard JWT set plus the custom claims the tenant put there (a
 * connection's `claims_mapping`, an Action's `api.accessToken.setCustomClaim`).
 * Re-derived whenever the session changes (sign-in, refresh, another tab), so
 * it is always the live token's payload. `null` while loading or signed out.
 *
 * Decoded, not signature-verified: use it for UI and routing, never as
 * authorization. Narrow your own claims with the generic parameter.
 *
 * @example
 * const claims = useClaims<{ "ciapol.com/station_id": string }>();
 * claims?.["ciapol.com/station_id"]; // "station_123456789"
 */
export const useClaims = <
  T extends Record<string, unknown> = Record<string, unknown>
>(): (JwtClaims & T) | null => {
  const context = useProvided('useClaims')
  const token = context.session?.access_token ?? null
  return useMemo(() => decodeClaims<T>(token), [token])
}

/**
 * One claim of the current session's access token, or `null` when signed
 * out or absent. Sugar over {@link useClaims}.
 */
export const useClaim = <T = unknown,>(name: string): T | null => {
  const claims = useClaims()
  const value = claims?.[name]
  return value === undefined ? null : (value as T)
}

/**
 * Authenticator Assurance Level of the current session, read from the access
 * token's `acr` claim: `2` when a second factor was satisfied (or a passkey
 * that verified the user did both at once), `1` for a single factor, `0`
 * while loading or signed out.
 *
 * Synchronous and local, so it is cheap enough to gate a render on — hide the
 * "delete organisation" button until the user steps up, say. Decoded, not
 * verified: the server still enforces its own policy on every request.
 *
 * @example
 * const aal = useAal();
 * if (aal < 2) return <StepUpPrompt />;
 */
export const useAal = (): 0 | 1 | 2 => {
  const context = useProvided('useAal')
  const claims = useClaims()
  if (!context.session) return 0
  const acr = claims?.acr
  if (acr === 'urn:faable:loa:2') return 2
  // A token with no `acr` predates the claim or the tenant never asked for a
  // level; a session exists, so it is at least one factor.
  return 1
}

/**
 * Did the current session authenticate with this method? Values follow
 * RFC 8176 as the server emits them: `pwd`, `otp`, `hwk` for a hardware key,
 * `federated` for a social login, `mfa` once a second factor was satisfied.
 *
 * @example
 * const usedPasskey = useHasAmr("hwk");
 */
export const useHasAmr = (method: string): boolean => {
  const amr = useClaim<string[]>('amr')
  return Array.isArray(amr) && amr.includes(method)
}

// Same decode auth-js does in `getClaims()` — kept local so the hook is
// synchronous (no await on getSession).
const decodeClaims = <T extends Record<string, unknown>>(
  token: string | null
): (JwtClaims & T) | null => {
  if (!token) return null
  try {
    const part = token.split('.')[1]
    if (!part) return null
    const base64 = part.replace(/-/g, '+').replace(/_/g, '/')
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
    // Browser: atob + TextDecoder keeps non-ASCII claims intact. Node (SSR):
    // Buffer, reached through globalThis so no node types are needed.
    let json: string
    if (typeof atob === 'function') {
      const bin = atob(padded)
      const bytes = new Uint8Array(bin.length)
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
      json = new TextDecoder().decode(bytes)
    } else {
      const B = (globalThis as any).Buffer
      json = B.from(padded, 'base64').toString('utf8')
    }
    return JSON.parse(json) as JwtClaims & T
  } catch {
    return null
  }
}
