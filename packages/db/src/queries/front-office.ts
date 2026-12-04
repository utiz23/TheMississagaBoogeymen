/* eslint-disable @typescript-eslint/consistent-type-definitions -- raw row types must be type aliases for db.execute<T> */
import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import {
  FO_LIMITS,
  sheetHash,
  validateSheet,
  type AnnounceRow,
  type FoActor,
  type FoCapDeal,
  type FoClubSeason,
  type FoContract,
  type FoContractType,
  type FoPlayer,
  type FoPressLevel,
  type FoSettings,
  type FoUsageRow,
  type NegotiationPatch,
  type NegotiationRow,
  type NegotiationState,
  type NewNegotiation,
  type NoSignRow,
  type OpenResult,
  type SetSheetResult,
  type Sheet,
  type Snapshot,
  type SpendKind,
  type TurnRow,
} from '../front-office/index.js'
import { MEMBER_CONDITION } from './club-members.js'
import { DISCORD_USER_ID_RE } from './discord-ids.js'
import { activeTitleSql } from './news-memory-sources.js'

// Front office, step 1: database access for talks, turns, spend, the switches, the do-not-sign
// flag, the operator's controls and the announcement claim (design 6, 8, 9, 13, 14). Raw SQL on
// purpose: every column is qualified with a table alias, so a correlated subquery can never bind to
// the wrong table (the Drizzle trap), and a test can render each statement without a database.
//
// Seam: every function takes the database as its LAST argument (`d: FoDb`, default the real one),
// so the logic runs against a fake in the tests. A function that must join an outer transaction
// (`writeFoAudit`, `overrideCloseTalk`) takes a `FoTx` as its first argument instead.
//
// PRIVATE columns (design 11): `snapshot` and `override_note` of the negotiations table and `note`
// of the do-not-sign table. `snapshot` is read only by the service-side methods below (the service
// never puts it in a prompt). `override_note` and `note` are read only by methods named `...Admin`
// or `listNoSign`. Nothing in this file is for a public page.
//
// Dates leave this layer as ISO 8601 strings (UTC); money as whole dollars; USD as numbers.

// ── The seam ─────────────────────────────────────────────────────────────────

/** What a statement runner must offer. A Drizzle transaction fits it. */
export interface FoTx {
  execute<T extends Record<string, unknown>>(query: SQL): Promise<readonly T[]>
}

export interface FoDb extends FoTx {
  /** One transaction: it commits when `fn` returns, rolls back when it throws. */
  transaction<R>(fn: (tx: FoTx) => Promise<R>): Promise<R>
}

/** The real database behind the seam. */
export function foDb(): FoDb {
  return {
    execute: async <T extends Record<string, unknown>>(query: SQL) => {
      const rows = await db.execute<T>(query)
      return rows as readonly T[]
    },
    transaction: (fn) =>
      db.transaction((tx) =>
        fn({
          execute: async <T extends Record<string, unknown>>(query: SQL) => {
            const rows = await tx.execute<T>(query)
            return rows as readonly T[]
          },
        }),
      ),
  }
}

// ── Small helpers ────────────────────────────────────────────────────────────

export const num = (v: string | number): number => Number(v)
const numOrNull = (v: string | number | null | undefined): number | null =>
  v === null || v === undefined ? null : Number(v)
/** A timestamp from the driver (a string; the Drizzle driver leaves dates unparsed) as ISO. */
export const isoOf = (v: Date | string): string => new Date(v).toISOString()
const isoOrNull = (v: Date | string | null | undefined): string | null =>
  v === null || v === undefined ? null : isoOf(v)
/** jsonb arrives parsed; a string (another driver setting) is parsed here. */
// eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names the shape
export function parseJson<T>(v: unknown): T {
  return (typeof v === 'string' ? JSON.parse(v) : v) as T
}
const json = (v: unknown): SQL => sql`${JSON.stringify(v)}::jsonb`
const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`

/** Final states: a row in one of them is never changed by a generic update. */
export const FO_FINAL_STATES = [
  'executed',
  'reversed',
  'overridden',
  'cancelled',
] as const satisfies readonly NegotiationState[]
/** States of a talk that is still going (the operator's override and the live-talk lookup). */
export const FO_LIVE_STATES = [
  'open',
  'offered',
  'accepted',
  'parked',
  'frozen',
  'idle',
] as const satisfies readonly NegotiationState[]

const stateList = (states: readonly NegotiationState[]): SQL =>
  sql.join(
    states.map((s) => sql`${s}`),
    sql`, `,
  )

// ── Audit (news_press_box_audit, kinds `fo_*`) ───────────────────────────────

export const FO_SYSTEM_ACTOR: FoActor = { playerId: null, name: 'front office' }

const AUDIT_KIND_RE = /^fo_[a-z][a-z_]{0,40}$/

/**
 * One audit line (the table has no CHECK on `kind`; the Press Box type list is not widened: this
 * writes the kind as plain text). `summary` must never carry a private value (a snapshot, a
 * ceiling, an override reason): callers write plain facts such as "Talk 12 frozen".
 */
export function auditSql(
  actor: FoActor,
  entry: { kind: string; target: string; summary: string },
  at: Date,
): SQL {
  if (!AUDIT_KIND_RE.test(entry.kind)) throw new RangeError(`audit kind ${entry.kind} is not fo_*`)
  return sql`insert into news_press_box_audit (at, actor_player_id, actor_name, kind, target, summary)
    values (${at.toISOString()}::timestamptz, ${actor.playerId}::int, ${actor.name}, ${entry.kind},
      ${entry.target.slice(0, 200)}, ${entry.summary.slice(0, 500)})`
}

export async function writeFoAudit(
  tx: FoTx,
  actor: FoActor,
  entry: { kind: string; target: string; summary: string },
  at: Date,
): Promise<void> {
  await tx.execute(auditSql(actor, entry, at))
}

/** FoStore.audit: the service writes a line as the front office. */
export async function auditFo(
  entry: { kind: string; target: string; summary: string },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<void> {
  await writeFoAudit(d, FO_SYSTEM_ACTOR, entry, now)
}

/** The audit lines of one `fo_*` kind from an instant on, newest first: when, and the target. */
export function auditSinceSql(kind: string, sinceIso: string): SQL {
  if (!AUDIT_KIND_RE.test(kind)) throw new RangeError(`audit kind ${kind} is not fo_*`)
  return sql`select a.at, a.target from news_press_box_audit a
    where a.kind = ${kind} and a.at >= ${sinceIso}::timestamptz
    order by a.at desc, a.id desc`
}

/** Read back what the service wrote with `auditFo` (e.g. the last send-down warning of a player). */
export async function listFoAuditSince(
  kind: string,
  sinceIso: string,
  d: FoDb = foDb(),
): Promise<{ at: string; target: string }[]> {
  const rows = await d.execute<{ at: Date | string; target: string }>(auditSinceSql(kind, sinceIso))
  return rows.map((r) => ({ at: new Date(r.at).toISOString(), target: r.target }))
}

// ── Settings and switches ────────────────────────────────────────────────────

export const FO_SWITCHES = ['talks_on', 'goals_on', 'deadline_on'] as const
export type FoSwitchName = (typeof FO_SWITCHES)[number]

export function settingsSql(): SQL {
  return sql`select s.talks_on, s.goals_on, s.deadline_on, s.talk_cap_usd, s.month_cap_usd, s.round_cap
    from front_office_settings s where s.id = 1`
}

/** Every switch OFF; the limits of the design. Used when the row cannot be read. */
export function offSettings(): FoSettings {
  return {
    talksOn: false,
    goalsOn: false,
    deadlineOn: false,
    talkCapUsd: FO_LIMITS.talkCapUsd,
    monthCapUsd: FO_LIMITS.monthCapUsd,
    roundCap: FO_LIMITS.roundCap,
  }
}

type SettingsRaw = {
  talks_on: unknown
  goals_on: unknown
  deadline_on: unknown
  talk_cap_usd: string | number | null
  month_cap_usd: string | number | null
  round_cap: string | number | null
}

/** Pure: a switch is ON only for a clear `true`. A bad limit falls back to the default. */
export function settingsFromRow(r: SettingsRaw | undefined): FoSettings {
  const off = offSettings()
  if (r === undefined) return off
  const pos = (v: string | number | null, fallback: number): number => {
    const n = v === null ? Number.NaN : Number(v)
    return Number.isFinite(n) && n >= 0 ? n : fallback
  }
  return {
    talksOn: r.talks_on === true,
    goalsOn: r.goals_on === true,
    deadlineOn: r.deadline_on === true,
    talkCapUsd: pos(r.talk_cap_usd, off.talkCapUsd),
    monthCapUsd: pos(r.month_cap_usd, off.monthCapUsd),
    roundCap: Math.max(1, Math.trunc(pos(r.round_cap, off.roundCap))),
  }
}

/** All switches OFF on a missing table, a missing row, a missing column or any read error. */
export async function getFoSettings(d: FoDb = foDb()): Promise<FoSettings> {
  try {
    const rows = await d.execute<SettingsRaw>(settingsSql())
    return settingsFromRow(rows[0])
  } catch {
    return offSettings()
  }
}

/** Upsert one switch and audit it, in one transaction. */
export function setSwitchSql(which: FoSwitchName, on: boolean, now: Date): SQL {
  if (!(FO_SWITCHES as readonly string[]).includes(which))
    throw new RangeError(`unknown switch ${which}`)
  const col = sql.identifier(which)
  return sql`insert into front_office_settings (id, ${col}, updated_at)
    values (1, ${on}, ${ts(now)})
    on conflict (id) do update set ${col} = excluded.${col}, updated_at = excluded.updated_at`
}

export async function setFoSwitch(
  a: { which: FoSwitchName; on: boolean; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<void> {
  const now = a.now ?? new Date()
  await d.transaction(async (tx) => {
    await tx.execute(setSwitchSql(a.which, a.on, now))
    await writeFoAudit(
      tx,
      a.actor,
      {
        kind: 'fo_switch',
        target: a.which,
        summary: `Front office switch ${a.which} turned ${a.on ? 'ON' : 'OFF'}`,
      },
      now,
    )
  })
}

export interface FoLimitsInput {
  talkCapUsd?: number
  monthCapUsd?: number
  roundCap?: number
}

/** The ranges of the 0093 CHECK (`front_office_settings_limits_check`). A bad value throws. */
export function limitsSql(a: FoLimitsInput, now: Date): SQL | null {
  const sets: SQL[] = []
  const inRange = (v: number, lo: number, hi: number, what: string): number => {
    if (!Number.isFinite(v) || v < lo || v > hi)
      throw new RangeError(`${what} must be ${String(lo)}..${String(hi)}`)
    return v
  }
  if (a.talkCapUsd !== undefined)
    sets.push(
      sql`talk_cap_usd = ${inRange(a.talkCapUsd, 0, 100, 'talkCapUsd').toFixed(2)}::numeric`,
    )
  if (a.monthCapUsd !== undefined)
    sets.push(
      sql`month_cap_usd = ${inRange(a.monthCapUsd, 0, 1000, 'monthCapUsd').toFixed(2)}::numeric`,
    )
  if (a.roundCap !== undefined) {
    if (!Number.isInteger(a.roundCap)) throw new RangeError('roundCap must be a whole number')
    sets.push(sql`round_cap = ${inRange(a.roundCap, 1, 30, 'roundCap')}`)
  }
  if (sets.length === 0) return null
  sets.push(sql`updated_at = ${ts(now)}`)
  return sql`update front_office_settings set ${sql.join(sets, sql`, `)} where id = 1 returning id`
}

/** The admin page's limits (talk cap, month cap, rounds). Returns false when the row is missing. */
export async function setFoLimits(
  a: FoLimitsInput & { actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<boolean> {
  const now = a.now ?? new Date()
  const statement = limitsSql(a, now)
  if (statement === null) return true
  return d.transaction(async (tx) => {
    const rows = await tx.execute(statement)
    if (rows.length === 0) return false
    await writeFoAudit(
      tx,
      a.actor,
      { kind: 'fo_limits', target: 'settings', summary: 'Front office limits changed' },
      now,
    )
    return true
  })
}

// ── The club season calendar ─────────────────────────────────────────────────

export interface CalSeason {
  id: number
  titleId: number
  titleName: string
  number: number
  startsAt: Date
  endsAt: Date | null
}

/** Every club season, oldest first (title order, number): the order of `listClubSeasons`. */
export function calendarSql(): SQL {
  return sql`select cs.id, cs.game_title_id, gt.name as title_name, cs.number, cs.starts_at, cs.ends_at
    from club_seasons cs
    join game_titles gt on gt.id = cs.game_title_id
    where gt.release_order is not null
    order by gt.release_order, cs.number`
}

type CalRaw = {
  id: number | string
  game_title_id: number | string
  title_name: string
  number: number | string
  starts_at: Date | string
  ends_at: Date | string | null
}

export async function loadCalendar(tx: FoTx): Promise<CalSeason[]> {
  const rows = await tx.execute<CalRaw>(calendarSql())
  return rows.map((r) => ({
    id: num(r.id),
    titleId: num(r.game_title_id),
    titleName: r.title_name,
    number: num(r.number),
    startsAt: new Date(r.starts_at),
    endsAt: r.ends_at === null ? null : new Date(r.ends_at),
  }))
}

/** Place of the running season: the latest that has started (the web app's rule). Null before the first. */
export function currentPlace(cal: readonly CalSeason[], now: Date): number | null {
  let current: number | null = null
  cal.forEach((s, i) => {
    if (s.startsAt.getTime() <= now.getTime()) current = i
  })
  return current
}

export function foSeasonOf(cal: readonly CalSeason[], index: number): FoClubSeason | null {
  const s = cal[index]
  if (s === undefined) return null
  return {
    id: s.id,
    label: `Season ${String(s.number)}, ${s.titleName}`,
    index,
    startsAt: s.startsAt.toISOString(),
    endsAt: s.endsAt === null ? null : s.endsAt.toISOString(),
  }
}

/** The running club season at `now`, or null before the first one. */
export async function getClubSeason(
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<FoClubSeason | null> {
  const cal = await loadCalendar(d)
  const place = currentPlace(cal, now)
  return place === null ? null : foSeasonOf(cal, place)
}

// ── Players ──────────────────────────────────────────────────────────────────

/** The Discord user id of `p`: the sign-in wins, else the manual id (as `discord-ids.ts`). */
export const DISCORD_ID_SQL = sql`coalesce(
  (select a.account_id from user_player_claims c
    join accounts a on a.user_id = c.user_id and a.provider_id = 'discord'
    where c.player_id = p.id limit 1),
  p.discord_user_id)`

/**
 * A human, current member: no AI goalie, no AI deal (Jimmy Cap), a team member, and on the roster
 * of the active title (pinned, or an EA member of it). Alias `p` is `players`.
 */
export const HUMAN_CURRENT_SQL = sql`(
  p.ai_goalie_side is null
  and not exists (select 1 from player_contracts ai where ai.player_id = p.id and ai.is_ai and ai.status = 'approved')
  and ${MEMBER_CONDITION}
  and (p.pinned_to_roster or exists (
    select 1 from ea_member_season_stats e
    where e.player_id = p.id and e.game_title_id = (${activeTitleSql()}))))`

/**
 * The name the front office uses for a player: the site display name (the profile's name when set,
 * else the gamertag), as the press and news code do (`DISPLAY_NAME` in `news-press.ts`). `p` =
 * players, `pp` = player_profiles (left joined).
 */
export const FO_DISPLAY_NAME_SQL = sql`coalesce(nullif(btrim(pp.player_name), ''), p.gamertag)`

/** The display name of a row: `name` when it has text, else the gamertag. */
export const foNameOf = (r: { name?: string | null; gamertag: string }): string => {
  const n = typeof r.name === 'string' ? r.name.trim() : ''
  return n === '' ? r.gamertag : n
}

type PlayerRaw = {
  id: number | string
  gamertag: string
  /** The site display name; absent or blank reads as the gamertag. */
  name?: string | null
  discord_user_id: string | null
  press_level: string | null
  is_member: boolean
}

/** An unknown press level reads as `out` (fail closed: nothing is written about him). */
export function pressLevelOf(v: string | null): FoPressLevel {
  return v === 'full' || v === 'easy' || v === 'out' ? v : 'out'
}

export function playerFromRow(r: PlayerRaw): FoPlayer {
  const id = r.discord_user_id
  return {
    id: num(r.id),
    gamertag: r.gamertag,
    name: foNameOf(r),
    discordId: id !== null && DISCORD_USER_ID_RE.test(id) ? id : null,
    pressLevel: pressLevelOf(r.press_level),
    isMember: r.is_member,
  }
}

/** An AI goalie is never returned (no human player). */
export function playerSql(where: SQL): SQL {
  return sql`select p.id, p.gamertag, ${FO_DISPLAY_NAME_SQL} as name, ${DISCORD_ID_SQL} as discord_user_id,
      coalesce(pp.press_level, 'full') as press_level, ${HUMAN_CURRENT_SQL} as is_member
    from players p
    left join player_profiles pp on pp.player_id = p.id
    where p.ai_goalie_side is null and ${where}
    order by p.id
    limit 1`
}

export async function getFoPlayer(playerId: number, d: FoDb = foDb()): Promise<FoPlayer | null> {
  const rows = await d.execute<PlayerRaw>(playerSql(sql`p.id = ${playerId}`))
  const r = rows[0]
  return r === undefined ? null : playerFromRow(r)
}

export async function getFoPlayerByDiscordId(
  discordId: string,
  d: FoDb = foDb(),
): Promise<FoPlayer | null> {
  if (!DISCORD_USER_ID_RE.test(discordId)) return null
  const rows = await d.execute<PlayerRaw>(playerSql(sql`${DISCORD_ID_SQL} = ${discordId}`))
  const r = rows[0]
  return r === undefined ? null : playerFromRow(r)
}

// ── Deals and the cap ────────────────────────────────────────────────────────

/** The cap in whole dollars (the contract rules' `CAP_LIMIT` of the web app's size.ts). */
export const FO_CAP = 104_000_000

/**
 * Every approved deal that counts in the payroll, the same set as the site's /contracts page
 * (an AI deal, or a team member's). `lock` takes a row lock on the deals (in id order), so a
 * concurrent write to a deal waits: the execution transaction uses it.
 */
export function approvedDealsSql(lock: boolean): SQL {
  return sql`select c.id, c.player_id, c.ai_name, c.is_ai, c.contract_type, c.cap_hit, c.length_years,
      c.signed_season_id
    from player_contracts c
    left join players p on p.id = c.player_id
    where c.status = 'approved' and (c.player_id is null or c.is_ai or ${MEMBER_CONDITION})
    order by c.id
    ${lock ? sql`for update of c` : sql``}`
}

type DealRaw = {
  id: number | string
  player_id: number | string | null
  ai_name: string | null
  is_ai: boolean
  contract_type: string
  cap_hit: number | string
  length_years: number | string
  signed_season_id: number | string | null
}

/** Whose deal it is, for the cap check: a player `p:<id>`, an AI skater `ai:<name in lower case>`. */
export function capOwnerKey(r: { playerId: number | null; aiName: string | null }): string {
  if (r.playerId !== null) return `p:${String(r.playerId)}`
  return `ai:${(r.aiName ?? '').toLowerCase()}`
}

/**
 * Pure: raw deal rows to cap-check deals. A deal with no known signing season has no place in the
 * calendar: that throws (the check never guesses). `signedIndex` is the place in the calendar.
 */
export function capDealsFrom(rows: readonly DealRaw[], cal: readonly CalSeason[]): FoCapDeal[] {
  return rows.map((r) => {
    const signedId = numOrNull(r.signed_season_id)
    const signedIndex = signedId === null ? -1 : cal.findIndex((s) => s.id === signedId)
    if (signedIndex < 0) throw new Error(`deal ${String(r.id)} has no season in the calendar`)
    return {
      ownerKey: capOwnerKey({ playerId: numOrNull(r.player_id), aiName: r.ai_name }),
      capHit: num(r.cap_hit),
      lengthYears: num(r.length_years),
      signedIndex,
    }
  })
}

export async function loadCapDeals(
  tx: FoTx,
  cal: readonly CalSeason[],
  lock: boolean,
): Promise<FoCapDeal[]> {
  const rows = await tx.execute<DealRaw>(approvedDealsSql(lock))
  return capDealsFrom(rows, cal)
}

/** FoStore.listCapDeals: the payroll of every approved deal, for Dot's cap check. */
export async function listFoCapDeals(d: FoDb = foDb()): Promise<FoCapDeal[]> {
  const cal = await loadCalendar(d)
  return loadCapDeals(d, cal, false)
}

export function playerDealSql(playerId: number): SQL {
  return sql`select c.id, c.player_id, c.ai_name, c.is_ai, c.contract_type, c.cap_hit, c.length_years,
      c.signed_season_id
    from player_contracts c
    where c.player_id = ${playerId} and c.status = 'approved'
    order by c.id`
}

export function contractFromDealRow(r: DealRaw, cal: readonly CalSeason[]): FoContract {
  const signedId = numOrNull(r.signed_season_id)
  const signedIndex = signedId === null ? -1 : cal.findIndex((s) => s.id === signedId)
  if (signedIndex < 0) throw new Error(`deal ${String(r.id)} has no season in the calendar`)
  return {
    id: num(r.id),
    playerId: num(r.player_id ?? 0),
    contractType: r.contract_type as FoContractType | 'entry-level',
    capHit: num(r.cap_hit),
    lengthYears: num(r.length_years),
    signedIndex,
  }
}

/** The player's approved deal, or null (a free agent). */
export async function getFoApprovedContract(
  playerId: number,
  d: FoDb = foDb(),
): Promise<FoContract | null> {
  const cal = await loadCalendar(d)
  const rows = await d.execute<DealRaw>(playerDealSql(playerId))
  const r = rows[0]
  return r === undefined ? null : contractFromDealRow(r, cal)
}

/** The approved deals of human players only. It is NOT the payroll: use `listFoCapDeals`. */
export async function listFoApprovedContracts(d: FoDb = foDb()): Promise<FoContract[]> {
  const cal = await loadCalendar(d)
  const rows = await d.execute<DealRaw>(approvedDealsSql(false))
  return rows
    .filter((r) => r.player_id !== null && !r.is_ai)
    .map((r) => contractFromDealRow(r, cal))
}

// ── Negotiations ─────────────────────────────────────────────────────────────

/** Every column the service may read (no `override_note`). Alias `n` is the negotiations table. */
export const NEG_COLUMNS = sql`n.id, n.player_id, n.club_season_id, n.origin, n.state, n.mode,
  n.base_contract_id, n.snapshot, n.patience, n.rounds_used, n.thread_id, n.opened_at,
  n.last_player_at, n.sheet_version, n.sheet_json, n.sheet_hash, n.accepted_at, n.accepted_by,
  n.executed_contract_id, n.executed_at, n.announced_at, n.ended_reason`

export type NegRaw = {
  id: number | string
  player_id: number | string
  club_season_id: number | string
  origin: NegotiationRow['origin']
  state: NegotiationState
  mode: NegotiationRow['mode']
  base_contract_id: number | string | null
  snapshot: unknown
  patience: number | string
  rounds_used: number | string
  thread_id: string | null
  opened_at: Date | string
  last_player_at: Date | string | null
  sheet_version: number | string
  sheet_json: unknown
  sheet_hash: string | null
  accepted_at: Date | string | null
  accepted_by: NegotiationRow['acceptedBy']
  executed_contract_id: number | string | null
  executed_at: Date | string | null
  announced_at: Date | string | null
  ended_reason: string | null
}

export function negotiationFromRow(r: NegRaw): NegotiationRow {
  return {
    id: num(r.id),
    playerId: num(r.player_id),
    clubSeasonId: num(r.club_season_id),
    origin: r.origin,
    state: r.state,
    mode: r.mode,
    baseContractId: numOrNull(r.base_contract_id),
    snapshot: parseJson<Snapshot>(r.snapshot),
    patience: num(r.patience),
    roundsUsed: num(r.rounds_used),
    threadId: r.thread_id,
    openedAt: isoOf(r.opened_at),
    lastPlayerAt: isoOrNull(r.last_player_at),
    sheetVersion: num(r.sheet_version),
    sheet: r.sheet_json === null ? null : parseJson<Sheet>(r.sheet_json),
    sheetHash: r.sheet_hash,
    acceptedAt: isoOrNull(r.accepted_at),
    acceptedBy: r.accepted_by,
    executedContractId: numOrNull(r.executed_contract_id),
    executedAt: isoOrNull(r.executed_at),
    announcedAt: isoOrNull(r.announced_at),
    endedReason: r.ended_reason,
  }
}

export function negotiationByIdSql(id: number, lock: boolean): SQL {
  return sql`select ${NEG_COLUMNS} from front_office_negotiations n where n.id = ${id}
    ${lock ? sql`for update of n` : sql``}`
}

export async function getNegotiation(id: number, d: FoDb = foDb()): Promise<NegotiationRow | null> {
  const r = (await d.execute<NegRaw>(negotiationByIdSql(id, false)))[0]
  return r === undefined ? null : negotiationFromRow(r)
}

export function negotiationByThreadSql(threadId: string): SQL {
  return sql`select ${NEG_COLUMNS} from front_office_negotiations n
    where n.thread_id = ${threadId} order by n.id desc limit 1`
}

export async function getNegotiationByThread(
  threadId: string,
  d: FoDb = foDb(),
): Promise<NegotiationRow | null> {
  const r = (await d.execute<NegRaw>(negotiationByThreadSql(threadId)))[0]
  return r === undefined ? null : negotiationFromRow(r)
}

/** The live (not final, not ended) talk of this origin for the player in the season. */
export function liveNegotiationSql(playerId: number, clubSeasonId: number, origin: string): SQL {
  return sql`select ${NEG_COLUMNS} from front_office_negotiations n
    where n.player_id = ${playerId} and n.club_season_id = ${clubSeasonId} and n.origin = ${origin}
      and n.state in (${stateList(FO_LIVE_STATES)})
    order by n.id desc limit 1`
}

export async function findLiveNegotiation(
  playerId: number,
  clubSeasonId: number,
  origin: NegotiationRow['origin'],
  d: FoDb = foDb(),
): Promise<NegotiationRow | null> {
  const r = (await d.execute<NegRaw>(liveNegotiationSql(playerId, clubSeasonId, origin)))[0]
  return r === undefined ? null : negotiationFromRow(r)
}

// RETURNING cannot use the alias `n`: the same list without the prefix.
const NEG_COLUMNS_RETURNING = `id, player_id, club_season_id, origin, state, mode, base_contract_id,
  snapshot, patience, rounds_used, thread_id, opened_at, last_player_at, sheet_version, sheet_json,
  sheet_hash, accepted_at, accepted_by, executed_contract_id, executed_at, announced_at, ended_reason`

/**
 * Opens a talk. The unique partial indexes (one `talks` and one `default` per player per club
 * season, a `cancelled` row frees the slot) make a second one a conflict: `ON CONFLICT DO NOTHING`
 * turns it into `{ ok: false, code: 'exists' }`.
 */
export function openTalkSql(n: NewNegotiation, now: Date): SQL {
  return sql`insert into front_office_negotiations
      (player_id, club_season_id, origin, state, mode, base_contract_id, snapshot, patience,
       thread_id, opened_at, updated_at)
    values (${n.playerId}, ${n.clubSeasonId}, ${n.origin}, 'open', ${n.mode}, ${n.baseContractId}::int,
      ${json(n.snapshot)}, ${n.patience}, ${n.threadId}, ${ts(now)}, ${ts(now)})
    on conflict do nothing
    returning ${sql.raw(NEG_COLUMNS_RETURNING)}`
}
export async function openTalk(
  n: NewNegotiation,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<OpenResult> {
  const r = (await d.execute<NegRaw>(openTalkSql(n, now)))[0]
  return r === undefined ? { ok: false, code: 'exists' } : { ok: true, row: negotiationFromRow(r) }
}

/**
 * Columns the generic update may write. Not here, on purpose: the sheet (`setSheet`), the accept
 * columns (`acceptSheet`, `acceptDefault`), `executed_*` (`executeAgreedDeal`), `announced_at`
 * (`claimAnnouncements`), `override_note` (`overrideCloseTalk`).
 */
const PATCH_COLUMNS = {
  state: 'state',
  mode: 'mode',
  baseContractId: 'base_contract_id',
  patience: 'patience',
  roundsUsed: 'rounds_used',
  threadId: 'thread_id',
  lastPlayerAt: 'last_player_at',
  endedReason: 'ended_reason',
} as const
/** Targets only a dedicated function may set. */
const PATCH_STATE_FORBIDDEN: readonly NegotiationState[] = [
  'executed',
  'accepted',
  'reversed',
  'overridden',
  'cancelled',
]

/**
 * The generic update, guarded: it refuses a forbidden key, a forbidden target state, and it never
 * touches a row in a final state. `null` = nothing to write.
 */
export function updateNegotiationSql(id: number, patch: NegotiationPatch, now: Date): SQL | null {
  const sets: SQL[] = []
  for (const [key, value] of Object.entries(patch) as [string, unknown][]) {
    if (value === undefined) continue
    if (!(key in PATCH_COLUMNS)) throw new RangeError(`updateNegotiation may not write ${key}`)
    const col = PATCH_COLUMNS[key as keyof typeof PATCH_COLUMNS]
    if (key === 'state' && PATCH_STATE_FORBIDDEN.includes(value as NegotiationState))
      throw new RangeError(`updateNegotiation may not set state ${JSON.stringify(value)}`)
    let v: SQL
    if (key === 'lastPlayerAt')
      v = typeof value === 'string' ? sql`${value}::timestamptz` : sql`null`
    else if (key === 'endedReason')
      v = sql`${typeof value === 'string' ? value.slice(0, 300) : null}`
    else v = sql`${value}`
    sets.push(sql`${sql.identifier(col)} = ${v}`)
  }
  if (sets.length === 0) return null
  sets.push(sql`updated_at = ${ts(now)}`)
  return sql`update front_office_negotiations as n set ${sql.join(sets, sql`, `)}
    where n.id = ${id} and n.state not in (${stateList(FO_FINAL_STATES)})
    returning ${NEG_COLUMNS}`
}

/**
 * A guarded generic update. A row in a final state is returned unchanged (nothing is written). An
 * unknown id throws.
 */
export async function updateNegotiation(
  id: number,
  patch: NegotiationPatch,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<NegotiationRow> {
  const statement = updateNegotiationSql(id, patch, now)
  if (statement !== null) {
    const r = (await d.execute<NegRaw>(statement))[0]
    if (r !== undefined) return negotiationFromRow(r)
  }
  const current = await getNegotiation(id, d)
  if (current === null) throw new Error(`negotiation ${String(id)} not found`)
  return current
}

// ── Turns (no player text) ───────────────────────────────────────────────────

export function appendTurnSql(t: Omit<TurnRow, 'createdAt'>, now: Date): SQL {
  return sql`insert into front_office_turns (negotiation_id, round, intent, stance, decision, created_at)
    values (${t.negotiationId}, ${t.round}, ${t.intent}, ${t.decision.stance}, ${json(t.decision)}, ${ts(now)})`
}

/** One decision, for audit and replay. The row has no text column: the player's words are not stored. */
export async function recordTurn(
  t: Omit<TurnRow, 'createdAt'>,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<void> {
  await d.execute(appendTurnSql(t, now))
}

export function listTurnsSql(negotiationId: number): SQL {
  return sql`select t.negotiation_id, t.round, t.intent, t.decision, t.created_at
    from front_office_turns t where t.negotiation_id = ${negotiationId} order by t.id`
}

type TurnRaw = {
  negotiation_id: number | string
  round: number | string
  intent: TurnRow['intent']
  decision: unknown
  created_at: Date | string
}

export async function listTurns(negotiationId: number, d: FoDb = foDb()): Promise<TurnRow[]> {
  const rows = await d.execute<TurnRaw>(listTurnsSql(negotiationId))
  return rows.map((r) => ({
    negotiationId: num(r.negotiation_id),
    round: num(r.round),
    intent: r.intent,
    decision: parseJson<TurnRow['decision']>(r.decision),
    createdAt: isoOf(r.created_at),
  }))
}

// ── The term sheet ───────────────────────────────────────────────────────────

/**
 * Stores a new sheet version and moves the talk to `offered`. The row is locked first. Refused
 * (nothing written) when: the talk is not `open` or `offered`; the version is not higher than the
 * stored one (an old button stays dead); the sheet is not for this talk; the hash is not the
 * hash of these terms and this club season; the terms fail `validateSheet` (never store an illegal
 * sheet).
 */
export function setSheetSql(a: {
  talkId: number
  version: number
  sheet: Sheet
  hash: string
  now: Date
}): SQL {
  return sql`update front_office_negotiations as n
    set sheet_version = ${a.version}, sheet_json = ${json(a.sheet)}, sheet_hash = ${a.hash},
      state = 'offered', updated_at = ${ts(a.now)}
    where n.id = ${a.talkId} and n.state in ('open', 'offered') and n.sheet_version < ${a.version}
    returning n.id`
}

export async function setSheet(
  a: { talkId: number; version: number; sheet: Sheet; hash: string },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<SetSheetResult> {
  return d.transaction(async (tx) => {
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(a.talkId, true)))[0]
    if (raw === undefined) return { ok: false, code: 'not_found' }
    const row = negotiationFromRow(raw)
    if (row.state !== 'open' && row.state !== 'offered') return { ok: false, code: 'not_open' }
    if (!Number.isInteger(a.version) || a.version <= row.sheetVersion)
      return { ok: false, code: 'stale_version' }
    if (a.sheet.talkId !== a.talkId || a.sheet.version !== a.version)
      return { ok: false, code: 'bad_sheet' }
    if (sheetHash(a.talkId, a.version, a.sheet.terms, row.clubSeasonId) !== a.hash)
      return { ok: false, code: 'bad_hash' }
    if (!validateSheet(a.sheet.terms, row.snapshot).ok) return { ok: false, code: 'bad_sheet' }
    const done = await tx.execute(setSheetSql({ ...a, now }))
    return done.length === 0 ? { ok: false, code: 'stale_version' } : { ok: true }
  })
}

// ── Spend ────────────────────────────────────────────────────────────────────

export const FO_SPEND_KIND_LIST = ['talk', 'goal', 'dot', 'announce'] as const

/** Append only. The same call also writes a `news_ai_usage` row (F7's recorder does that). */
export function recordSpendSql(
  a: { kind: SpendKind; refId: number | null; usd: number },
  now: Date,
): SQL {
  if (!(FO_SPEND_KIND_LIST as readonly string[]).includes(a.kind))
    throw new RangeError(`unknown spend kind ${a.kind}`)
  if (!Number.isFinite(a.usd) || a.usd < 0)
    throw new RangeError('spend must be a number of 0 or more')
  if ((a.kind === 'talk' || a.kind === 'goal') && a.refId === null)
    throw new RangeError(`spend kind ${a.kind} needs a ref id`)
  return sql`insert into front_office_spend (kind, ref_id, usd, at)
    values (${a.kind}, ${a.refId}::bigint, ${a.usd.toFixed(6)}::numeric, ${ts(now)})`
}

export async function recordSpend(
  a: { kind: SpendKind; refId: number | null; usd: number },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<void> {
  await d.execute(recordSpendSql(a, now))
}

/**
 * The normal usage row of the same call (`news_ai_usage`), so the Press Box overview and the
 * global monthly limit keep working (design 9). The purpose CHECK stays `write` or `review`.
 */
export function recordNewsUsageSql(row: FoUsageRow, now: Date): SQL {
  if (!['write', 'review'].includes(row.purpose as string))
    throw new RangeError('news usage purpose must be write or review')
  if (!Number.isFinite(row.costUsd) || row.costUsd < 0)
    throw new RangeError('cost must be a number of 0 or more')
  for (const n of [row.inputTokens, row.outputTokens, row.cacheReadTokens, row.cacheWriteTokens])
    if (!Number.isInteger(n) || n < 0) throw new RangeError('token counts must be whole numbers')
  return sql`insert into news_ai_usage
      (purpose, model, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens, cost_usd, created_at)
    values (${row.purpose}, ${row.model}, ${row.inputTokens}, ${row.outputTokens},
      ${row.cacheReadTokens}, ${row.cacheWriteTokens}, ${row.costUsd.toFixed(6)}::numeric, ${ts(now)})`
}

export async function recordFoNewsUsage(
  row: FoUsageRow,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<void> {
  await d.execute(recordNewsUsageSql(row, now))
}

/** Both rows of one model call in ONE transaction: the front office spend and the news usage. */
export async function recordSpendAndUsage(
  a: { kind: SpendKind; refId: number | null; usage: FoUsageRow },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<void> {
  const spend = recordSpendSql({ kind: a.kind, refId: a.refId, usd: a.usage.costUsd }, now)
  const usage = recordNewsUsageSql(a.usage, now)
  await d.transaction(async (tx) => {
    await tx.execute(spend)
    await tx.execute(usage)
  })
}

export function spentOnRefSql(kind: SpendKind, refId: number): SQL {
  return sql`select coalesce(sum(s.usd), 0) as total from front_office_spend s
    where s.kind = ${kind} and s.ref_id = ${refId}::bigint`
}

type TotalRaw = { total: string | number | null }

export async function spentOnRef(
  kind: SpendKind,
  refId: number,
  d: FoDb = foDb(),
): Promise<number> {
  return num((await d.execute<TotalRaw>(spentOnRefSql(kind, refId)))[0]?.total ?? 0)
}

/** What one talk has cost so far (kind `talk`). */
export const talkSpend = (talkId: number, d: FoDb = foDb()): Promise<number> =>
  spentOnRef('talk', talkId, d)

export function spentSinceSql(sinceIso: string): SQL {
  return sql`select coalesce(sum(s.usd), 0) as total from front_office_spend s
    where s.at >= ${sinceIso}::timestamptz`
}

export async function spentSince(sinceIso: string, d: FoDb = foDb()): Promise<number> {
  return num((await d.execute<TotalRaw>(spentSinceSql(sinceIso)))[0]?.total ?? 0)
}

/** Front office spend in the America/Edmonton calendar month that contains `now`. */
export function monthSpendSql(now: Date): SQL {
  return sql`select coalesce(sum(s.usd), 0) as total from front_office_spend s
    where s.at >= (date_trunc('month', ${now.toISOString()}::timestamptz at time zone 'America/Edmonton')
        at time zone 'America/Edmonton')`
}

export async function monthSpend(now: Date, d: FoDb = foDb()): Promise<number> {
  return num((await d.execute<TotalRaw>(monthSpendSql(now)))[0]?.total ?? 0)
}

// ── The do-not-sign flag ─────────────────────────────────────────────────────

const NOTE_MAX = 500

/** Upsert: one row per player per club season. A blank note is stored as null. */
export function setNoSignSql(
  a: { playerId: number; clubSeasonId: number; note: string | null },
  now: Date,
): SQL {
  const note = a.note === null || a.note.trim() === '' ? null : a.note.trim()
  if (note !== null && note.length > NOTE_MAX)
    throw new RangeError(`note is over ${String(NOTE_MAX)} characters`)
  return sql`insert into front_office_no_sign (player_id, club_season_id, note, created_at)
    values (${a.playerId}, ${a.clubSeasonId}, ${note}, ${ts(now)})
    on conflict (player_id, club_season_id) do update set note = excluded.note
    returning id`
}

export async function setNoSign(
  a: { playerId: number; clubSeasonId: number; note: string | null; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<void> {
  const now = a.now ?? new Date()
  const statement = setNoSignSql(a, now)
  await d.transaction(async (tx) => {
    await tx.execute(statement)
    await writeFoAudit(
      tx,
      a.actor,
      {
        kind: 'fo_no_sign',
        target: `player ${String(a.playerId)}`,
        summary: `Do not sign at the deadline set for player ${String(a.playerId)}`,
      },
      now,
    )
  })
}

export function clearNoSignSql(playerId: number, clubSeasonId: number): SQL {
  return sql`delete from front_office_no_sign
    where player_id = ${playerId} and club_season_id = ${clubSeasonId}
    returning id`
}

/** Returns true when a flag was removed. */
export async function clearNoSign(
  a: { playerId: number; clubSeasonId: number; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<boolean> {
  const now = a.now ?? new Date()
  return d.transaction(async (tx) => {
    const rows = await tx.execute(clearNoSignSql(a.playerId, a.clubSeasonId))
    if (rows.length === 0) return false
    await writeFoAudit(
      tx,
      a.actor,
      {
        kind: 'fo_no_sign_clear',
        target: `player ${String(a.playerId)}`,
        summary: `Do not sign at the deadline cleared for player ${String(a.playerId)}`,
      },
      now,
    )
    return true
  })
}

/** Admin and service use: the flags of a club season WITH the private note. */
export function listNoSignSql(clubSeasonId: number): SQL {
  return sql`select ns.player_id, ns.club_season_id, ns.note, ns.created_at
    from front_office_no_sign ns where ns.club_season_id = ${clubSeasonId}
    order by ns.player_id`
}

type NoSignRaw = {
  player_id: number | string
  club_season_id: number | string
  note: string | null
  created_at: Date | string
}

export async function listNoSign(clubSeasonId: number, d: FoDb = foDb()): Promise<NoSignRow[]> {
  const rows = await d.execute<NoSignRaw>(listNoSignSql(clubSeasonId))
  return rows.map((r) => ({
    playerId: num(r.player_id),
    clubSeasonId: num(r.club_season_id),
    note: r.note,
    createdAt: isoOf(r.created_at),
  }))
}

/** Service use: ids only, never the private note. */
export function listNoSignIdsSql(clubSeasonId: number): SQL {
  return sql`select ns.player_id from front_office_no_sign ns where ns.club_season_id = ${clubSeasonId}
    order by ns.player_id`
}

export async function listNoSignPlayerIds(
  clubSeasonId: number,
  d: FoDb = foDb(),
): Promise<number[]> {
  const rows = await d.execute<{ player_id: number | string }>(listNoSignIdsSql(clubSeasonId))
  return rows.map((r) => num(r.player_id))
}

// ── The operator's controls on a talk (design 8.4) ──────────────────────────

export type ControlResult =
  | { ok: true; state: NegotiationState }
  | { ok: false; code: 'not_found' | 'wrong_state' }

/** Freeze: nothing moves. Only a talk that is going and not mid-execution (`accepted` is refused). */
const FREEZABLE: readonly NegotiationState[] = ['open', 'offered', 'parked', 'idle']

/**
 * Resume goes back to a state read from the row, not from memory: a sheet on the table gives
 * `offered`, else `open`. (A talk frozen in `parked` or `idle` comes back `offered`/`open`; the
 * spend gate and the silence clock decide again.)
 */
export function resumeStateOf(
  row: Pick<NegotiationRow, 'sheetVersion' | 'sheet'>,
): 'offered' | 'open' {
  return row.sheetVersion > 0 && row.sheet !== null ? 'offered' : 'open'
}

async function control(
  a: {
    talkId: number
    actor: FoActor
    now: Date
    kind: 'fo_freeze' | 'fo_resume' | 'fo_abort'
    verb: string
  },
  decide: (row: NegotiationRow) => NegotiationState | null,
  reason: string | null,
  d: FoDb,
): Promise<ControlResult> {
  return d.transaction(async (tx) => {
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(a.talkId, true)))[0]
    if (raw === undefined) return { ok: false, code: 'not_found' }
    const row = negotiationFromRow(raw)
    const next = decide(row)
    if (next === null) return { ok: false, code: 'wrong_state' }
    await tx.execute(sql`update front_office_negotiations as n
      set state = ${next}, ended_reason = ${reason}, updated_at = ${ts(a.now)}
      where n.id = ${a.talkId}`)
    await writeFoAudit(
      tx,
      a.actor,
      {
        kind: a.kind,
        target: `talk ${String(a.talkId)}`,
        summary: `Talk ${String(a.talkId)} ${a.verb}`,
      },
      a.now,
    )
    return { ok: true, state: next }
  })
}

export function freezeTalk(
  a: { talkId: number; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<ControlResult> {
  return control(
    { ...a, now: a.now ?? new Date(), kind: 'fo_freeze', verb: 'frozen' },
    (r) => (FREEZABLE.includes(r.state) ? 'frozen' : null),
    null,
    d,
  )
}

export function resumeTalk(
  a: { talkId: number; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<ControlResult> {
  return control(
    { ...a, now: a.now ?? new Date(), kind: 'fo_resume', verb: 'resumed' },
    (r) => (r.state === 'frozen' ? resumeStateOf(r) : null),
    null,
    d,
  )
}

/**
 * Abort: `cancelled`, the deal is unchanged, and the slot is free again (the unique index leaves a
 * `cancelled` row out). Refused for `executed` (Undo it first), `cancelled`, `reversed` and `overridden`.
 */
export function abortTalk(
  a: { talkId: number; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<ControlResult> {
  return control(
    { ...a, now: a.now ?? new Date(), kind: 'fo_abort', verb: 'aborted' },
    (r) => (ABORT_REFUSED.includes(r.state) ? null : 'cancelled'),
    'aborted by the operator',
    d,
  )
}

/**
 * Abort never touches a finished talk: `executed` (Undo it first), `cancelled` (already free), and
 * `reversed` / `overridden` (the player's talks for the season ended on purpose; only the explicit
 * Reopen below frees them).
 */
const ABORT_REFUSED: readonly NegotiationState[] = [
  'executed',
  'cancelled',
  'reversed',
  'overridden',
]

/**
 * The service drops a talk whose thread never started (F9: "a failed thread start leaves no
 * talk"). One guarded `UPDATE`: only a brand-new `talks` row still `open` with no thread, no round
 * and no sheet, so a talk that has begun is never touched. `cancelled` frees the slot.
 */
export function cancelUnstartedTalkSql(talkId: number, reason: string, now: Date): SQL {
  return sql`update front_office_negotiations as n
    set state = 'cancelled', ended_reason = ${reason.slice(0, 300)}, updated_at = ${ts(now)}
    where n.id = ${talkId} and n.state = 'open' and n.thread_id is null and n.rounds_used = 0
      and n.sheet_version = 0 and n.accepted_at is null
    returning n.id`
}

/** True when the talk was cancelled. One `fo_open_cancelled` audit line (talk id only) in the same transaction. */
export async function cancelUnstartedTalk(
  a: { talkId: number; reason: string },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<boolean> {
  return d.transaction(async (tx) => {
    const done = await tx.execute(cancelUnstartedTalkSql(a.talkId, a.reason, now))
    if (done.length === 0) return false
    await writeFoAudit(
      tx,
      FO_SYSTEM_ACTOR,
      {
        kind: 'fo_open_cancelled',
        target: `talk ${String(a.talkId)}`,
        summary: `Talk ${String(a.talkId)} cancelled: the thread did not start`,
      },
      now,
    )
    return true
  })
}

/** Only a talk the operator ended by Undo or by a GM override can be reopened. */
const REOPENABLE: readonly NegotiationState[] = ['reversed', 'overridden']

export const REOPEN_SUFFIX = ' (reopened by the operator)'
/** `ended_reason` has a 300-char CHECK; the suffix must always fit, so the old text is cut, not the suffix. */
const ENDED_REASON_MAX = 300

/**
 * One guarded `UPDATE`: state `reversed` or `overridden` only (a second press, or any other state,
 * changes nothing). The talk becomes `cancelled`, which the unique index leaves out, so the player
 * may open talks again this season. `ended_reason` is kept, with the suffix added inside the CHECK.
 */
export function reopenTalkSql(talkId: number, now: Date): SQL {
  const keep = ENDED_REASON_MAX - REOPEN_SUFFIX.length
  return sql`update front_office_negotiations as n
    set state = 'cancelled',
      ended_reason = left(coalesce(n.ended_reason, ''), ${keep}::int) || ${REOPEN_SUFFIX}::text,
      updated_at = ${ts(now)}
    where n.id = ${talkId} and n.state in ('reversed', 'overridden')
    returning n.id`
}

/**
 * Reopen talks (operator decision 2026-12-03): from `reversed` or `overridden` only; every other
 * state is `wrong_state`. Writes one `fo_reopen` audit line (talk id only: no names, no notes).
 */
export async function reopenTalk(
  a: { talkId: number; actor: FoActor; now?: Date },
  d: FoDb = foDb(),
): Promise<ControlResult> {
  const now = a.now ?? new Date()
  return d.transaction(async (tx) => {
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(a.talkId, true)))[0]
    if (raw === undefined) return { ok: false, code: 'not_found' }
    if (!REOPENABLE.includes(negotiationFromRow(raw).state))
      return { ok: false, code: 'wrong_state' }
    const done = await tx.execute(reopenTalkSql(a.talkId, now))
    if (done.length === 0) return { ok: false, code: 'wrong_state' }
    await writeFoAudit(
      tx,
      a.actor,
      {
        kind: 'fo_reopen',
        target: `talk ${String(a.talkId)}`,
        summary: `Talk ${String(a.talkId)} reopened`,
      },
      now,
    )
    return { ok: true, state: 'cancelled' }
  })
}

// ── Announcements (design 8.3) ───────────────────────────────────────────────

/**
 * One `UPDATE ... RETURNING`: claims `executed` talks with no `announced_at` (oldest first, rows
 * another claimer holds are skipped), so no announcement comes before execution and none twice.
 * The result carries the executed deal and the player's name and press level, and NO snapshot.
 */
export function claimAnnouncementsSql(limit: number, now: Date): SQL {
  return sql`with claimed as (
      update front_office_negotiations as n
      set announced_at = ${ts(now)}, updated_at = ${ts(now)}
      where n.id in (
        select q.id from front_office_negotiations q
        where q.state = 'executed' and q.announced_at is null
        order by q.executed_at, q.id
        limit ${limit}
        for update skip locked)
      returning n.id, n.player_id, n.club_season_id, n.origin, n.mode, n.executed_contract_id,
        n.executed_at, n.accepted_by, n.thread_id, n.announced_at
    )
    select x.id, x.player_id, x.club_season_id, x.origin, x.mode, x.executed_contract_id,
      x.executed_at, x.accepted_by, x.thread_id, x.announced_at,
      c.contract_type, c.cap_hit, c.length_years, c.signed_season_id,
      p.gamertag, ${FO_DISPLAY_NAME_SQL} as name, coalesce(pp.press_level, 'full') as press_level
    from claimed x
    join player_contracts c on c.id = x.executed_contract_id
    join players p on p.id = x.player_id
    left join player_profiles pp on pp.player_id = p.id
    order by x.executed_at, x.id`
}

type AnnounceRaw = {
  id: number | string
  player_id: number | string
  club_season_id: number | string
  origin: NegotiationRow['origin']
  mode: NegotiationRow['mode']
  executed_contract_id: number | string
  executed_at: Date | string
  accepted_by: NegotiationRow['acceptedBy']
  thread_id: string | null
  announced_at: Date | string
  contract_type: string
  cap_hit: number | string
  length_years: number | string
  signed_season_id: number | string
  gamertag: string
  name?: string | null
  press_level: string | null
}

export async function claimAnnouncements(
  limit: number,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<AnnounceRow[]> {
  if (!Number.isInteger(limit) || limit <= 0) return []
  const rows = await d.execute<AnnounceRaw>(claimAnnouncementsSql(limit, now))
  return rows.map((r) => ({
    id: num(r.id),
    playerId: num(r.player_id),
    clubSeasonId: num(r.club_season_id),
    origin: r.origin,
    mode: r.mode,
    executedContractId: num(r.executed_contract_id),
    executedAt: isoOf(r.executed_at),
    acceptedBy: r.accepted_by,
    threadId: r.thread_id,
    announcedAt: isoOf(r.announced_at),
    deal: {
      contractType: r.contract_type,
      capHit: num(r.cap_hit),
      lengthYears: num(r.length_years),
      signedSeasonId: num(r.signed_season_id),
    },
    gamertag: r.gamertag,
    name: foNameOf(r),
    pressLevel: pressLevelOf(r.press_level),
  }))
}

// ── Admin reads (the only place `override_note` is read) ─────────────────────

export interface AdminNegotiation extends Omit<NegotiationRow, 'snapshot'> {
  gamertag: string
  /** The site display name. */
  name: string
  /** PRIVATE: the operator's reason for an override. Admin page only. */
  overrideNote: string | null
}

/** The admin page's list: no snapshot (the page needs none), with the private override note. */
export function listNegotiationsAdminSql(limit: number): SQL {
  return sql`select ${NEG_COLUMNS}, n.override_note, p.gamertag, ${FO_DISPLAY_NAME_SQL} as name
    from front_office_negotiations n
    join players p on p.id = n.player_id
    left join player_profiles pp on pp.player_id = p.id
    order by n.id desc
    limit ${limit}`
}

export async function listNegotiationsAdmin(
  limit = 100,
  d: FoDb = foDb(),
): Promise<AdminNegotiation[]> {
  const rows = await d.execute<
    NegRaw & { override_note: string | null; gamertag: string; name?: string | null }
  >(listNegotiationsAdminSql(Math.max(1, Math.min(500, Math.trunc(limit)))))
  return rows.map((r) => {
    const row = negotiationFromRow(r)
    // field by field on purpose: the snapshot never rides along by a spread
    return {
      id: row.id,
      playerId: row.playerId,
      clubSeasonId: row.clubSeasonId,
      origin: row.origin,
      state: row.state,
      mode: row.mode,
      baseContractId: row.baseContractId,
      patience: row.patience,
      roundsUsed: row.roundsUsed,
      threadId: row.threadId,
      openedAt: row.openedAt,
      lastPlayerAt: row.lastPlayerAt,
      sheetVersion: row.sheetVersion,
      sheet: row.sheet,
      sheetHash: row.sheetHash,
      acceptedAt: row.acceptedAt,
      acceptedBy: row.acceptedBy,
      executedContractId: row.executedContractId,
      executedAt: row.executedAt,
      announcedAt: row.announcedAt,
      endedReason: row.endedReason,
      gamertag: r.gamertag,
      name: foNameOf(r),
      overrideNote: r.override_note,
    }
  })
}
