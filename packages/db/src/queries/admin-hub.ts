import { sql, type SQL } from 'drizzle-orm'
import {
  calendarSql,
  currentPlace,
  foDb,
  foSeasonOf,
  settingsFromRow,
  settingsSql,
  type CalSeason,
  type FoTx,
} from './front-office.js'

// Admin hub (task admin-hub): the numbers on the "Needs you" list and the status strip of /admin.
// READ ONLY: every statement is a plain select. Each panel is read on its own and answers
//   { state: 'ok', value }   the read worked,
//   { state: 'not_ready' }   a table or column is missing (a migration is not on this database yet),
//   { state: 'error' }       any other failure.
// A failed panel never shows a count or a switch: the page says "could not be read" for it. A
// switch is ON only for a clear `true`; a missing row reads as OFF (the same rule as the code that
// obeys the switch). Raw SQL on purpose: every column is qualified with a table alias, and a test
// renders each statement without a database.

export type HubPanel<T> = { state: 'ok'; value: T } | { state: 'not_ready' } | { state: 'error' }

const num = (v: string | number | null | undefined): number => Number(v ?? 0)

/** PostgreSQL "undefined table" (42P01) or "undefined column" (42703), also behind a driver wrapper. */
export function isMissingRelation(err: unknown): boolean {
  let e: unknown = err
  for (let depth = 0; depth < 4 && typeof e === 'object' && e !== null; depth++) {
    const code = (e as { code?: unknown }).code
    if (code === '42P01' || code === '42703') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

async function readPanel<T>(run: () => Promise<T>): Promise<HubPanel<T>> {
  try {
    return { state: 'ok', value: await run() }
  } catch (err) {
    return isMissingRelation(err) ? { state: 'not_ready' } : { state: 'error' }
  }
}

// ── Statements ───────────────────────────────────────────────────────────────

/**
 * Claims the operator can still decide on the memory page: kind `claim`, trust `claim` (new) or
 * `contradicted` (the data disagrees), not expired. Not counted: a claim with no subject or with a
 * subject on "Leave me out" (the page hides it and draws no button). Confirmed and rejected claims
 * are decided, so they are not counted.
 */
export function claimsWaitingSql(now: Date): SQL {
  return sql`select count(*) as total
    from news_memory_events e
    where e.kind = 'claim'
      and e.trust in ('claim', 'contradicted')
      and (e.expires_at is null or e.expires_at > ${now.toISOString()}::timestamptz)
      and cardinality(e.subject_player_ids) > 0
      and not exists (
        select 1
        from unnest(e.subject_player_ids) as s(player_id)
        join player_profiles pp on pp.player_id = s.player_id
        where pp.press_level = 'out'
      )`
}

/** Contract proposals not yet approved (what "Approve all" on the contracts page approves). */
export function contractsWaitingSql(): SQL {
  return sql`select count(*) as total from player_contracts c where c.status = 'proposed'`
}

/** Front office talks that need a look: frozen, blocked (either kind) and parked (spend limit). */
export function foTalksSql(): SQL {
  return sql`select n.state, count(*) as total
    from front_office_negotiations n
    where n.state in ('frozen', 'blocked', 'blocked_stale', 'parked')
    group by n.state`
}

/** Memory to writers. */
export function memoryToWritersSql(): SQL {
  return sql`select s.to_writers from news_memory_settings s where s.id = 1`
}

/** The two claim switches (migration 0092 columns). */
export function claimSwitchesReadSql(): SQL {
  return sql`select s.claims_extract, s.claims_to_writers from news_memory_settings s where s.id = 1`
}

/** Player background questions (the B2 switch). */
export function backgroundSwitchSql(): SQL {
  return sql`select s.enabled from news_background_settings s where s.id = 1`
}

/** The news desk switch. */
export function newsDeskSwitchSql(): SQL {
  return sql`select s.enabled from news_settings s where s.id = 1`
}

/**
 * AI spend in the UTC calendar month that contains `now`: the same rule and the same text as the
 * news desk's `monthNewsSpendUsd`. The press bots and the front office write a `news_ai_usage` row
 * for each model call, so this one total is news + press + front office.
 */
export function aiSpendSql(now: Date): SQL {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1))
  return sql`select coalesce(sum(u.cost_usd), 0) as total
    from news_ai_usage u
    where u.created_at >= ${start.toISOString()}::timestamptz
      and u.created_at < ${end.toISOString()}::timestamptz`
}

/** The newest game (same order as `getLatestMatchId`): `played_at` is the game end. */
export function lastGameSql(): SQL {
  return sql`select m.id, m.played_at from matches m order by m.played_at desc, m.id desc limit 1`
}

// ── The panels ───────────────────────────────────────────────────────────────

export interface HubTalkCounts {
  frozen: number
  /** `blocked` and `blocked_stale` together. */
  blocked: number
  parked: number
}

export interface HubDeadline {
  /** "Season 2, NHL 27", or the running club season's label. */
  label: string
  /** The season end (ISO, UTC): the front office deadline. Null when the season has no end date. */
  endsAt: string | null
}

export interface AdminHubStatus {
  claimsWaiting: HubPanel<number>
  contractsWaiting: HubPanel<number>
  foTalks: HubPanel<HubTalkCounts>
  foSwitches: HubPanel<{ talksOn: boolean; goalsOn: boolean; deadlineOn: boolean }>
  /** The running club season (null value: none has started). */
  deadline: HubPanel<HubDeadline | null>
  newsDesk: HubPanel<boolean>
  memoryToWriters: HubPanel<boolean>
  claimSwitches: HubPanel<{ extract: boolean; toWriters: boolean }>
  background: HubPanel<boolean>
  aiSpendUsd: HubPanel<number>
  lastGame: HubPanel<{ matchId: number; playedAt: string } | null>
}

type Row = Record<string, unknown>

export function hubTalkCountsFrom(rows: readonly Row[]): HubTalkCounts {
  const by = (state: string): number =>
    rows.filter((r) => r.state === state).reduce((s, r) => s + num(r.total as string), 0)
  return {
    frozen: by('frozen'),
    blocked: by('blocked') + by('blocked_stale'),
    parked: by('parked'),
  }
}

/** A switch is ON only for a clear `true`; no row is OFF. */
const isOn = (v: unknown): boolean => v === true

/** All panels, read in parallel, each on its own. Never throws. */
export async function loadAdminHubStatus(now: Date, d: FoTx = foDb()): Promise<AdminHubStatus> {
  const one = (q: SQL): Promise<Row | undefined> => d.execute<Row>(q).then((rows) => rows[0])
  const count = (q: SQL): Promise<number> => one(q).then((r) => num(r?.total as string))

  const [
    claimsWaiting,
    contractsWaiting,
    foTalks,
    foSwitches,
    deadline,
    newsDesk,
    memoryToWriters,
    claimSwitches,
    background,
    aiSpendUsd,
    lastGame,
  ] = await Promise.all([
    readPanel(() => count(claimsWaitingSql(now))),
    readPanel(() => count(contractsWaitingSql())),
    readPanel(async () => hubTalkCountsFrom(await d.execute<Row>(foTalksSql()))),
    readPanel(async () => {
      const s = settingsFromRow((await one(settingsSql())) as Parameters<typeof settingsFromRow>[0])
      return { talksOn: s.talksOn, goalsOn: s.goalsOn, deadlineOn: s.deadlineOn }
    }),
    readPanel(async (): Promise<HubDeadline | null> => {
      const rows = await d.execute<Row>(calendarSql())
      const cal: CalSeason[] = rows.map((r) => ({
        id: num(r.id as string),
        titleId: num(r.game_title_id as string),
        titleName: String(r.title_name),
        number: num(r.number as string),
        startsAt: new Date(r.starts_at as string),
        endsAt: r.ends_at === null ? null : new Date(r.ends_at as string),
      }))
      const place = currentPlace(cal, now)
      const season = place === null ? null : foSeasonOf(cal, place)
      return season === null ? null : { label: season.label, endsAt: season.endsAt }
    }),
    readPanel(async () => isOn((await one(newsDeskSwitchSql()))?.enabled)),
    readPanel(async () => isOn((await one(memoryToWritersSql()))?.to_writers)),
    readPanel(async () => {
      const r = await one(claimSwitchesReadSql())
      return { extract: isOn(r?.claims_extract), toWriters: isOn(r?.claims_to_writers) }
    }),
    readPanel(async () => isOn((await one(backgroundSwitchSql()))?.enabled)),
    readPanel(() => count(aiSpendSql(now))),
    readPanel(async () => {
      const r = await one(lastGameSql())
      return r === undefined
        ? null
        : {
            matchId: num(r.id as string),
            playedAt: new Date(r.played_at as string).toISOString(),
          }
    }),
  ])

  return {
    claimsWaiting,
    contractsWaiting,
    foTalks,
    foSwitches,
    deadline,
    newsDesk,
    memoryToWriters,
    claimSwitches,
    background,
    aiSpendUsd,
    lastGame,
  }
}

/** Every statement of the hub with a sample `now`, for the render script and the read-only test. */
export function adminHubStatements(now: Date): { name: string; query: SQL }[] {
  return [
    { name: 'claims_waiting', query: claimsWaitingSql(now) },
    { name: 'contracts_waiting', query: contractsWaitingSql() },
    { name: 'fo_talks', query: foTalksSql() },
    { name: 'fo_switches', query: settingsSql() },
    { name: 'club_seasons', query: calendarSql() },
    { name: 'news_desk_switch', query: newsDeskSwitchSql() },
    { name: 'memory_to_writers', query: memoryToWritersSql() },
    { name: 'claim_switches', query: claimSwitchesReadSql() },
    { name: 'background_switch', query: backgroundSwitchSql() },
    { name: 'ai_spend_month', query: aiSpendSql(now) },
    { name: 'last_game', query: lastGameSql() },
  ]
}
