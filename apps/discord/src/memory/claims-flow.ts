import {
  MEMORY_LIMITS,
  claimDedupeKey,
  type ClaimData,
  type ClaimSourceKind,
  type MemoryEventDraft,
  type PressLevel,
  type ReporterId,
} from '@eanhl/db/news'
import type { ClaimStatementRow, PressRosterEntry } from '@eanhl/db/queries'
import { crudeHit } from '../news/crude.ts'
import { blockedRosterNames } from '../press/background-ask.ts'
import type { Recorder } from '../press/asker.ts'
import { extrasBudgetLeft } from '../press/rules.ts'
import type { ModelCall } from '../news/writer.ts'
import { dropDuplicateClaims, knownClaimsOf } from './claims-dedupe.ts'
import { extractClaims, type ExtractedClaim } from './claims-extract.ts'

/**
 * The per-answer claim flow (memory step 2, plan C5): the gates, the budget, one extraction call,
 * the events and the "done" marker. Called where a press answer is stored (scrum, interview,
 * reply) and by the catch-up CLI. Gate order and markers:
 *   joke / unusable / test / refused / no player id : no call, no marker (`ineligible`)
 *   crude answer, owner unknown or "Leave me out"   : no call, marker `skipped` (permanent)
 *   switch `claims_extract` OFF                     : no call, no marker
 *   extras budget spent                             : no call, no marker (a later run retries)
 *   call failed / refused / unreadable              : marker `failed` (retried by the CLI)
 * A claim whose text the player already has (from another answer) is not stored again; the answer
 * is still marked `done`.
 * Never throws.
 */

export interface ClaimStore {
  /** `claims_extract` switch; false on any failure. */
  claimSwitchOn(): Promise<boolean>
  insertClaimEvents(drafts: MemoryEventDraft[]): Promise<{ inserted: number; existing: number }>
  /** 'failed' adds 1 to `attempts`. */
  markClaimRun(a: {
    source: ClaimSourceKind
    answerId: number
    status: 'done' | 'skipped' | 'failed'
    claims: number
  }): Promise<void>
  listPressRoster(): Promise<PressRosterEntry[]>
  monthNewsSpendUsd(now: Date): Promise<number>
  /**
   * The claim texts these players already have (not expired). Optional so an old fake store still
   * works; the database store has it, and without it no cross-answer duplicate is detected.
   */
  listClaimStatements?(playerIds: number[], now: Date): Promise<ClaimStatementRow[]>
}

export interface ClaimAnswer {
  source: ClaimSourceKind
  answerId: number
  playerId: number | null
  night: string
  at: Date
  reporter: ReporterId | null
  question: string
  answer: string
  usability: 'usable' | 'joke' | 'unusable'
  isTest: boolean
  refused: boolean
  forbiddenNames: readonly string[]
}

export interface ClaimFlowDeps {
  call: ModelCall
  now(): Date
  log(m: string): void
  store: ClaimStore
  monthlyLimitUsd: number
  record: Recorder
}

const DAY_MS = 86_400_000

/** The events of the accepted claims: one `claim` row each, trust `claim`, not yet checked. */
export function claimDrafts(
  a: ClaimAnswer,
  owner: { playerId: number; name: string },
  claims: ExtractedClaim[],
): MemoryEventDraft[] {
  return claims.map((c, index) => {
    const data: ClaimData = {
      statement: c.statement,
      check: c.check,
      sourceKind: a.source,
      answerId: a.answerId,
      index,
      reporter: a.reporter,
      result: 'unchecked',
      checkedAt: null,
      contradictedAt: null,
      evidence: null,
    }
    return {
      dedupeKey: claimDedupeKey(a.source, a.answerId, index),
      kind: 'claim',
      source: 'press_answer',
      trust: 'claim',
      occurredAt: a.at,
      night: a.night,
      matchId: null,
      gameTitleId: null,
      subjectPlayerIds: [owner.playerId],
      subjectClub: false,
      subjectReporter: null,
      summary: Array.from(`${owner.name} says ${c.statement}`).slice(0, 240).join(''),
      data: data as unknown as Record<string, unknown>,
      importance: c.check.kind !== 'none' ? 3 : 2,
      expiresAt: new Date(a.at.getTime() + MEMORY_LIMITS.claimDays * DAY_MS),
    }
  })
}

/**
 * The pure gates. `ineligible`: this answer is never mined and needs no marker. `skip`: a
 * permanent reason, mark it `skipped`. `owner` is the roster entry of the speaker (undefined =
 * not a known member).
 */
export function claimGate(
  a: ClaimAnswer,
  owner: { pressLevel: PressLevel } | undefined,
): 'ok' | 'ineligible' | 'skip' {
  if (a.usability !== 'usable' || a.isTest || a.refused || a.playerId === null) return 'ineligible'
  if (crudeHit(a.answer)) return 'skip'
  if (owner === undefined || owner.pressLevel === 'out') return 'skip'
  return 'ok'
}

/** A marker write that never throws (a failed marker only means a later retry). */
async function mark(
  deps: ClaimFlowDeps,
  a: ClaimAnswer,
  status: 'done' | 'skipped' | 'failed',
  claims: number,
): Promise<void> {
  try {
    await deps.store.markClaimRun({ source: a.source, answerId: a.answerId, status, claims })
  } catch (err: unknown) {
    deps.log(
      `[memory] claims: marker not written (${err instanceof Error ? err.message : String(err)})`,
    )
  }
}

/**
 * One answer in, 0 to 3 `claim` events out. Returns the number of NEW claim rows, or null when
 * nothing was mined (gate, switch, budget, failure). Never throws.
 */
export async function finishClaimsForAnswer(
  deps: ClaimFlowDeps,
  a: ClaimAnswer,
): Promise<{ claims: number } | null> {
  try {
    // Stage 1: gates that need no lookup (the owner is checked after the switch).
    const pre = claimGate(a, { pressLevel: 'full' })
    if (pre === 'ineligible') return null
    if (pre === 'skip') {
      await mark(deps, a, 'skipped', 0)
      return null
    }
    if (!(await deps.store.claimSwitchOn())) return null
    const roster = await deps.store.listPressRoster()
    const owner = roster.find((r) => r.playerId === a.playerId)
    if (claimGate(a, owner) !== 'ok' || owner === undefined) {
      await mark(deps, a, 'skipped', 0)
      return null
    }
    const now = deps.now()
    if (!extrasBudgetLeft(await deps.store.monthNewsSpendUsd(now), deps.monthlyLimitUsd)) {
      deps.log('[memory] claims: extras budget spent, no claim extracted')
      return null
    }
    const res = await extractClaims(
      deps.call,
      {
        ownerName: owner.name,
        blockedNames: [...a.forbiddenNames, ...blockedRosterNames(roster, [owner.playerId], true)],
        question: a.question,
        answer: a.answer,
      },
      deps.record,
    )
    if (!res.ok) {
      await mark(deps, a, 'failed', 0)
      return null
    }
    if (res.claims.length === 0) {
      await mark(deps, a, 'done', 0)
      return { claims: 0 }
    }
    // Duplicates are dropped AFTER the drafts are built, so a kept claim keeps its own index (and
    // its dedupe key) if the answer is ever mined again.
    const all = claimDrafts(a, { playerId: owner.playerId, name: owner.name }, res.claims)
    const known = knownClaimsOf(
      deps.store.listClaimStatements
        ? await deps.store.listClaimStatements([owner.playerId], now)
        : [],
    )
    const { keep, dropped } = dropDuplicateClaims(all, known)
    if (keep.length === 0) {
      await mark(deps, a, 'done', 0)
      deps.log(
        `[memory] claims: ${String(dropped.length)} duplicate of a claim the player already has, none stored (${a.source} answer ${String(a.answerId)})`,
      )
      return { claims: 0 }
    }
    const r = await deps.store.insertClaimEvents(keep)
    await mark(deps, a, 'done', r.inserted + r.existing)
    deps.log(
      `[memory] claims: ${String(r.inserted)} new, ${String(r.existing)} already stored, ${String(dropped.length)} duplicate text skipped (${a.source} answer ${String(a.answerId)})`,
    )
    return { claims: r.inserted }
  } catch (err: unknown) {
    deps.log(
      `[memory] claims: answer step failed (${err instanceof Error ? err.message : String(err)})`,
    )
    await mark(deps, a, 'failed', 0)
    return null
  }
}
