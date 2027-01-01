/**
 * Known error codes. Note that the server may also return other error codes
 * not included in this list (if the client library is older than the version
 * on the server).
 */
export type ErrorCode =
  | 'unexpected_failure'
  | 'validation_failed'
  | 'bad_json'
  | 'email_exists'
  | 'username_exists'
  | 'phone_exists'
  | 'bad_jwt'
  | 'not_admin'
  | 'no_authorization'
  | 'user_not_found'
  | 'session_not_found'
  | 'flow_state_not_found'
  | 'flow_state_expired'
  | 'signup_disabled'
  | 'signup_denied'
  | 'challenge_required'
  | 'challenge_invalid'
  | 'challenge_unsupported'
  // The person closed the «hold to continue» challenge (3.22): nothing was
  // sent; the call can be repeated.
  | 'challenge_cancelled'
  | 'origin_required'
  | 'origin_not_allowed'
  | 'user_banned'
  | 'provider_email_needs_verification'
  | 'invite_not_found'
  | 'bad_oauth_state'
  | 'bad_oauth_callback'
  | 'oauth_provider_not_supported'
  | 'unexpected_audience'
  | 'single_identity_not_deletable'
  | 'email_conflict_identity_not_deletable'
  | 'identity_already_exists'
  | 'email_provider_disabled'
  | 'phone_provider_disabled'
  | 'too_many_enrolled_mfa_factors'
  | 'mfa_factor_name_conflict'
  | 'mfa_factor_not_found'
  | 'mfa_ip_address_mismatch'
  | 'mfa_challenge_expired'
  | 'mfa_verification_failed'
  | 'mfa_verification_rejected'
  | 'mfa_required'
  | 'interaction_required'
  | 'insufficient_aal'
  | 'captcha_failed'
  | 'saml_provider_disabled'
  | 'manual_linking_disabled'
  | 'sms_send_failed'
  | 'email_not_confirmed'
  | 'phone_not_confirmed'
  | 'reauth_nonce_missing'
  | 'saml_relay_state_not_found'
  | 'saml_relay_state_expired'
  | 'saml_idp_not_found'
  | 'saml_assertion_no_user_id'
  | 'saml_assertion_no_email'
  | 'user_already_exists'
  | 'sso_provider_not_found'
  | 'saml_metadata_fetch_failed'
  | 'saml_idp_already_exists'
  | 'sso_domain_already_exists'
  | 'saml_entity_id_mismatch'
  | 'conflict'
  | 'provider_disabled'
  | 'user_sso_managed'
  | 'reauthentication_needed'
  | 'same_password'
  | 'reauthentication_not_valid'
  | 'otp_expired'
  | 'otp_disabled'
  | 'identity_not_found'
  | 'weak_password'
  | 'over_request_rate_limit'
  | 'over_email_send_rate_limit'
  | 'over_sms_send_rate_limit'
  | 'bad_code_verifier'
  | 'user_suspended'
  // The whole Auth tenant is switched off (403; on /oauth/token with
  // `error: invalid_grant`): no sign-in, no refresh. A refresh that gets it
  // ends the session and leaves it as the sign-out reason. Nothing was
  // deleted: when the tenant is enabled again, signing in works as before.
  | 'account_disabled'
  // Self-service account (`getCredentials` / `setPassword` / `updateProfile`).
  | 'reauth_required'
  | 'invalid_current_password'
  | 'email_not_verified'
  | 'password_too_weak'
  | 'too_many_login_attempts'
  | 'no_database_connection'
  | 'invalid_profile_field'
  // `updateProfile({ phone })`: the number does not normalise (400), or the
  // current phone is verified and only `verify-phone/start` can change it (409).
  | 'invalid_phone'
  | 'phone_change_requires_verification'

export class AuthError extends Error {
  /**
   * Error code associated with the error. Most errors coming from
   * HTTP responses will have a code, though some errors that occur
   * before a response is received will not have one present. In that
   * case {@link AuthError.status} will also be undefined.
   */
  code: ErrorCode | string | undefined

  /** HTTP status code that caused the error. */
  status: number | undefined

  protected __isAuthError = true

  constructor(message: string, status?: number, code?: string) {
    super(message)
    this.name = 'AuthError'
    this.status = status
    this.code = code
  }
}

export class CustomAuthError extends AuthError {
  name: string
  status: number

  constructor(
    message: string,
    name: string,
    status: number,
    code: string | undefined
  ) {
    super(message, status, code)
    this.name = name
    this.status = status
  }
}

export class AuthSessionMissingError extends CustomAuthError {
  constructor() {
    super('Auth session missing!', 'AuthSessionMissingError', 400, undefined)
  }
}

export function isAuthError(error: unknown): error is AuthError {
  return typeof error === 'object' && error !== null && '__isAuthError' in error
}

export class AuthApiError extends AuthError {
  status: number

  constructor(message: string, status: number, code: string | undefined) {
    super(message, status, code)
    this.name = 'AuthApiError'
    this.status = status
    this.code = code
  }
}

export function isAuthApiError(error: unknown): error is AuthApiError {
  return isAuthError(error) && error.name === 'AuthApiError'
}

/**
 * The tenant requires a second factor and this grant has no browser to send
 * the user to a challenge screen, so the server handed back a token to come
 * back with.
 *
 * Finish the sign-in with {@link FaableAuthClient.signInWithMfa}, passing the
 * `mfa_token` from this error and the code the user typed. The token is
 * single-use and short-lived, but a WRONG code does not consume it — prompt
 * again with the same token rather than restarting the whole flow.
 */
export class AuthMfaRequiredError extends CustomAuthError {
  /** Opaque token identifying the interrupted grant. */
  mfa_token: string
  /**
   * Which kinds of factor would satisfy the policy (`totp`, `webauthn`).
   * EMPTY means the user has none enrolled and must enrol one first — on the
   * hosted security page, since enrolment is not something an application can
   * do on the user's behalf.
   */
  factors: string[]

  constructor(mfa_token: string, factors: string[], message?: string) {
    super(
      message ?? 'A second factor is required to finish signing in',
      'AuthMfaRequiredError',
      403,
      'mfa_required'
    )
    this.mfa_token = mfa_token
    this.factors = factors
  }
}

export function isAuthMfaRequiredError(
  error: unknown
): error is AuthMfaRequiredError {
  return isAuthError(error) && error.name === 'AuthMfaRequiredError'
}

/**
 * The tenant sends this user to a page before letting them in (an Action's
 * `api.redirect.sendUserTo`, such as a "complete your profile" form), and the
 * sign-in was called with `skipBrowserRedirect`: navigate to `url` yourself.
 *
 * The login ends at the `redirectTo` you passed with a `?code=`, which this
 * client exchanges on that page load like any other callback. The URL works
 * once and expires in a minute: navigate to it right away, in this browser.
 */
export class AuthInteractionRequiredError extends CustomAuthError {
  /** Where to send the browser to finish the sign-in. */
  url: string

  constructor(url: string, message?: string) {
    super(
      message ?? 'This sign-in continues on another page',
      'AuthInteractionRequiredError',
      403,
      'interaction_required'
    )
    this.url = url
  }
}

export function isAuthInteractionRequiredError(
  error: unknown
): error is AuthInteractionRequiredError {
  return isAuthError(error) && error.name === 'AuthInteractionRequiredError'
}

export class AuthImplicitGrantRedirectError extends CustomAuthError {
  details: { error: string; code: string } | null = null
  constructor(
    message: string,
    details: { error: string; code: string } | null = null
  ) {
    super(message, 'AuthImplicitGrantRedirectError', 500, undefined)
    this.details = details
  }

  toJSON() {
    return {
      name: this.name,
      message: this.message,
      status: this.status,
      details: this.details
    }
  }
}

/**
 * A silent authentication could not produce a token without showing a login
 * screen: there is no session to refresh and either the caller opted out of
 * the `prompt=none` navigation, the runtime cannot navigate (no browser), or
 * the auth server already answered `login_required` on this page load.
 * `code` carries the OIDC error (`login_required`, `interaction_required`,
 * `consent_required`, `account_selection_required`).
 */
export class AuthLoginRequiredError extends CustomAuthError {
  constructor(code: string = 'login_required', message?: string) {
    super(
      message ?? `Silent authentication failed: ${code}`,
      'AuthLoginRequiredError',
      401,
      code
    )
  }
}

export function isAuthLoginRequiredError(
  error: unknown
): error is AuthLoginRequiredError {
  return isAuthError(error) && error.name === 'AuthLoginRequiredError'
}

/**
 * PKCE cannot be done here: no SHA-256 (WebCrypto's `crypto.subtle` only
 * exists in a secure context — HTTPS or localhost) and no `crypto` passed to
 * createClient. Thrown before anything is stored or any redirect: the server
 * only accepts S256, so a `plain` challenge would just fail at `/authorize`
 * with a message that does not say why.
 */
export class AuthPKCEInsecureContextError extends CustomAuthError {
  constructor() {
    super(
      'PKCE needs SHA-256, and WebCrypto is only available in a secure context: serve this page over HTTPS (or localhost), or pass `crypto` to createClient outside a browser.',
      'AuthPKCEInsecureContextError',
      400,
      'pkce_requires_secure_context'
    )
  }
}

export function isAuthPKCEInsecureContextError(
  error: unknown
): error is AuthPKCEInsecureContextError {
  return isAuthError(error) && error.name === 'AuthPKCEInsecureContextError'
}

export class AuthPKCEGrantCodeExchangeError extends CustomAuthError {
  details: { error: string; code: string } | null = null

  constructor(
    message: string,
    details: { error: string; code: string } | null = null
  ) {
    super(message, 'AuthPKCEGrantCodeExchangeError', 500, undefined)
    this.details = details
  }

  toJSON() {
    return {
      name: this.name,
      message: this.message,
      status: this.status,
      details: this.details
    }
  }
}

export class AuthUnknownError extends AuthError {
  originalError: unknown

  constructor(message: string, originalError: unknown) {
    super(message)
    this.name = 'AuthUnknownError'
    this.originalError = originalError
  }
}

export class AuthInvalidTokenResponseError extends CustomAuthError {
  constructor() {
    super(
      'Auth session or user missing',
      'AuthInvalidTokenResponseError',
      500,
      undefined
    )
  }
}

export class AuthRetryableFetchError extends CustomAuthError {
  constructor(message: string, status: number) {
    super(message, 'AuthRetryableFetchError', status, undefined)
  }
}

export function isAuthRetryableFetchError(
  error: unknown
): error is AuthRetryableFetchError {
  return isAuthError(error) && error.name === 'AuthRetryableFetchError'
}
