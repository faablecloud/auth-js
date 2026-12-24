/**
 * Proof-of-work challenge for signups and passwordless codes.
 *
 * Since auth-js 3.7 the solver lives in `@faable/challenge` (Faable
 * Challenge's browser package, faablecloud/challenge-js), bundled here: one
 * implementation for Faable Auth's signups and for any form a Challenge site
 * protects. This module keeps auth-js's import paths and public names.
 *
 * When a client's signup protection asks for it, Faable Auth answers
 * `/passwordless/start` or `/dbconnections/signup` with `428
 * challenge_required` and a challenge in `details`; `postWithChallenge`
 * solves it and repeats the request with `challenge: { id, nonce }`.
 *
 * Since 3.22 the challenge can also be `kind: 'hold'` (a client with
 * `signup_manual_challenge: 'high_band'`, on a risky signup): the person holds
 * a button for `hold_ms` while the proof of work runs. auth-js shows its own
 * dialog unless the app passes `onHoldChallenge`. The 3.22 version is what
 * tells Faable Auth that this library can ask for the hold.
 */
import { HoldCancelledError, postWithChallenge } from '@faable/challenge'
import type {
  ChallengeDetails,
  ChallengeState,
  HoldEvidence
} from '@faable/challenge'

export {
  CHALLENGE_EVENT,
  HoldCancelledError,
  isChallengeDetails,
  postWithChallenge,
  showHoldDialog,
  solveChallenge
} from '@faable/challenge'
export type {
  ChallengeDetails,
  ChallengeState,
  HoldEvidence,
  SolveOptions
} from '@faable/challenge'

/**
 * Asks the person to hold a button for `challenge.hold_ms` and resolves with
 * the press (`createPress(...).done()` of `@faable/challenge` measures it).
 * Reject with {@link HoldCancelledError} when they close it: the call then
 * returns the error code `challenge_cancelled`.
 */
export type OnHoldChallenge = (
  challenge: ChallengeDetails
) => Promise<HoldEvidence>

type PostResult = {
  data?: unknown
  error?: unknown
  status?: number
  code?: string
}

/** The person closed the hold challenge: nothing was sent. */
export const CHALLENGE_CANCELLED = 'challenge_cancelled'

const isCancelled = (e: unknown): boolean =>
  e instanceof HoldCancelledError ||
  (e as { code?: unknown } | null)?.code === CHALLENGE_CANCELLED

/**
 * `postWithChallenge` for signup and passwordless: a cancelled hold comes back
 * as a result (`428 challenge_cancelled`, the challenge is still required)
 * instead of a thrown error, so callers keep the `{ data, error }` contract.
 */
export const sendWithChallenge = async <R extends PostResult>(
  send: Parameters<typeof postWithChallenge<R>>[0],
  onChallenge?: (state: ChallengeState) => void,
  onHold?: OnHoldChallenge
): Promise<R> => {
  try {
    return await postWithChallenge(send, onChallenge, onHold ? { onHold } : {})
  } catch (e) {
    if (!isCancelled(e)) throw e
    return {
      data: null,
      error: 'The challenge was cancelled',
      status: 428,
      code: CHALLENGE_CANCELLED
    } as R
  }
}
