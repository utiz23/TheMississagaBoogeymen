import { finishClaimsForAnswer, type ClaimAnswer, type ClaimStore } from '../memory/claims-flow.ts'
import type { PressConfig } from './config.ts'
import type { PressDeps, PressStore } from './pass.ts'
import { pressRecorder } from './question.ts'

/**
 * The claim flow's hook for the press paths (memory step 2, plan C9). The claim methods are not
 * part of `PressStore`: they ride on the same object (`pressDbStore` spreads `claimsDbStore` from
 * claims-db.ts, which holds the database import so tests never load it) and are found by
 * `claimStoreOf`. A store without them (an old fake in a test, a
 * press service built before migration 0092) mines no claim: every hook then does nothing (fail
 * closed).
 */
const METHODS: readonly (keyof ClaimStore)[] = [
  'claimSwitchOn',
  'insertClaimEvents',
  'markClaimRun',
  'listPressRoster',
  'monthNewsSpendUsd',
]

/** The press store as a claim store, or null when it has no claim methods. */
export function claimStoreOf(store: PressStore): (PressStore & ClaimStore) | null {
  const s = store as PressStore & Partial<Record<keyof ClaimStore, unknown>>
  return METHODS.every((m) => typeof s[m] === 'function')
    ? (store as PressStore & ClaimStore)
    : null
}

/**
 * The one hook the three answer paths call, after the answer is stored and the background step is
 * done. It never changes the flow and never throws: no claim store, a switch that is OFF, a gate, a
 * model failure and any error in the flow all end here as nothing. With `claims_extract` OFF (the
 * default) the only call is the switch read.
 */
export async function mineAnswerClaims(
  deps: PressDeps,
  config: PressConfig,
  answer: ClaimAnswer,
): Promise<void> {
  try {
    const store = claimStoreOf(deps.store)
    if (store === null) return
    await finishClaimsForAnswer(
      {
        call: deps.call,
        now: deps.now,
        log: deps.log,
        store,
        monthlyLimitUsd: config.monthlyLimitUsd,
        record: pressRecorder(deps.store),
      },
      answer,
    )
  } catch (err: unknown) {
    try {
      deps.log(`[press] claims: hook failed (${err instanceof Error ? err.message : String(err)})`)
    } catch {
      // A broken logger must not break the answer either.
    }
  }
}

/** The claim work that was started and has not finished yet (one process; tests await it). */
const pending = new Set<Promise<void>>()

/**
 * Starts `mineAnswerClaims` WITHOUT waiting for it: the answer path goes on at once, so the model
 * call never delays the follow-up, the next question or any other message a player sees. The work
 * runs detached; its errors are already swallowed inside, and the `catch` here is a second guard.
 * The promises are tracked only so tests can await them (`claimWorkIdle`).
 */
export function startAnswerClaims(deps: PressDeps, config: PressConfig, answer: ClaimAnswer): void {
  const p: Promise<void> = mineAnswerClaims(deps, config, answer).catch(() => undefined)
  pending.add(p)
  void p.finally(() => pending.delete(p))
}

/** Resolves when every claim job started so far has finished (tests only). */
export async function claimWorkIdle(): Promise<void> {
  while (pending.size > 0) await Promise.all([...pending])
}
