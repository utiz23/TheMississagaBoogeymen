import type { FoActor } from '../front-office/index.js'
import { overrideCloseTalk } from './front-office-exec.js'
import type { FoTx } from './front-office.js'

// The override hook of the GM edit (front office step 1, design 8.4, B3, task F13). The GM edit
// ("Edit and approve", `saveGmContract`) closes the player's open front office talks in the SAME
// transaction, so an Accept pressed a moment later finds a state that cannot execute.
//
// Three rules, each with a test:
//   1. Migration 0093 not on live (undefined table or column): there can be no talk, so the GM
//      edit goes on. The hook runs in a SAVEPOINT, so the failed statement does not poison the
//      outer transaction.
//   2. A deadlock, a lock wait that gave up or a serialization failure: throw a clean retryable
//      error. The outer transaction rolls back, so nothing is half written. (The edit also takes
//      the execution advisory lock first, so the lock order of the edit and of an execution
//      cannot cross; this is the second line.)
//   3. Any other error is rethrown unchanged. A talk that could not be closed must stop the edit,
//      not be skipped.

/** A write that rolled back and is safe to repeat. The admin page shows a fixed "try again" text. */
export class GmEditRetryableError extends Error {
  readonly retryable = true as const
  constructor() {
    super('Another change was running at the same moment. Nothing was saved. Try again.')
    this.name = 'GmEditRetryableError'
  }
}

/** The PostgreSQL error code, from the error or from its `cause` chain (the driver may wrap it). */
export function pgErrorCode(err: unknown): string | null {
  let e: unknown = err
  for (let depth = 0; depth < 4 && typeof e === 'object' && e !== null; depth++) {
    const code = (e as { code?: unknown }).code
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) return code
    e = (e as { cause?: unknown }).cause
  }
  return null
}

const TABLE_NOT_READY = new Set(['42P01', '42703'])
const RETRYABLE = new Set(['40P01', '55P03', '40001'])

/** Runs `fn` in a savepoint of the open transaction (`tx.transaction` of the driver). */
export type Savepoint = <R>(fn: (tx: FoTx) => Promise<R>) => Promise<R>

/**
 * Closes every open talk of `playerId` (state `overridden`, the operator's private note stored,
 * one `fo_override` audit line per talk without the note). Returns the closed ids.
 */
export async function closeTalksOnGmEdit(
  savepoint: Savepoint,
  playerId: number,
  opts: { note: string | null; now: Date; actor: FoActor },
): Promise<number[]> {
  try {
    return await savepoint((sp) =>
      overrideCloseTalk(sp, playerId, { note: opts.note, now: opts.now, actor: opts.actor }),
    )
  } catch (err) {
    const code = pgErrorCode(err)
    if (code !== null && TABLE_NOT_READY.has(code)) return []
    if (code !== null && RETRYABLE.has(code)) throw new GmEditRetryableError()
    throw err
  }
}
