import type { ControlResult } from '@eanhl/db/queries'
import type { FoActor, UndoResult } from '@eanhl/db/front-office'
import { namesMatch } from './confirm.ts'

/**
 * The actions of /admin/front-office, written so a test can drive them (`actions.ts` passes the
 * real admin check and the real queries). The rules, as on the Press Box pages:
 *   - `requireAdmin` runs first, before anything else. A caller who is not the admin changes
 *     nothing and reads nothing.
 *   - Input is checked before any query. Anything odd is `bad_input`.
 *   - A database error is a fixed notice (`db_error`), never a thrown error and never a success:
 *     the page then shows the state the database really holds.
 *   - Every change goes through one query that writes its own `fo_*` audit line in the same
 *     transaction.
 *   - FO3: Undo and Reopen of the operator's OWN player need the player's name typed.
 *   - Notice texts are fixed. Nothing from the request is echoed.
 */

export const SWITCH_NAMES = ['talks_on', 'goals_on', 'deadline_on'] as const
export type SwitchName = (typeof SWITCH_NAMES)[number]

type DbResult<T> = Promise<T>

export interface FoBoxDeps {
  /** Throws (a redirect) when the caller is not the admin. */
  requireAdmin(): Promise<FoActor>
  now(): Date
  setSwitch(a: { which: SwitchName; on: boolean; actor: FoActor; now: Date }): DbResult<void>
  /** False when the settings row is missing. */
  setLimits(a: {
    talkCapUsd: number
    monthCapUsd: number
    roundCap: number
    actor: FoActor
    now: Date
  }): DbResult<boolean>
  /** The owner and state of a talk (nothing private), or null. */
  findTalk(
    talkId: number,
  ): DbResult<{ playerId: number; gamertag: string; name?: string; state: string } | null>
  freezeTalk(a: { talkId: number; actor: FoActor; now: Date }): DbResult<ControlResult>
  resumeTalk(a: { talkId: number; actor: FoActor; now: Date }): DbResult<ControlResult>
  abortTalk(a: { talkId: number; actor: FoActor; now: Date }): DbResult<ControlResult>
  undoTalk(a: { talkId: number; actor: FoActor }, now: Date): DbResult<UndoResult>
  reopenTalk(a: { talkId: number; actor: FoActor; now: Date }): DbResult<ControlResult>
  /** The running club season's id, or null. */
  currentSeasonId(now: Date): DbResult<number | null>
  isRosterMember(playerId: number): DbResult<boolean>
  setNoSign(a: {
    playerId: number
    clubSeasonId: number
    note: string | null
    actor: FoActor
    now: Date
  }): DbResult<void>
  clearNoSign(a: {
    playerId: number
    clubSeasonId: number
    actor: FoActor
    now: Date
  }): DbResult<boolean>
}

export type FoNotice = { ok: true; code: string } | { ok: false; code: string }

/** Text of every notice. Fixed: nothing from the request is put into any of them. */
export const FO_NOTICE_TEXT: Readonly<Record<string, string>> = {
  sw_talks_on_on: 'Talks are ON. A player can now open talks with the front office.',
  sw_talks_on_off: 'Talks are OFF. No new talk opens and no model call is made for a talk.',
  sw_goals_on_on: 'Goals are ON. Season goals can be proposed and checked.',
  sw_goals_on_off: 'Goals are OFF. No goal is proposed or checked.',
  sw_deadline_on_on: 'The deadline default is ON. It acts only at the deadline.',
  sw_deadline_on_off: 'The deadline default is OFF. No player is signed at the deadline.',
  limits_saved: 'The limits are saved.',
  frozen: 'The talk is frozen. Nothing moves and no model call is made until you resume it.',
  resumed: 'The talk is resumed.',
  aborted: 'The talk is aborted. The player keeps his current deal.',
  undone:
    'The deal is undone. The earlier deal is the approved deal again. The front office will announce it.',
  undone_already: 'That deal was already undone. Nothing changed.',
  reopened:
    'The talk is reopened. The player may open talks with the front office again this season. Nothing else changed.',
  no_sign_added: 'The player will not be signed at the deadline.',
  no_sign_cleared: 'The "do not sign" flag is removed.',
  no_sign_missing: 'That player had no "do not sign" flag.',
  bad_input: 'Nothing changed: the form was not complete or a value was not valid.',
  db_error: 'Nothing was saved: the database did not answer. Check the page, then try again.',
  not_found: 'That talk does not exist.',
  wrong_state: 'The talk is not in a state where that action works. Nothing changed.',
  not_executed: 'Only a deal the front office signed can be undone. Nothing changed.',
  not_current:
    'That deal is no longer the approved deal (a newer deal was set). Nothing was undone.',
  base_unavailable: 'The earlier deal cannot come back. Nothing was undone.',
  name_mismatch:
    'This is your own deal. Type your player name exactly in the box to confirm. Nothing changed.',
  no_season: 'No club season is running, so no flag can be set.',
  not_member: 'That player is not a current team member. Nothing changed.',
  no_settings: 'The settings row is missing. Nothing was saved.',
}

/** Codes that are good news (the page uses a calm box for them, an alert box for the rest). */
export function isOkNotice(code: string): boolean {
  return (
    code.startsWith('sw_') ||
    [
      'limits_saved',
      'frozen',
      'resumed',
      'aborted',
      'undone',
      'undone_already',
      'reopened',
      'no_sign_added',
      'no_sign_cleared',
    ].includes(code)
  )
}

export function foNoticeFromQuery(value: string | undefined): string | null {
  return value !== undefined && Object.prototype.hasOwnProperty.call(FO_NOTICE_TEXT, value)
    ? value
    : null
}

// ── input ────────────────────────────────────────────────────────────────────

const str = (form: FormData, key: string): string | null => {
  const v = form.get(key)
  return typeof v === 'string' ? v : null
}

/** A plain positive whole number, up to 9 digits. No spaces, no sign, no exponent. */
function id(form: FormData, key: string): number | null {
  const v = str(form, key)
  if (v === null || !/^\d{1,9}$/.test(v)) return null
  const n = Number(v)
  return n > 0 ? n : null
}

/** Money with at most two decimals, inside [0, max]. */
function usd(form: FormData, key: string, max: number): number | null {
  const v = str(form, key)
  if (v === null || !/^\d{1,4}(\.\d{1,2})?$/.test(v)) return null
  const n = Number(v)
  return n >= 0 && n <= max ? n : null
}

const NOTE_MAX = 500
const bad: FoNotice = { ok: false, code: 'bad_input' }
const dbError: FoNotice = { ok: false, code: 'db_error' }

/** Runs a database step; an error becomes the fixed `db_error` notice (never a success). */
async function guarded(step: () => Promise<FoNotice>): Promise<FoNotice> {
  try {
    return await step()
  } catch {
    return dbError
  }
}

// ── the boxes ────────────────────────────────────────────────────────────────

/** One of the three switches: OFF by default; the form says the exact value wanted. */
export async function setSwitchBox(form: FormData, deps: FoBoxDeps): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const which = SWITCH_NAMES.find((s) => s === str(form, 'which'))
  const raw = str(form, 'on')
  if (which === undefined || (raw !== '1' && raw !== '0')) return bad
  const on = raw === '1'
  return guarded(async () => {
    await deps.setSwitch({ which, on, actor, now: deps.now() })
    return { ok: true, code: `sw_${which}_${on ? 'on' : 'off'}` }
  })
}

/** The talk cap, the month cap and the round cap (the ranges of the database CHECK). */
export async function setLimitsBox(form: FormData, deps: FoBoxDeps): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const talkCapUsd = usd(form, 'talkCapUsd', 100)
  const monthCapUsd = usd(form, 'monthCapUsd', 1000)
  const roundRaw = str(form, 'roundCap')
  const roundCap = roundRaw !== null && /^\d{1,2}$/.test(roundRaw) ? Number(roundRaw) : null
  if (talkCapUsd === null || monthCapUsd === null || roundCap === null) return bad
  if (roundCap < 1 || roundCap > 30) return bad
  return guarded(async () => {
    const saved = await deps.setLimits({
      talkCapUsd,
      monthCapUsd,
      roundCap,
      actor,
      now: deps.now(),
    })
    return saved ? { ok: true, code: 'limits_saved' } : { ok: false, code: 'no_settings' }
  })
}

type ControlName = 'freezeTalk' | 'resumeTalk' | 'abortTalk'

async function control(
  form: FormData,
  deps: FoBoxDeps,
  run: ControlName,
  okCode: 'frozen' | 'resumed' | 'aborted',
): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const talkId = id(form, 'talkId')
  if (talkId === null) return bad
  return guarded(async () => {
    const result = await deps[run]({ talkId, actor, now: deps.now() })
    return result.ok ? { ok: true, code: okCode } : { ok: false, code: result.code }
  })
}

export const freezeTalkBox = (form: FormData, deps: FoBoxDeps) =>
  control(form, deps, 'freezeTalk', 'frozen')
export const resumeTalkBox = (form: FormData, deps: FoBoxDeps) =>
  control(form, deps, 'resumeTalk', 'resumed')
export const abortTalkBox = (form: FormData, deps: FoBoxDeps) =>
  control(form, deps, 'abortTalk', 'aborted')

/**
 * Undo a deal the front office signed. Only an `executed` talk (or one already `reversed`) is
 * undone, so a deal the GM set is never touched here. FO3: on your own deal the typed name must
 * match before anything is written.
 */
export async function undoTalkBox(form: FormData, deps: FoBoxDeps): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const talkId = id(form, 'talkId')
  if (talkId === null) return bad
  return guarded(async () => {
    const talk = await deps.findTalk(talkId)
    if (talk === null) return { ok: false, code: 'not_found' }
    if (talk.state !== 'executed' && talk.state !== 'reversed')
      return { ok: false, code: 'not_executed' }
    if (actor.playerId !== null && talk.playerId === actor.playerId) {
      // FO3: the site name or the gamertag both confirm (the page shows the site name).
      const typed = str(form, 'confirmName')
      if (
        !namesMatch(typed, talk.gamertag) &&
        !(talk.name !== undefined && namesMatch(typed, talk.name))
      )
        return { ok: false, code: 'name_mismatch' }
    }
    const result = await deps.undoTalk({ talkId, actor }, deps.now())
    if (!result.ok) return { ok: false, code: result.code }
    return { ok: true, code: result.already ? 'undone_already' : 'undone' }
  })
}

/**
 * Reopen talks (operator decision 2026-12-03): after an Undo or a GM override the player may
 * negotiate again this season, but only when you press this. Only a `reversed` or `overridden`
 * talk; FO3: on your own player the typed name must match before anything is written.
 */
export async function reopenTalkBox(form: FormData, deps: FoBoxDeps): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const talkId = id(form, 'talkId')
  if (talkId === null) return bad
  return guarded(async () => {
    const talk = await deps.findTalk(talkId)
    if (talk === null) return { ok: false, code: 'not_found' }
    if (talk.state !== 'reversed' && talk.state !== 'overridden')
      return { ok: false, code: 'wrong_state' }
    if (actor.playerId !== null && talk.playerId === actor.playerId) {
      // FO3: the site name or the gamertag both confirm (the page shows the site name).
      const typed = str(form, 'confirmName')
      if (
        !namesMatch(typed, talk.gamertag) &&
        !(talk.name !== undefined && namesMatch(typed, talk.name))
      )
        return { ok: false, code: 'name_mismatch' }
    }
    const result = await deps.reopenTalk({ talkId, actor, now: deps.now() })
    return result.ok ? { ok: true, code: 'reopened' } : { ok: false, code: result.code }
  })
}

/** Do not sign at the deadline, for the running club season, with a private note. */
export async function addNoSignBox(form: FormData, deps: FoBoxDeps): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const playerId = id(form, 'playerId')
  const rawNote = str(form, 'note')
  if (playerId === null) return bad
  if (rawNote !== null && rawNote.length > NOTE_MAX) return bad
  const note = rawNote === null || rawNote.trim() === '' ? null : rawNote.trim()
  return guarded(async () => {
    const now = deps.now()
    const clubSeasonId = await deps.currentSeasonId(now)
    if (clubSeasonId === null) return { ok: false, code: 'no_season' }
    if (!(await deps.isRosterMember(playerId))) return { ok: false, code: 'not_member' }
    await deps.setNoSign({ playerId, clubSeasonId, note, actor, now })
    return { ok: true, code: 'no_sign_added' }
  })
}

export async function clearNoSignBox(form: FormData, deps: FoBoxDeps): Promise<FoNotice> {
  const actor = await deps.requireAdmin()
  const playerId = id(form, 'playerId')
  if (playerId === null) return bad
  return guarded(async () => {
    const now = deps.now()
    const clubSeasonId = await deps.currentSeasonId(now)
    if (clubSeasonId === null) return { ok: false, code: 'no_season' }
    const removed = await deps.clearNoSign({ playerId, clubSeasonId, actor, now })
    return removed ? { ok: true, code: 'no_sign_cleared' } : { ok: false, code: 'no_sign_missing' }
  })
}
