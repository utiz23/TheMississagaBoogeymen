import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import { nightKey } from '../news/keys.js'
import { claimStorylineKey } from '../news/memory/claim-types.js'
import { listPressRosterSql } from './news-press.js'
import { checkTypedText } from './press-box-storylines.js'
import { writeAudit, type PressBoxActor, type Tx } from './press-box.js'

// DB admin writes for claims (bot memory, rollout step 2, plan task C8): confirm or reject a
// stored claim, add an event the GM typed, set one of the two claim switches. Every write is ONE
// transaction with its audit line. Each public function is a thin wrapper over an `...InTx`
// function that takes the transaction, so the logic runs in tests against a scripted fake.
//
// What these writes change is what the bots believe, so each one is narrow:
// - confirm/reject touch only a row of kind `claim` whose trust is one of the four claim trusts
//   (a `fact` row, a GM note or a detector event is `not_a_claim`);
// - a typed event goes through the same text checks as the other Press Box text (length, crude
//   word, "Leave me out" names) and may not be about a "Leave me out" player.

export type MemoryAdminCode =
  | 'not_found'
  | 'not_a_claim'
  | 'bad_text'
  | 'crude'
  | 'bad_players'
  | 'out'
  | 'bad_input'
export type MemoryAdminResult = { ok: true; summary: string } | { ok: false; code: MemoryAdminCode }

/** Longest event text (the `news_memory_events.summary` CHECK allows 1 to 240 characters). */
export const MEMORY_EVENT_TEXT_MAX = 240
export const MEMORY_EVENT_PLAYERS_MAX = 3
export const MEMORY_EVENT_EXPIRES_MAX_DAYS = 365

/** Trust values a `claim` event can hold; a confirm or reject works on any of them. */
const CLAIM_TRUSTS = ['claim', 'contradicted', 'confirmed', 'rejected'] as const

const num = (v: string | number): number => (typeof v === 'number' ? v : Number(v))

// ── Pure input checks ────────────────────────────────────────────────────────

export interface MemoryEventInput {
  playerIds: readonly number[]
  text: string
  importance: number
  expiresInDays: number | null
}

/**
 * Shape and text checks of a typed event, with no database: 1 to 3 distinct player ids, importance
 * 1 to 5, expiry null or 0 to 365 days, text 1 to 240 characters without a crude word. The roster
 * checks ("Leave me out" players and names, ids that exist) need the database and run in the
 * transaction.
 */
export function checkMemoryEventInput(
  input: MemoryEventInput,
): { ok: true; text: string } | { ok: false; code: MemoryAdminCode } {
  if (
    !Number.isInteger(input.importance) ||
    input.importance < 1 ||
    input.importance > 5 ||
    (input.expiresInDays !== null &&
      (!Number.isInteger(input.expiresInDays) ||
        input.expiresInDays < 0 ||
        input.expiresInDays > MEMORY_EVENT_EXPIRES_MAX_DAYS))
  ) {
    return { ok: false, code: 'bad_input' }
  }
  const ids = input.playerIds
  if (
    ids.length < 1 ||
    ids.length > MEMORY_EVENT_PLAYERS_MAX ||
    ids.some((id) => !Number.isInteger(id) || id <= 0) ||
    new Set(ids).size !== ids.length
  ) {
    return { ok: false, code: 'bad_players' }
  }
  if (typeof input.text !== 'string') return { ok: false, code: 'bad_text' }
  // The same function the Press Box uses for typed text. Field `take` allows digits and has no
  // storyline-only rules; the roster names are checked again in the transaction.
  const r = checkTypedText(input.text, 'take', MEMORY_EVENT_TEXT_MAX, [])
  if (!r.ok) return { ok: false, code: r.code === 'crude' ? 'crude' : 'bad_text' }
  return { ok: true, text: r.text }
}

// ── SQL (pinned by tests) ────────────────────────────────────────────────────

const idList = (ids: readonly number[]): SQL =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )

/** The row a decision works on, locked until the transaction ends. */
export function claimLockSql(eventId: number): SQL {
  return sql`
    select id, kind, trust, dedupe_key, summary, subject_player_ids
    from news_memory_events
    where id = ${eventId} for update`
}

/** Which of these players are on "Leave me out" (no press level row means "full"). */
export function claimOutPlayersSql(playerIds: readonly number[]): SQL {
  return sql`
    select p.id
    from players p join player_profiles pp on pp.player_id = p.id
    where p.id in (${idList(playerIds)}) and pp.press_level = 'out'`
}

/**
 * Sets the trust and merges the decision into `data` (a top-level merge: only the `decision` key
 * is replaced). The WHERE repeats the guard of the lock: kind `claim` and a claim trust.
 */
export function claimDecisionSql(a: {
  eventId: number
  trust: 'confirmed' | 'rejected'
  decision: { by: string; at: string; action: 'confirm' | 'reject' }
}): SQL {
  return sql`
    update news_memory_events
    set trust = ${a.trust}, data = data || ${JSON.stringify({ decision: a.decision })}::jsonb
    where id = ${a.eventId} and kind = 'claim'
      and trust in (${sql.join(
        CLAIM_TRUSTS.map((t) => sql`${t}`),
        sql`, `,
      )})
    returning id`
}

/** Ends the derived "claim contradicted" storyline of a claim, so it stops reaching writers now. */
export function claimStorylineResolveSql(eventDedupeKey: string, now: Date): SQL {
  const at = now.toISOString()
  return sql`
    update news_memory_storylines
    set status = 'resolved', resolved_at = ${at}::timestamptz, updated_at = ${at}::timestamptz
    where dedupe_key = ${claimStorylineKey(eventDedupeKey)} and resolved_at is null
    returning id`
}

/** The players of a typed event: only real, non-synthetic players, with their press level. */
export function eventPlayersSql(playerIds: readonly number[]): SQL {
  return sql`
    select p.id, coalesce(pp.press_level, 'full') as press_level
    from players p left join player_profiles pp on pp.player_id = p.id
    where p.id in (${idList(playerIds)}) and p.ai_goalie_side is null`
}

export function insertGmEventSql(a: {
  dedupeKey: string
  now: Date
  night: string
  playerIds: readonly number[]
  text: string
  importance: number
  expiresAt: Date | null
}): SQL {
  const at = a.now.toISOString()
  const expires = a.expiresAt === null ? null : a.expiresAt.toISOString()
  return sql`
    insert into news_memory_events (dedupe_key, kind, source, trust, occurred_at, night,
      subject_player_ids, subject_club, summary, data, importance, expires_at, created_by)
    values (${a.dedupeKey}, 'gm_admin_event', 'gm_admin', 'fact', ${at}::timestamptz, ${a.night}::date,
      array[${idList(a.playerIds)}]::int[], false, ${a.text}, '{}'::jsonb, ${a.importance},
      ${expires}::timestamptz, 'gm')
    on conflict (dedupe_key) do nothing
    returning id`
}

/** The two claim switches, by the name the page uses. */
export const CLAIM_SWITCH_COLUMNS = {
  extract: 'claims_extract',
  to_writers: 'claims_to_writers',
} as const

export function claimSwitchReadSql(): SQL {
  return sql`select claims_extract, claims_to_writers from news_memory_settings where id = 1 for update`
}

export function claimSwitchWriteSql(
  part: keyof typeof CLAIM_SWITCH_COLUMNS,
  on: boolean,
  now: Date,
): SQL {
  const col = sql.identifier(CLAIM_SWITCH_COLUMNS[part])
  return sql`
    insert into news_memory_settings (id, ${col}, updated_at)
    values (1, ${on}, ${now.toISOString()}::timestamptz)
    on conflict (id) do update set ${col} = excluded.${col}, updated_at = excluded.updated_at`
}

// ── Confirm or reject a claim ────────────────────────────────────────────────

type ClaimRow = {
  id: string | number
  kind: string
  trust: string
  dedupe_key: string
  summary: string
  subject_player_ids: (string | number)[] | null
}

/**
 * The GM rules on a stored claim. Locks the row, and only a `claim` event with a claim trust can
 * be ruled on (the GM may change his mind: any claim trust can go to `confirmed` or `rejected`).
 * In the same transaction the derived "claim contradicted" storyline is resolved, so a rejected
 * claim stops reaching writers at once and not after the next 30-minute pass, and one audit line
 * is written. The audit line holds the claim text, except for a player on "Leave me out": then it
 * holds the id only.
 */
export async function decideClaimInTx(
  tx: Tx,
  a: { eventId: number; action: 'confirm' | 'reject'; actor: PressBoxActor; now: Date },
): Promise<MemoryAdminResult> {
  const rows = await tx.execute<ClaimRow>(claimLockSql(a.eventId))
  const row = rows[0]
  if (row === undefined) return { ok: false, code: 'not_found' }
  if (row.kind !== 'claim' || !(CLAIM_TRUSTS as readonly string[]).includes(row.trust)) {
    return { ok: false, code: 'not_a_claim' }
  }
  const id = num(row.id)
  const playerIds = (row.subject_player_ids ?? []).map(num)
  // No subject player is unexpected for a claim: treat it as "out" and keep the text out.
  const outRows =
    playerIds.length === 0
      ? []
      : await tx.execute<{ id: string | number }>(claimOutPlayersSql(playerIds))
  const hideText = playerIds.length === 0 || outRows.length > 0

  const decision = { by: a.actor.name, at: a.now.toISOString(), action: a.action }
  const updated = await tx.execute<{ id: string | number }>(
    claimDecisionSql({
      eventId: id,
      trust: a.action === 'confirm' ? 'confirmed' : 'rejected',
      decision,
    }),
  )
  if (updated[0] === undefined) return { ok: false, code: 'not_a_claim' }
  await tx.execute(claimStorylineResolveSql(row.dedupe_key, a.now))

  const verb = a.action === 'confirm' ? 'confirmed' : 'rejected'
  const summary = hideText
    ? `${verb} claim ${String(id)}`
    : `${verb} claim ${String(id)}: ${row.summary}`
  await writeAudit(
    tx,
    a.actor,
    {
      kind: a.action === 'confirm' ? 'memory_claim_confirm' : 'memory_claim_reject',
      target: `claim ${String(id)}`,
      summary,
    },
    a.now,
  )
  return { ok: true, summary }
}

export async function decideClaimWithAudit(a: {
  eventId: number
  action: 'confirm' | 'reject'
  actor: PressBoxActor
  now: Date
}): Promise<MemoryAdminResult> {
  return db.transaction((tx) => decideClaimInTx(tx, a))
}

// ── Add an event the GM typed ────────────────────────────────────────────────

type EventPlayerRow = { id: string | number; press_level: string }
type RosterOutRow = { name: string; gamertag: string; aliases: string[] | null }

/** Names, gamertags and nicknames of the "Leave me out" members: a typed text may not name them. */
async function outKeysOf(tx: Tx): Promise<string[]> {
  const rows = await tx.execute<RosterOutRow>(
    sql`select * from (${listPressRosterSql()}) r where r.press_level = 'out'`,
  )
  return rows.flatMap((r) => [r.name, r.gamertag, ...(r.aliases ?? [])])
}

const DAY_MS = 86_400_000

/**
 * Writes one `gm_admin_event` (source `gm_admin`, trust `fact`, `created_by` 'gm') about 1 to 3
 * players, with the audit line, in one transaction. Nothing is written when a check fails. The
 * players must exist and none may be on "Leave me out"; the text may not name one either (`out`).
 */
export async function addMemoryEventInTx(
  tx: Tx,
  a: MemoryEventInput & { actor: PressBoxActor; now: Date },
): Promise<MemoryAdminResult> {
  const shape = checkMemoryEventInput(a)
  if (!shape.ok) return shape
  const players = await tx.execute<EventPlayerRow>(eventPlayersSql(a.playerIds))
  if (players.length !== a.playerIds.length) return { ok: false, code: 'bad_players' }
  if (players.some((p) => p.press_level === 'out')) return { ok: false, code: 'out' }
  const checked = checkTypedText(a.text, 'take', MEMORY_EVENT_TEXT_MAX, await outKeysOf(tx))
  if (!checked.ok) {
    return {
      ok: false,
      code: checked.code === 'crude' ? 'crude' : checked.code === 'names_out' ? 'out' : 'bad_text',
    }
  }
  const first = a.playerIds[0]
  if (first === undefined) return { ok: false, code: 'bad_players' }
  const expiresAt =
    a.expiresInDays === null ? null : new Date(a.now.getTime() + a.expiresInDays * DAY_MS)
  const made = await tx.execute<{ id: string | number }>(
    insertGmEventSql({
      dedupeKey: `gm_admin:${String(a.now.getTime())}:${String(first)}`,
      now: a.now,
      night: nightKey(a.now),
      playerIds: a.playerIds,
      text: checked.text,
      importance: a.importance,
      expiresAt,
    }),
  )
  // Two adds in the same millisecond for the same first player: the second writes nothing.
  if (made[0] === undefined) return { ok: false, code: 'bad_input' }
  const id = num(made[0].id)
  const expiry =
    a.expiresInDays === null ? 'no expiry' : `expires in ${String(a.expiresInDays)} days`
  const summary = `added event ${String(id)} (importance ${String(a.importance)}, ${expiry}): ${checked.text}`
  await writeAudit(
    tx,
    a.actor,
    { kind: 'memory_event_add', target: `event ${String(id)}`, summary },
    a.now,
  )
  return { ok: true, summary }
}

export async function addMemoryEventWithAudit(a: {
  playerIds: number[]
  text: string
  importance: 1 | 2 | 3 | 4 | 5
  expiresInDays: number | null
  actor: PressBoxActor
  now: Date
}): Promise<MemoryAdminResult> {
  return db.transaction((tx) => addMemoryEventInTx(tx, a))
}

// ── The claim switches ───────────────────────────────────────────────────────

/** Sets one claim switch and writes the audit line in ONE transaction. */
export async function setClaimSwitchInTx(
  tx: Tx,
  a: { part: 'extract' | 'to_writers'; on: boolean; actor: PressBoxActor; now: Date },
): Promise<void> {
  if (!Object.hasOwn(CLAIM_SWITCH_COLUMNS, a.part)) {
    throw new Error(`setClaimSwitch: unknown switch "${String(a.part)}"`)
  }
  const before = await tx.execute<{ claims_extract: boolean; claims_to_writers: boolean }>(
    claimSwitchReadSql(),
  )
  const was =
    before[0] === undefined
      ? false
      : a.part === 'extract'
        ? before[0].claims_extract === true
        : before[0].claims_to_writers === true
  await tx.execute(claimSwitchWriteSql(a.part, a.on, a.now))
  await writeAudit(
    tx,
    a.actor,
    {
      kind: 'memory_claims_switch',
      target: a.part === 'extract' ? 'memory claims extract' : 'memory claims to writers',
      summary: `${a.part} ${was ? 'on' : 'off'} -> ${a.on ? 'on' : 'off'}`,
    },
    a.now,
  )
}

export async function setClaimSwitchWithAudit(a: {
  part: 'extract' | 'to_writers'
  on: boolean
  actor: PressBoxActor
  now: Date
}): Promise<void> {
  await db.transaction((tx) => setClaimSwitchInTx(tx, a))
}
