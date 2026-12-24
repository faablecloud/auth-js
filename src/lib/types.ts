import { BaseLogOptions } from '../BaseLog'
import { LockFunc } from '../lock/locks'
import type { OnHoldChallenge } from './challenge'
import { AuthError } from './errors'

/**
 * @ignore
 */
export interface AuthenticationResult {
  state: string
  code?: string
  error?: string
  error_description?: string
}

/**
 * OpenID Connect–style user profile returned by the tenant's userinfo
 * endpoint.
 *
 * Standard OIDC claims are typed explicitly; provider-specific or custom
 * claims (e.g. `org_id`, `roles`) surface through the index signature.
 *
 * @see {@link https://faable.com/docs/auth/oidc/userinfo | UserInfo}
 */
export class User {
  name?: string
  profile?: string
  picture?: string
  email?: string
  website?: string
  birthdate?: string
  locale?: string
  sub?: string;
  [key: string]: any
}

/**
 * A connection the user is linked to, as {@link FaableAuthClient.getCredentials}
 * returns it. Never carries provider tokens or profile data.
 */
export type UserConnection = {
  /** The Connection id (`connection_xxx`). */
  id: string
  /** The Connection name. */
  name: string
  /** The Connection type: `database`, `google_oauth2`, `github`, … */
  type: string
}

/** How the signed-in user can sign in. */
export type UserCredentials = {
  /** Whether the user has a password (a `database` credential with one set). */
  has_password: boolean
  /** Every connection the user is linked to. */
  connections: UserConnection[]
}

/** One active session of the signed-in user (a browser, a CLI login…). */
export type UserSession = {
  /** The session id (`session_xxx`). */
  id: string
  status: string
  ip?: string
  user_agent?: string
  /** A name the device gave itself, e.g. the CLI's machine name. */
  device_name?: string
  last_seen_at: string
  expires_at: string
  createdAt: string
  updatedAt: string
  [key: string]: unknown
}

/** The signed-in user's active sessions, newest first. */
export type UserSessions = {
  results: UserSession[]
  /**
   * The session this access token was issued in. Null when the token
   * predates session ids.
   */
  current_session_id: string | null
}

/**
 * The signed-in user's own profile, as {@link FaableAuthClient.updateProfile}
 * accepts it. Every key is optional; the ones left out are not touched.
 */
export type ProfileUpdate = {
  /** 1–100 characters. */
  name?: string
  /** Stored in `user_metadata`. */
  company_name?: string
  /** ISO 3166 code, alpha-2 or alpha-3 (`ES`, `ESP`); stored as alpha-2. */
  country_iso?: string
  /**
   * The user's phone, `null` to remove it. Normalised to E.164 with the
   * tenant's default country (`636 123 456` → `+34636123456`); one that does
   * not normalise fails with `invalid_phone`. A verified phone cannot be
   * changed or removed this way: a different number fails with
   * `phone_change_requires_verification` (409) and nothing is written: verify
   * the new number by SMS instead. Sending the same number is not an error.
   */
  phone?: string | null
  /** Custom fields the application declares (`profile_fields`), at most 20. */
  fields?: ProfileField[]
}

/**
 * One custom profile field, stored in `user_metadata["faable.com/fields"]`.
 * `value: null` removes the key.
 */
export type ProfileField = { key: string; value: string | null }

/**
 * Decoded payload of the session's access token, as returned by
 * {@link FaableAuthClient.getClaims}. Standard JWT / OAuth claims are typed;
 * custom claims set by the tenant (a connection's `claims_mapping` or an
 * Action's `api.accessToken.setCustomClaim`) surface through the index
 * signature — narrow them with the generic parameter of `getClaims`.
 *
 * Decoded locally, NOT signature-verified: good for UI decisions ("which
 * station am I in?"), never for authorization — the resource server that
 * receives the token is what validates it.
 */
export interface JwtClaims {
  /** Issuer — the Faable Auth tenant URL. */
  iss?: string
  /** Subject — the user id (`user_…`) or, for M2M tokens, the client id. */
  sub?: string
  /** Audience — the Api identifier or `${iss}/userinfo`. */
  aud?: string | string[]
  /** Expiry, seconds since the epoch. */
  exp?: number
  /** Issued at, seconds since the epoch. */
  iat?: number
  /** Space-separated granted scopes. */
  scope?: string
  /** Space-separated permissions (Auth0 `access_token_authz` dialect). */
  permissions?: string
  client_id?: string
  /** Team slugs, when the Api opted in. */
  teams?: string[]
  /** Role names, when the Api opted in. */
  roles?: string[]
  [key: string]: unknown
}

/**
 * The state of the application before the user was redirected to the login page.
 */
export type AppState = {
  returnTo?: string
  [key: string]: any
}

export interface AuthorizationParams {
  /**
   * - `'page'`: displays the UI with a full page view
   * - `'popup'`: displays the UI with a popup window
   * - `'touch'`: displays the UI in a way that leverages a touch interface
   * - `'wap'`: displays the UI with a "feature phone" type interface
   */
  display?: 'page' | 'popup' | 'touch' | 'wap'

  /**
   * - `'none'`: do not prompt user for login or consent on reauthentication
   * - `'login'`: prompt user for reauthentication
   * - `'consent'`: prompt user for consent before processing request
   * - `'select_account'`: prompt user to select an account
   */
  prompt?: 'none' | 'login' | 'consent' | 'select_account'

  /**
   * Maximum allowable elapsed time (in seconds) since authentication.
   * If the last time the user authenticated is greater than this value,
   * the user must be reauthenticated.
   */
  max_age?: string | number

  /**
   * The space-separated list of language tags, ordered by preference.
   * For example: `'fr-CA fr en'`.
   */
  ui_locales?: string

  /**
   * Previously issued ID Token.
   */
  id_token_hint?: string

  /**
   * Provides a hint to Auth0 as to what flow should be displayed.
   * The default behavior is to show a login page but you can override
   * this by passing 'signup' to show the signup page instead.
   *
   * This only affects the New Universal Login Experience.
   */
  screen_hint?: 'signup' | 'login' | string

  /**
   * The user's email address or other identifier. When your app knows
   * which user is trying to authenticate, you can provide this parameter
   * to pre-fill the email box or select the right session for sign-in.
   *
   * This currently only affects the classic Lock experience.
   */
  login_hint?: string

  acr_values?: string

  /**
   * The scope to request, space-separated.
   *
   * It replaces the default (`openid profile email`) instead of adding to it:
   * include `openid`, `profile` and `email` yourself when you still want them
   * alongside extra scopes such as an Api's permissions.
   */
  scope?: string

  /**
   * The default audience to be used for requesting API access.
   */
  audience?: string

  /**
   * The name of the connection configured for your application.
   * If null, it will redirect to the Auth0 Login Page and show
   * the Login Widget.
   */
  connection?: string

  /**
   * The Id of an organization to log in to.
   *
   * This will specify an `organization` parameter in your user's login request and will add a step to validate
   * the `org_id` claim in your user's ID Token.
   */
  organization?: string

  /**
   * The Id of an invitation to accept. This is available from the user invitation URL that is given when participating in a user invitation flow.
   */
  invitation?: string

  /**
   * The default URL where Auth0 will redirect your browser to with
   * the authentication result. It must be whitelisted in
   * the "Allowed Callback URLs" field in your Auth0 Application's
   * settings. If not provided here, it should be provided in the other
   * methods that provide authentication.
   */
  redirect_uri?: string

  /**
   * If you need to send custom parameters to the Authorization Server,
   * make sure to use the original parameter name.
   */
  [key: string]: any
}

interface BaseLoginOptions {
  /**
   * URL parameters that will be sent back to the Authorization Server. This can be known parameters
   * defined by Auth0 or custom parameters that you define.
   */
  authorizationParams?: AuthorizationParams
}

export interface RedirectLoginOptions<
  TAppState = any
> extends BaseLoginOptions {
  /**
   * Used to store state before doing the redirect
   */
  appState?: TAppState
}

export interface IdToken {
  __raw: string
  name?: string
  given_name?: string
  family_name?: string
  middle_name?: string
  nickname?: string
  preferred_username?: string
  profile?: string
  picture?: string
  website?: string
  email?: string
  email_verified?: boolean
  gender?: string
  birthdate?: string
  zoneinfo?: string
  locale?: string
  phone_number?: string
  phone_number_verified?: boolean
  address?: string
  updated_at?: string
  iss?: string
  aud?: string
  exp?: number
  nbf?: number
  iat?: number
  jti?: string
  azp?: string
  nonce?: string
  auth_time?: string
  at_hash?: string
  c_hash?: string
  acr?: string
  amr?: string
  sub_jwk?: string
  cnf?: string
  sid?: string
  org_id?: string
  [key: string]: any
}

export interface GetTokenSilentlyOptions {
  /**
   * When `off`, ignores the cache and always sends a
   * request to Auth0.
   * When `cache-only`, only reads from the cache and never sends a request to Auth0.
   * Defaults to `on`, where it both reads from the cache and sends a request to Auth0 as needed.
   */
  cacheMode?: 'on' | 'off' | 'cache-only'

  /**
   * Parameters that will be sent back to Auth0 as part of a request.
   */
  authorizationParams?: {
    /**
     * There's no actual redirect when getting a token silently,
     * but, according to the spec, a `redirect_uri` param is required.
     * Auth0 uses this parameter to validate that the current `origin`
     * matches the `redirect_uri` `origin` when sending the response.
     * It must be whitelisted in the "Allowed Web Origins" in your
     * Auth0 Application's settings.
     */
    redirect_uri?: string

    /**
     * The scope that was used in the authentication request
     */
    scope?: string

    /**
     * The audience that was used in the authentication request
     */
    audience?: string

    /**
     * If you need to send custom parameters to the Authorization Server,
     * make sure to use the original parameter name.
     */
    [key: string]: any
  }

  /** A maximum number of seconds to wait before declaring the background /authorize call as failed for timeout
   * Defaults to 60s.
   */
  timeoutInSeconds?: number

  /**
   * If true, the full response from the /oauth/token endpoint (or the cache, if the cache was used) is returned
   * (minus `refresh_token` if one was issued). Otherwise, just the access token is returned.
   *
   * The default is `false`.
   */
  detailedResponse?: boolean
}

export type GetTokenSilentlyVerboseResponse = Omit<
  TokenEndpointResponse,
  'refresh_token'
>

export type TokenEndpointResponse = {
  id_token: string
  access_token: string
  refresh_token?: string
  expires_in: number
  scope?: string
}

/**
 * Attribute overrides for the bundled cookie storage adapter.
 *
 * Defaults: `Path=/`, `SameSite=Lax`, `Secure` on HTTPS, `Max-Age` 30 days.
 * Use this to share the session across subdomains or tighten `SameSite`.
 *
 * @see {@link https://faable.com/docs/auth/quickstart/nextjs | Next.js Quickstart}
 */
export interface CookieOptions {
  /** (Optional) The domain of the cookie. Use a leading dot to share across subdomains, e.g. `.example.com`. */
  domain?: string
  /** (Optional) The path of the cookie. Defaults to `/`. */
  path?: string
  /** (Optional) The same-site attribute of the cookie. Defaults to `'Lax'`. */
  sameSite?: 'Lax' | 'Strict' | 'None'
  /** (Optional) Whether the cookie should only be sent over HTTPS. Defaults to `true` when the current page is HTTPS. */
  secure?: boolean
  /** (Optional) The maximum age of the cookie in seconds. Defaults to 30 days. */
  maxAge?: number
}

/**
 * Attribute overrides for the "last used login method" hint cookie written
 * after a confirmed login (see `FaableAuthClient.getLastUsedLoginMethod`).
 *
 * Independent from {@link CookieOptions} on purpose: setting `cookieOptions`
 * switches the whole session storage to cookies, while this only affects the
 * dedicated hint cookie.
 */
export interface LastUsedCookieOptions {
  /** (Optional) Cookie domain. Use a leading dot to share the hint across subdomains, e.g. `.example.com`. */
  domain?: string
  /** (Optional) Cookie lifetime in seconds. Defaults to 180 days. */
  maxAge?: number
}

/**
 * Attribute overrides for the session hint cookie (see `hasSessionHint`).
 */
export interface SessionHintCookieOptions {
  /**
   * (Optional) Cookie domain. Use a leading dot to make the hint visible to
   * your other subdomains, e.g. `.example.com` so `example.com` can tell that
   * the visitor is signed in to `app.example.com`.
   */
  domain?: string
  /** (Optional) Cookie lifetime in seconds. Defaults to 30 days. */
  maxAge?: number
}

/**
 * Configuration accepted by {@link createClient} and the
 * `FaableAuthClient` constructor.
 *
 * `domain` and `clientId` are the only required fields. Everything else has
 * sensible defaults — see the individual properties for the specifics.
 *
 * @see {@link https://faable.com/docs/auth/get-started | Get Started with Faable Auth}
 * @see {@link https://faable.com/docs/auth/clients | Clients}
 */
export type FaableAuthClientConfig = {
  /** **Required.** Your Faable Auth tenant domain. */
  domain: string
  /** **Required.** Application client ID from the dashboard. */
  clientId: string

  // Optional
  /**
   * Default space-separated scope of the authorize requests this client
   * starts (`signIn`, `signInWithOauthConnection`, `buildAuthorizeUrl`,
   * `getTokenSilently`…); a `scopes`/`scope` passed to a call overrides it.
   * Unset, they ask for `openid profile email` (`buildAuthorizeUrl` sends
   * none and leaves it to the server). It replaces that default rather than
   * extending it, so include `openid profile email` along with extra scopes —
   * e.g. the permissions of an RBAC Api set as `audience`.
   */
  scope?: string
  /**
   * Default API audience the access tokens issued for this client should be
   * bound to. Forwarded to `/authorize` and to the `/oauth/token` POST bodies
   * (code exchange, refresh, OTP). `signInWith*` methods accept an `audience`
   * argument to override it per call.
   */
  audience?: string
  /** Default callback URL. Falls back to `window.location.origin`. */
  redirectUri?: string
  authorizationParams?: AuthorizationParams
  cookieDomain?: string
  useRefreshTokens?: boolean
  /**
   * OAuth flow used when initiating sign-in outside a browser. A browser
   * always uses `'pkce'` — the only flow a tenant enforcing OAuth 2.1 accepts
   * — whatever this says. Elsewhere the default is `'pkce'` when an S256
   * challenge can be made (`crypto` below, or the platform's WebCrypto, as in
   * Node) and `'implicit'` otherwise.
   */
  flowType?: AuthFlowType
  /**
   * The randomness and SHA-256 that PKCE needs, for a runtime without
   * WebCrypto. React Native (Hermes) has no `crypto.subtle`: pass
   * `{ getRandomValues, digest }` from `expo-crypto` and sign-in uses PKCE.
   * @example
   * ```ts
   * import * as Crypto from 'expo-crypto'
   * createClient({ domain, clientId, storage: AsyncStorage,
   *   crypto: { getRandomValues: Crypto.getRandomValues, digest: Crypto.digest } })
   * ```
   */
  crypto?: PkceCrypto
  /**
   * Where to keep the session. Pass `'localStorage'` (default) or `'cookie'`
   * for the bundled adapters, or any custom `SupportedStorage` implementation.
   * The cookie adapter ships with sane defaults (`Path=/`, `SameSite=Lax`,
   * auto `Secure` on HTTPS, 30-day `Max-Age`); use `cookieOptions` to override.
   */
  storage?: SupportedStorage | 'cookie' | 'localStorage'
  /** Optional prefix for the storage key. Final key is `${storageKey}-${clientId}`. */
  storageKey?: string

  /**
   * (Optional) Overrides for the cookie storage attributes. Setting this also
   * implicitly switches to the cookie adapter, so passing `storage: 'cookie'`
   * is not required when you only want to tweak attributes.
   */
  cookieOptions?: CookieOptions

  /**
   * (Optional) Attribute overrides for the "last used login method" hint
   * cookie. Pass `{ domain: '.example.com' }` to make the hint visible across
   * subdomains. Does not affect where the session itself is stored.
   */
  lastUsedCookie?: LastUsedCookieOptions

  /**
   * (Optional) Turns on the session hint cookie: `1` while this client holds a
   * session, removed when it loses it. Pass `{ domain: '.example.com' }` so
   * your other subdomains can read it with `hasSessionHint()` — e.g. to show
   * "Go to app" on the marketing site. Off by default. Does not affect where
   * the session itself is stored.
   */
  sessionHintCookie?: SessionHintCookieOptions

  /**
   * Provide your own locking mechanism based on the environment. By default no locking is done at this time.
   *
   * @experimental
   */
  lock?: LockFunc
} & BaseLogOptions

type AnyFunction = (...args: any[]) => any
type MaybePromisify<T> = T | Promise<T>
type PromisifyMethods<T> = {
  [K in keyof T]: T[K] extends AnyFunction
    ? (...args: Parameters<T[K]>) => MaybePromisify<ReturnType<T[K]>>
    : T[K]
}

/**
 * Minimal storage contract the SDK relies on. Compatible with `localStorage`,
 * `sessionStorage`, the bundled cookie adapter, and any custom adapter you
 * provide. Methods may return synchronously or asynchronously.
 *
 * @example
 * ```ts
 * const memoryStorage: SupportedStorage = {
 *   store: new Map<string, string>(),
 *   getItem: k => memoryStorage.store.get(k) ?? null,
 *   setItem: (k, v) => void memoryStorage.store.set(k, v),
 *   removeItem: k => void memoryStorage.store.delete(k)
 * }
 * ```
 */
export type SupportedStorage = PromisifyMethods<
  Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>
> & {
  /**
   * Set to `true` when the storage medium reads from an untrusted source
   * (e.g. request cookies on the server). Triggers a warning when consumers
   * access `session.user` so they refresh against a verified source instead.
   */
  isServer?: boolean
}

/**
 * Built-in social OAuth providers. Custom enterprise / SAML / OIDC
 * connections are addressed by their `connection` name or `connection_id`.
 *
 * @see {@link https://faable.com/docs/auth/connections | Connections}
 */
export type Provider = 'google' | 'github'

/**
 * OAuth initiation flow.
 *
 * - `'pkce'` — recommended for SPAs / public clients; the SDK stores a code
 *   verifier and exchanges the auth code for a session on the callback.
 * - `'implicit'` — tokens are returned directly in the URL fragment.
 *
 * @see {@link https://faable.com/docs/auth/oauth-flows/authorization-code | Authorization Code with PKCE}
 */
export type AuthFlowType = 'implicit' | 'pkce'

/**
 * The two primitives PKCE needs. Defaults to the platform's WebCrypto; React
 * Native (Hermes) has no `crypto.subtle`, so an app there passes these from
 * `expo-crypto` (`{ getRandomValues, digest }` from `expo-crypto` fit as-is).
 */
export type PkceCrypto = {
  getRandomValues<T extends Uint8Array | Uint32Array>(array: T): T
  /**
   * Called as `digest('SHA-256', bytes)` with a `Uint8Array`. The parameters
   * are loose on purpose: `expo-crypto` types the algorithm as its own string
   * enum and the data as `BufferSource`, which a strict signature here would
   * reject although the call is the same.
   */
  digest(algorithm: any, data: any): Promise<ArrayBuffer>
}

/**
 * Options accepted by {@link FaableAuthClient.signInWithOauthConnection}.
 *
 * @see {@link https://faable.com/docs/auth/connections | Connections}
 */
export type SignInWithOAuthConnection = {
  /**
   * Identifier of the connection to use. Preferred over `connection` when
   * known, as the backend resolves it without additional lookups. If both
   * are provided, `connection_id` wins.
   */
  connection_id?: string
  /** Default connection is used if not setted. Kept for compatibility with tenants using connection names. */
  connection?: string
  /** A URL to send the user to after they are confirmed. */
  redirectTo?: string
  /**
   * App-side destination to return the user to once the callback has been
   * processed. It is stored locally alongside the PKCE verifier (never sent
   * to the server) and surfaced back as `returnTo` on the result of
   * {@link FaableAuthClient.handleRedirectCallback} / {@link FaableAuthClient.initialize}.
   */
  returnTo?: string
  /**
   * Cualquier valor serializable que la app quiera recuperar al volver del
   * login (el número de curso que estaba comprando, el formulario a medio
   * rellenar, de dónde venía). Se guarda **en el navegador**, junto al
   * verifier de PKCE: no viaja en la URL y el servidor no lo ve nunca.
   *
   * Vuelve ya deserializado en `appState`, en el resultado de
   * {@link FaableAuthClient.handleRedirectCallback} / {@link FaableAuthClient.initialize}.
   *
   * Prefiérelo a meter tus datos en `queryParams.state`: ese parámetro es del
   * protocolo, viaja por la URL y se queda en el historial.
   */
  appState?: unknown
  /** A space-separated list of scopes granted to the OAuth application. */
  scopes?: string
  /** An object of query params */
  queryParams?: { [key: string]: string }
  /** If set to true does not immediately redirect the current browser context to visit the OAuth authorization page for the provider. */
  skipBrowserRedirect?: boolean
  /**
   * Override the API audience the issued access token should be bound to.
   * Falls back to `FaableAuthClientConfig.audience` when omitted.
   */
  audience?: string
}

/**
 * Result of {@link FaableAuthClient.signInWithOauthConnection}. Carries the
 * authorize URL on success (useful when `skipBrowserRedirect: true` so you
 * can drive the navigation yourself) or an {@link AuthError} on failure.
 */
/**
 * Result of {@link FaableAuthClient.signInWithOauthConnection}. A precise
 * variant of {@link AuthResult} — the same never-throw contract applies.
 *
 * Note: on the browser redirect success path the method's promise does not
 * resolve at all (the page is navigating away), so this value is only observed
 * when `skipBrowserRedirect: true` or in non-navigating runtimes.
 */
export type OAuthResponse =
  | {
      data: {
        url: string
      }
      error: null
    }
  | {
      data: {
        url: null
      }
      error: AuthError
    }

/**
 * A signed-in session as persisted by the client.
 *
 * Use {@link FaableAuthClient.getSession} to obtain the current value; the
 * SDK refreshes it automatically before `expires_at`.
 *
 * @see {@link https://faable.com/docs/auth/oidc/userinfo | UserInfo}
 */
export interface Session {
  /**
   * The oauth provider token. If present, this can be used to make external API requests to the oauth provider used.
   */
  provider_token?: string | null
  /**
   * The oauth provider refresh token. If present, this can be used to refresh the provider_token via the oauth provider's API.
   * Not all oauth providers return a provider refresh token. If the provider_refresh_token is missing, please refer to the oauth provider's documentation for information on how to obtain the provider refresh token.
   */
  provider_refresh_token?: string | null
  /**
   * The access token jwt. It is recommended to set the JWT_EXPIRY to a shorter expiry value.
   */
  access_token: string
  /**
   * A one-time used refresh token that never expires.
   */
  refresh_token: string
  /**
   * The number of seconds until the token expires (since it was issued). Returned when a login is confirmed.
   */
  expires_in: number
  /**
   * A timestamp of when the token will expire. Returned when a login is confirmed.
   */
  expires_at?: number
  token_type: string
  /**
   * The OpenID Connect id_token of this session, when the grant returned
   * one. What {@link FaableAuthClient.signOut} sends as `id_token_hint`.
   */
  id_token?: string
  user: User
}

/**
 * The uniform result shape every asynchronous method on
 * {@link FaableAuthClient} resolves to.
 *
 * **The whole client follows one error contract: methods never throw for
 * expected failures — they resolve with the error in `error`.** On success
 * `error` is `null` and `data` holds the payload; on failure `data` is `null`
 * and `error` is an {@link AuthError}. Always check `error` before reading
 * `data`. The only thing that throws is `createClient` itself (missing
 * `domain`/`clientId` — a programming error, not a runtime one).
 *
 * If you prefer throw-style control flow, wrap a call in {@link unwrap} instead
 * of hand-writing `if (error) throw error`.
 *
 * `AuthResponse` and `OAuthResponse` are the two richer, discriminated variants
 * of this same contract.
 */
/**
 * The new user for {@link FaableAuthClient.signup}. Which identifier is
 * required follows the database connection's login identifier: an `email`
 * connection needs `email`, a `username` one needs `username`, and
 * `email_or_username` accepts either (or both).
 */
export type SignupParams = {
  /** Email identifier. Required unless the connection signs in by username, and whenever `password` is omitted. */
  email?: string
  /** Username identifier, stored as typed (case-sensitive). No `@` or whitespace. */
  username?: string
  /**
   * Checked against the connection's password policy. Omit it to create the
   * user without one: they set it through the password reset email, and until
   * then nothing signs in with a password.
   */
  password?: string
  name?: string
  given_name?: string
  family_name?: string
  user_metadata?: Record<string, unknown>
  /** Database connection name, when the tenant has more than one. */
  connection?: string
  /**
   * Called while a bot-protection challenge is solved, when the application's
   * signup protection asks for one (`'solving'` → `'done'` | `'error'`).
   * The library solves it and retries by itself; this is only for the UI.
   */
  onChallenge?: (state: 'solving' | 'done' | 'error') => void
  /**
   * Shows the «hold to continue» challenge in the app's own UI. Faable Auth
   * asks for it instead of a plain proof of work when the client has
   * `signup_manual_challenge: 'high_band'` and the signup looks risky. Left
   * out, auth-js shows its own dialog. Reject with `HoldCancelledError` when
   * the person closes it: the call returns the error code
   * `challenge_cancelled`.
   */
  onHoldChallenge?: OnHoldChallenge
  /**
   * The form's hidden trap field (`addTrapField`), or its value: a filled one
   * is a bot-protection signal. Left out, the trap fields `addTrapField`
   * added to the page are read by themselves.
   */
  trap?: string | HTMLFormElement
}

/** Where the login that follows a signup lands. */
export type SignupLoginOptions = {
  redirectTo?: string
  state?: string
  audience?: string
}

/** The user {@link FaableAuthClient.signup} created. Not a session. */
export type SignupResult = {
  user_id: string
  email_verified: boolean
}

export type AuthResult<Data = unknown> = {
  data: Data | null
  error: AuthError | null
}

/**
 * Discriminated union returned by every sign-in / set-session / refresh
 * method. Always check `error` first — `data` fields are `null` on failure.
 * A precise variant of {@link AuthResult}; the same never-throw contract
 * applies.
 */
export type AuthResponse =
  | {
      data: {
        user: User | null
        session: Session | null
      }
      error: null
    }
  | {
      data: {
        user: null
        session: null
      }
      error: AuthError
    }

export type AuthChangeEventMFA = 'MFA_CHALLENGE_VERIFIED'

/**
 * Event names delivered to {@link FaableAuthClient.onAuthStateChange}
 * callbacks.
 *
 * - `INITIAL_SESSION` — fired once on subscribe with the currently-loaded session
 * - `SIGNED_IN` — a session was newly stored or adopted
 * - `SIGNED_OUT` — the session was cleared (locally or via global sign-out)
 * - `TOKEN_REFRESHED` — the SDK refreshed the access token in the background
 * - `PASSWORD_RECOVERY` — the user landed back from a password-reset link
 * - `USER_UPDATED` — the user object was reloaded from `/me`
 *
 * @see {@link https://faable.com/docs/auth/get-started | Get Started with Faable Auth}
 */
export type AuthChangeEvent =
  | 'INITIAL_SESSION'
  | 'PASSWORD_RECOVERY'
  | 'SIGNED_IN'
  | 'SIGNED_OUT'
  | 'TOKEN_REFRESHED'
  | 'USER_UPDATED'
  | AuthChangeEventMFA

/**
 * Handle returned by {@link FaableAuthClient.onAuthStateChange}.
 *
 * Call `unsubscribe()` to stop receiving events — for example, in a React
 * `useEffect` cleanup.
 */
export interface Subscription {
  /** Subscriber UUID assigned by the client. */
  id: string
  /** Invoked every time an auth event happens. */
  callback: (event: AuthChangeEvent, session: Session | null) => void
  /** Call to remove the listener. */
  unsubscribe: () => void
}

/**
 * Options accepted by {@link FaableAuthClient.signOut}.
 *
 * @see {@link https://faable.com/docs/auth/oidc/logout | Logout}
 */
/**
 * Options for {@link FaableAuthClient.getTokenSilently}.
 */
export type GetTokenSilently = {
  /**
   * Where the `prompt=none` round-trip lands (the OAuth `redirect_uri`).
   * Defaults to the client's `redirectUri`, then `window.location.origin`.
   * Keep it a clean URL: the user's actual location travels as `returnTo`.
   */
  redirectTo?: string
  /**
   * Where the app should put the user back after the round-trip. Comes back
   * as `returnTo` in the {@link FaableAuthClient.initialize} result — never
   * in the URL. Defaults to the current `window.location.href`.
   */
  returnTo?: string
  /** Scope for the token, when different from the client's default. */
  scope?: string
  /** Audience (Api identifier) for the access token. */
  audience?: string
  /** Data to carry across the round-trip, like `signInWith…({ appState })`. */
  appState?: unknown
  /** Extra `/authorize` params merged in as-is. `prompt` is always `none`. */
  queryParams?: { [key: string]: string }
  /**
   * `false` never navigates: when the refresh is refused the call resolves
   * with an `AuthLoginRequiredError` instead of starting the `prompt=none`
   * round-trip. Defaults to `true` in a browser.
   */
  redirect?: boolean
}

export type SignOut = {
  /**
   * Which sessions to log out.
   *
   * - `'app'` (default) — this app only: its refresh token is revoked at the
   *   auth server and its storage cleared. The tenant's SSO session stays, so
   *   the user's other apps on the tenant keep theirs, and the next sign-in
   *   here comes back without asking
   * - `'global'` — this browser's session at the auth server (every refresh
   *   token it issued is refused from then on, in every app of the tenant)
   *   plus this client's storage
   * - `'local'` — only this client's storage; the server is not told
   * - `'others'` — every other session of the user except this one
   *   (`POST /me/sessions/revoke-others`); the local session stays and no
   *   `SIGNED_OUT` event is fired
   */
  scope?: 'app' | 'global' | 'local' | 'others'
  /**
   * Whether to end the session with a top-level navigation to the auth
   * server's `/logout` (RP-initiated logout). **Defaults to `true`** for the
   * `global` scope in a browser.
   *
   * This is required to clear the auth server's SSO cookie: it lives on the
   * auth domain, so a cross-origin `fetch` from your app can neither send nor
   * clear it. Without the navigation the SSO session survives and the next
   * `/authorize` silently re-logs the previous user, ignoring the requested
   * connection.
   *
   * Set to `false` to keep the legacy behaviour (clear local storage + a
   * best-effort cross-origin `fetch` to `/logout`) — e.g. when your app and
   * the auth server share a site, or you drive the navigation yourself with
   * {@link FaableAuthClient.getLogoutUrl}. Ignored for the `local`/`others`
   * scopes and outside the browser.
   */
  redirect?: boolean
  /**
   * Where the auth server should send the browser back to after logging out,
   * mapped to the OIDC `post_logout_redirect_uri`. **Must be registered as a
   * logout URL on the client** or the server responds `400`. Only used on the
   * redirect path.
   */
  returnTo?: string
}

export type InitializeResult = {
  error: AuthError | null
  /**
   * Set when a sign-in redirect was consumed from the URL (e.g.
   * `'PASSWORD_RECOVERY'`). Absent when the session was recovered from
   * storage or there was nothing to process.
   */
  redirectType?: string | null
  /**
   * The app-side destination passed as `returnTo` when starting the sign-in,
   * round-tripped through the flow so the callback page can navigate there.
   */
  returnTo?: string | null
  /**
   * `true` when the callback that was just consumed created a brand-new
   * account (the auth server appended `?signup=true` to the redirect). Use it
   * to branch into onboarding / welcome UX or fire a signup analytics event.
   *
   * Only social / OAuth logins signal this today — passwordless and
   * username/password callbacks always report `false`. Absent when no sign-in
   * redirect was consumed (session recovered from storage).
   */
  is_new_user?: boolean
  /**
   * Lo que la app pidió llevarse cuando arrancó el login (`appState`), ya
   * deserializado. Nunca viaja por la URL ni llega al servidor: se guarda en
   * el navegador junto al verifier de PKCE, igual que `returnTo`, y se borra
   * con él.
   *
   * Es la alternativa a meter datos propios en el `state` de OAuth, que es
   * del protocolo y no de la aplicación.
   *
   * @example
   * ```ts
   * await auth.signInWithOauthConnection({ appState: { course_key } })
   * // ...de vuelta:
   * const { appState } = await auth.handleRedirectCallback()
   * ```
   */
  appState?: unknown
}

export type UserResponse =
  | {
      data: {
        user: User
      }
      error: null
    }
  | {
      data: {
        user: null
      }
      error: AuthError
    }

export type CallRefreshTokenResult =
  | {
      session: Session
      error: null
    }
  | {
      session: null
      error: AuthError
    }
