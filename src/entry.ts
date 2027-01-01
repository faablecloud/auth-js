import {
  FaableAuthClient,
  cookieStorageAdapter,
  getSessionFromCookies
} from './FaableAuthClient'
import type { RedirectError, SignOutReason } from './FaableAuthClient'
import { createClient } from './createClient'
import {
  HoldCancelledError,
  showHoldDialog,
  solveChallenge
} from './lib/challenge'
import type {
  ChallengeDetails,
  ChallengeState,
  HoldEvidence,
  OnHoldChallenge
} from './lib/challenge'
import {
  mountChallengeWidget,
  resetChallengeWidgets
} from './lib/challenge_widget'
import type { ChallengeWidgetOptions } from './lib/challenge_widget'
import { hasPermissions, hasRoles, permissionsOf } from './lib/claims'
import { collectClientEnv, trackInteraction } from './lib/client_env'
import type { ClientEnv, Interaction } from './lib/client_env'
import {
  AuthApiError,
  AuthError,
  AuthInteractionRequiredError,
  AuthLoginRequiredError,
  AuthMfaRequiredError,
  AuthPKCEInsecureContextError,
  isAuthApiError,
  isAuthInteractionRequiredError,
  isAuthLoginRequiredError,
  isAuthMfaRequiredError,
  isAuthPKCEInsecureContextError
} from './lib/errors'
import type {
  LastUsedLoginMethod,
  LastUsedLoginMethodKind
} from './lib/last_used_storage'
import type { PendingPasswordless } from './lib/pending_passwordless'
import { hasSessionHint } from './lib/session_hint'
import { TRAP_FIELD_NAME, addTrapField, readTrapField } from './lib/trap_field'
import { Session, User } from './lib/types'
import type {
  AuthChangeEvent,
  AuthFlowType,
  AuthResponse,
  AuthResult,
  CookieOptions,
  FaableAuthClientConfig,
  GetTokenSilently,
  JwtClaims,
  LastUsedCookieOptions,
  OAuthResponse,
  ProfileField,
  ProfileUpdate,
  Provider,
  SessionHintCookieOptions,
  SignInWithOAuthConnection,
  SignOut,
  SignupLoginOptions,
  SignupParams,
  SignupResult,
  Subscription,
  SupportedStorage,
  UserConnection,
  UserCredentials,
  UserSession,
  UserSessions
} from './lib/types'
import { unwrap } from './lib/unwrap'

export {
  Session,
  User,
  FaableAuthClient,
  AuthApiError,
  AuthError,
  AuthLoginRequiredError,
  AuthInteractionRequiredError,
  AuthMfaRequiredError,
  AuthPKCEInsecureContextError,
  isAuthApiError,
  isAuthLoginRequiredError,
  isAuthInteractionRequiredError,
  isAuthMfaRequiredError,
  isAuthPKCEInsecureContextError,
  createClient,
  cookieStorageAdapter,
  getSessionFromCookies,
  unwrap,
  permissionsOf,
  hasPermissions,
  hasRoles,
  hasSessionHint,
  solveChallenge,
  showHoldDialog,
  HoldCancelledError,
  collectClientEnv,
  trackInteraction,
  addTrapField,
  readTrapField,
  TRAP_FIELD_NAME,
  mountChallengeWidget,
  resetChallengeWidgets
}

export type {
  ChallengeDetails,
  HoldEvidence,
  OnHoldChallenge,
  ClientEnv,
  Interaction,
  ChallengeState,
  ChallengeWidgetOptions,
  FaableAuthClientConfig,
  SignInWithOAuthConnection,
  AuthResponse,
  AuthResult,
  AuthChangeEvent,
  Subscription,
  SignOut,
  GetTokenSilently,
  SupportedStorage,
  CookieOptions,
  LastUsedCookieOptions,
  SessionHintCookieOptions,
  LastUsedLoginMethod,
  LastUsedLoginMethodKind,
  OAuthResponse,
  AuthFlowType,
  Provider,
  SignOutReason,
  RedirectError,
  PendingPasswordless,
  JwtClaims,
  SignupParams,
  SignupLoginOptions,
  SignupResult,
  ProfileField,
  ProfileUpdate,
  UserConnection,
  UserCredentials,
  UserSession,
  UserSessions
}
