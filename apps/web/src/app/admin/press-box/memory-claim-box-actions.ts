import type { MemoryAdminResult, PressBoxActor } from '@eanhl/db/queries'

/**
 * The claim actions of the Press Box memory page (bot memory, step 2, plan task C12): confirm or
 * reject a stored claim, add an event the GM types, set one of the two claim switches. Written so
 * a test can drive them (the server actions in `memory-actions.ts` pass the real admin check and
 * the real queries). The rules are the same as in `memory-box-actions.ts`: `requireAdmin` runs
 * first, before anything else (it throws a redirect for a non-admin and then nothing else runs);
 * a bad field changes nothing and runs no query; each change is ONE query that writes its audit
 * line in the same transaction; a failed query (migration 0092 not applied, database down) becomes
 * a fixed notice and never an error page; nothing from the request is echoed back.
 */
export interface ClaimBoxDeps {
  /** The admin check: throws (a redirect) when the caller is not the admin. */
  requireAdmin(): Promise<PressBoxActor>
  now(): Date
  decideClaimWithAudit(args: {
    eventId: number
    action: 'confirm' | 'reject'
    actor: PressBoxActor
    now: Date
  }): Promise<MemoryAdminResult>
  addMemoryEventWithAudit(args: {
    playerIds: number[]
    text: string
    importance: 1 | 2 | 3 | 4 | 5
    expiresInDays: number | null
    actor: PressBoxActor
    now: Date
  }): Promise<MemoryAdminResult>
  setClaimSwitchWithAudit(args: {
    part: 'extract' | 'to_writers'
    on: boolean
    actor: PressBoxActor
    now: Date
  }): Promise<void>
}

export type ClaimOkCode =
  | 'claim_confirmed'
  | 'claim_rejected'
  | 'event_added'
  | 'claims_extract_on'
  | 'claims_extract_off'
  | 'claims_writers_on'
  | 'claims_writers_off'

export type ClaimErrorCode =
  | 'bad_input'
  | 'not_found'
  | 'not_a_claim'
  | 'bad_text'
  | 'crude'
  | 'bad_players'
  | 'out'
  | 'failed'

export type ClaimNotice = { ok: true; code: ClaimOkCode } | { ok: false; code: ClaimErrorCode }

const bad: ClaimNotice = { ok: false, code: 'bad_input' }
const failed: ClaimNotice = { ok: false, code: 'failed' }

const field = (form: FormData, name: string): string | null => {
  const v = form.get(name)
  return typeof v === 'string' ? v : null
}

/** A positive integer of up to 10 digits, else null. */
function idOf(raw: string | null): number | null {
  if (raw === null || !/^[1-9]\d{0,9}$/.test(raw)) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) ? n : null
}

/** Longest event text; the same limit as the database CHECK and `MEMORY_EVENT_TEXT_MAX`. */
export const CLAIM_EVENT_TEXT_MAX = 240
const EVENT_DAYS_MAX = 365

export async function decideClaimBox(form: FormData, deps: ClaimBoxDeps): Promise<ClaimNotice> {
  const actor = await deps.requireAdmin()
  const action = field(form, 'action')
  const id = idOf(field(form, 'id'))
  if ((action !== 'confirm' && action !== 'reject') || id === null) return bad
  try {
    const r = await deps.decideClaimWithAudit({ eventId: id, action, actor, now: deps.now() })
    if (!r.ok) return { ok: false, code: r.code }
    return { ok: true, code: action === 'confirm' ? 'claim_confirmed' : 'claim_rejected' }
  } catch {
    return failed
  }
}

export async function addEventBox(form: FormData, deps: ClaimBoxDeps): Promise<ClaimNotice> {
  const actor = await deps.requireAdmin()
  const playerId = idOf(field(form, 'player'))
  if (playerId === null) return { ok: false, code: 'bad_players' }
  const text = (field(form, 'text') ?? '').trim()
  if (text.length < 1 || text.length > CLAIM_EVENT_TEXT_MAX) return { ok: false, code: 'bad_text' }
  const importanceRaw = field(form, 'importance')
  if (importanceRaw === null || !/^[1-5]$/.test(importanceRaw)) return bad
  const importance = Number(importanceRaw) as 1 | 2 | 3 | 4 | 5
  // Days to keep: empty means no expiry; otherwise a whole number of days, 0 to 365.
  const daysRaw = (field(form, 'days') ?? '').trim()
  let expiresInDays: number | null = null
  if (daysRaw !== '') {
    if (!/^\d{1,3}$/.test(daysRaw) || Number(daysRaw) > EVENT_DAYS_MAX) return bad
    expiresInDays = Number(daysRaw)
  }
  try {
    const r = await deps.addMemoryEventWithAudit({
      playerIds: [playerId],
      text,
      importance,
      expiresInDays,
      actor,
      now: deps.now(),
    })
    return r.ok ? { ok: true, code: 'event_added' } : { ok: false, code: r.code }
  } catch {
    return failed
  }
}

export async function setClaimSwitchBox(form: FormData, deps: ClaimBoxDeps): Promise<ClaimNotice> {
  const actor = await deps.requireAdmin()
  const part = field(form, 'part')
  const raw = field(form, 'on')
  if ((part !== 'extract' && part !== 'to_writers') || (raw !== '0' && raw !== '1')) return bad
  const on = raw === '1'
  try {
    await deps.setClaimSwitchWithAudit({ part, on, actor, now: deps.now() })
  } catch {
    return failed
  }
  if (part === 'extract') return { ok: true, code: on ? 'claims_extract_on' : 'claims_extract_off' }
  return { ok: true, code: on ? 'claims_writers_on' : 'claims_writers_off' }
}

/** What the memory page says for each claim notice (fixed text only: nothing from the request). */
export const CLAIM_NOTICE_TEXT: Readonly<Record<string, string>> = {
  claim_confirmed:
    'Claim confirmed. It is now the GM word: the bots may say it as a fact once memory to writers is on.',
  claim_rejected: 'Claim rejected. No bot will use it or any storyline built from it.',
  event_added: 'Event added to the journal.',
  claims_extract_on:
    'Claim extraction is ON. Each usable press answer now costs one small model call.',
  claims_extract_off: 'Claim extraction is OFF. No model call is made for claims.',
  claims_writers_on:
    'Claims to writers is ON. From the next post, article, scrum, interview or reply, stored claims reach the reporters as "says" lines.',
  claims_writers_off: 'Claims to writers is OFF. No claim line reaches any reporter.',
  bad_input: 'Nothing changed: the form was not complete.',
  not_found: 'Nothing changed: that claim no longer exists.',
  not_a_claim: 'Nothing changed: that row is not a claim.',
  bad_text: 'Nothing changed: the event text must be 1 to 240 characters of plain text.',
  crude: 'Nothing changed: the event text holds a word the bots may not use.',
  bad_players: 'Nothing changed: pick one player from the list.',
  out: 'Nothing changed: a player on "Leave me out" cannot be in an event, and the text cannot name one.',
  failed:
    'Nothing changed: the claims tables could not be written. Migration 0092 may not be applied yet.',
}

export const CLAIM_NOTICE_OK: ReadonlySet<string> = new Set<ClaimOkCode>([
  'claim_confirmed',
  'claim_rejected',
  'event_added',
  'claims_extract_on',
  'claims_extract_off',
  'claims_writers_on',
  'claims_writers_off',
])

export function claimNoticeFromQuery(value: string | undefined): string | null {
  return value !== undefined && Object.prototype.hasOwnProperty.call(CLAIM_NOTICE_TEXT, value)
    ? value
    : null
}
