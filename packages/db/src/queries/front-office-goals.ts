/* eslint-disable @typescript-eslint/consistent-type-definitions -- raw row types must be type aliases for db.execute<T> */
import { sql, type SQL } from 'drizzle-orm'
import {
  FO_CONTRACT_TYPES,
  FO_GOAL_STATUSES,
  POSITION_GROUPS,
  POSITION_SPLIT_WINDOW,
  clubNormsOf,
  positionSplitOf,
  teamRecordSplitOf,
  type ClubGroupNorm,
  type CountedGame,
  type DealTerms,
  type DeadlineCandidate,
  type FoContractType,
  type ForwardSlot,
  type GoalPatch,
  type GoalRow,
  type GoalStatus,
  type GroupTotals,
  type NegotiationRow,
  type NegotiationState,
  type NewGoal,
  type OpenGoalRow,
  type PositionGroup,
  type PositionSplit,
  type TeamRecordSplit,
} from '../front-office/index.js'
import { seasonsLeftOf } from '../news/memory/detect-contract-year.js'
import { activeTitleSql } from './news-memory-sources.js'
import {
  DISCORD_ID_SQL,
  FO_DISPLAY_NAME_SQL,
  HUMAN_CURRENT_SQL,
  NEG_COLUMNS,
  contractFromDealRow,
  currentPlace,
  foDb,
  foNameOf,
  isoOf,
  loadCalendar,
  negotiationFromRow,
  num,
  parseJson,
  playerFromRow,
  pressLevelOf,
  type FoDb,
  type NegRaw,
} from './front-office.js'

// Front office, step 1: goal rows, goal evidence, the coach's word and the deadline candidates
// (design 7.4, 10). Raw SQL with every column qualified by a table alias. Counted games follow the
// same rule as the memory loaders (`news-memory-claims.ts`): the active title only (a quarantined
// or archived title is never active, and quarantined matches are not in `matches`), and
// `m.result <> 'DNF'`. An AI goalie (`players.ai_goalie_side`) is never a player here.

const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`
const json = (v: unknown): SQL => sql`${JSON.stringify(v)}::jsonb`

// ── Goal rows ────────────────────────────────────────────────────────────────

export const GOAL_COLUMNS = sql`g.id, g.player_id, g.club_season_id, g.setter, g.kind, g.spec, g.status,
  g.from_at, g.result, g.thread_id, g.proposed_at, g.decided_at, g.checked_at`

type GoalRaw = {
  id: number | string
  player_id: number | string
  club_season_id: number | string
  setter: GoalRow['setter']
  kind: string
  spec: unknown
  status: GoalStatus
  from_at: Date | string | null
  result: unknown
  thread_id: string | null
  proposed_at: Date | string
  decided_at: Date | string | null
  checked_at: Date | string | null
}

const isoOrNull = (v: Date | string | null): string | null => (v === null ? null : isoOf(v))

export function goalFromRow(r: GoalRaw): GoalRow {
  return {
    id: num(r.id),
    playerId: num(r.player_id),
    clubSeasonId: num(r.club_season_id),
    setter: r.setter,
    kind: r.kind,
    spec: parseJson<unknown>(r.spec),
    status: r.status,
    fromAt: isoOrNull(r.from_at),
    result: r.result === null ? null : parseJson<unknown>(r.result),
    threadId: r.thread_id,
    proposedAt: isoOf(r.proposed_at),
    decidedAt: isoOrNull(r.decided_at),
    checkedAt: isoOrNull(r.checked_at),
  }
}

/** A goal starts `proposed`. RETURNING cannot use the alias `g`, so the columns are bare. */
export function insertGoalSql(g: NewGoal, now: Date): SQL {
  return sql`insert into front_office_goals (player_id, club_season_id, setter, kind, spec, status, thread_id, proposed_at)
    values (${g.playerId}, ${g.clubSeasonId}, ${g.setter}, ${g.kind}, ${json(g.spec)}, 'proposed', ${g.threadId}, ${ts(now)})
    returning id, player_id, club_season_id, setter, kind, spec, status, from_at, result, thread_id,
      proposed_at, decided_at, checked_at`
}

export async function saveGoal(
  g: NewGoal,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<GoalRow> {
  const r = (await d.execute<GoalRaw>(insertGoalSql(g, now)))[0]
  if (r === undefined) throw new Error('front_office_goals insert returned no row')
  return goalFromRow(r)
}

export function goalByIdSql(id: number): SQL {
  return sql`select ${GOAL_COLUMNS} from front_office_goals g where g.id = ${id}`
}

const GOAL_PATCH_COLUMNS = {
  spec: 'spec',
  status: 'status',
  fromAt: 'from_at',
  result: 'result',
  threadId: 'thread_id',
  decidedAt: 'decided_at',
  checkedAt: 'checked_at',
} as const

/**
 * A guarded update (the player accepts, a counter, an expiry). Only a goal that is still
 * `proposed` or `active` changes: a closed goal never does (I12), whatever the patch says.
 * An unknown status or key throws.
 */
export function updateGoalSql(id: number, patch: GoalPatch): SQL | null {
  const sets: SQL[] = []
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (!(key in GOAL_PATCH_COLUMNS)) throw new RangeError(`updateGoal may not write ${key}`)
    const col = GOAL_PATCH_COLUMNS[key as keyof typeof GOAL_PATCH_COLUMNS]
    let v: SQL
    if (key === 'status') {
      if (!(FO_GOAL_STATUSES as readonly string[]).includes(value as string))
        throw new RangeError(`unknown goal status ${JSON.stringify(value)}`)
      v = sql`${value}`
    } else if (key === 'spec' || key === 'result') {
      v = value === null ? sql`null` : json(value)
    } else if (key === 'fromAt' || key === 'decidedAt' || key === 'checkedAt') {
      v = typeof value === 'string' ? sql`${value}::timestamptz` : sql`null`
    } else {
      v = sql`${value}`
    }
    sets.push(sql`${sql.identifier(col)} = ${v}`)
  }
  if (sets.length === 0) return null
  return sql`update front_office_goals as g set ${sql.join(sets, sql`, `)}
    where g.id = ${id} and g.status in ('proposed', 'active')
    returning g.id, g.player_id, g.club_season_id, g.setter, g.kind, g.spec, g.status, g.from_at,
      g.result, g.thread_id, g.proposed_at, g.decided_at, g.checked_at`
}

export async function updateGoal(id: number, patch: GoalPatch, d: FoDb = foDb()): Promise<GoalRow> {
  const statement = updateGoalSql(id, patch)
  if (statement !== null) {
    const r = (await d.execute<GoalRaw>(statement))[0]
    if (r !== undefined) return goalFromRow(r)
  }
  const current = (await d.execute<GoalRaw>(goalByIdSql(id)))[0]
  if (current === undefined) throw new Error(`goal ${String(id)} not found`)
  return goalFromRow(current)
}

export function listGoalsForSql(playerId: number, clubSeasonId: number): SQL {
  return sql`select ${GOAL_COLUMNS} from front_office_goals g
    where g.player_id = ${playerId} and g.club_season_id = ${clubSeasonId}
    order by g.id`
}

export async function listGoalsFor(
  playerId: number,
  clubSeasonId: number,
  d: FoDb = foDb(),
): Promise<GoalRow[]> {
  const rows = await d.execute<GoalRaw>(listGoalsForSql(playerId, clubSeasonId))
  return rows.map(goalFromRow)
}

/** Open goals (`proposed`, `active`) with the player's press level, read again every pass. */
export function listOpenGoalsSql(): SQL {
  return sql`select ${GOAL_COLUMNS}, coalesce(pp.press_level, 'full') as press_level
    from front_office_goals g
    join players p on p.id = g.player_id
    left join player_profiles pp on pp.player_id = p.id
    where g.status in ('proposed', 'active') and p.ai_goalie_side is null
    order by g.id`
}

export async function listOpenGoals(d: FoDb = foDb()): Promise<GoalRow[]> {
  const rows = await d.execute<GoalRaw>(listOpenGoalsSql())
  return rows.map(goalFromRow)
}

export async function listOpenGoalsForCheck(d: FoDb = foDb()): Promise<OpenGoalRow[]> {
  const rows = await d.execute<GoalRaw & { press_level: string | null }>(listOpenGoalsSql())
  return rows.map((r) => ({ ...goalFromRow(r), pressLevel: pressLevelOf(r.press_level) }))
}

export type GoalCheckWrite = {
  id: number
  status: GoalStatus
  result: unknown
  checkedAt: string
}

/** Closed results only: `met`, `partly`, `missed`, `void`. */
const CLOSED_STATUSES: readonly GoalStatus[] = ['met', 'partly', 'missed', 'void']

/**
 * One check result. The guard `status in ('proposed', 'active')` means a goal that is already
 * closed is never touched, even if two passes overlap: a goal is decided once (design 10.3).
 */
export function applyGoalCheckSql(u: GoalCheckWrite): SQL {
  if (!CLOSED_STATUSES.includes(u.status))
    throw new RangeError(`a check closes a goal; ${u.status} is not a closed result`)
  return sql`update front_office_goals as g
    set status = ${u.status}, result = ${u.result === null ? sql`null` : json(u.result)},
      checked_at = ${u.checkedAt}::timestamptz
    where g.id = ${u.id} and g.status in ('proposed', 'active')
    returning g.id`
}

/** Applies the results in one transaction. Returns the ids it changed. Empty list: no database call. */
export async function applyGoalChecks(
  updates: readonly GoalCheckWrite[],
  d: FoDb = foDb(),
): Promise<number[]> {
  if (updates.length === 0) return []
  return d.transaction(async (tx) => {
    const changed: number[] = []
    for (const u of updates) {
      const rows = await tx.execute<{ id: number | string }>(applyGoalCheckSql(u))
      for (const r of rows) changed.push(num(r.id))
    }
    return changed
  })
}

// ── Counted games ────────────────────────────────────────────────────────────

/**
 * The group a game was played at: `goalie` is G, `defenseMen` is D, everything else F. A game
 * with no position of its own uses the player's last position (`players.position`).
 */
const GROUP_SQL = sql`case
  when s.is_goalie or coalesce(s.position, p.position) = 'goalie' then 'G'
  when coalesce(s.position, p.position) = 'defenseMen' then 'D'
  else 'F' end`

/**
 * `pos` is the position word behind the group (`center`, `leftWing`, `rightWing`, `defenseMen`,
 * `goalie`), by the same rule as the group: the game's own position, else the player's last one.
 * A forward game reads its forward position from it.
 */
const GAME_COLUMNS = sql`m.played_at, s.goals, s.assists, s.pim, ${GROUP_SQL} as grp,
  coalesce(s.position, p.position) as pos,
  coalesce(s.saves, 0) as saves, coalesce(s.shots_against, 0) as shots_against`

export type GameRaw = {
  goal_id?: number | string
  played_at: Date | string
  goals: number | string
  assists: number | string
  pim: number | string
  grp: string
  pos?: string | null
  saves: number | string
  shots_against: number | string
}

const SLOT_OF: Readonly<Record<string, ForwardSlot>> = {
  leftWing: 'LW',
  center: 'C',
  rightWing: 'RW',
}

export function gameFromRow(r: GameRaw): CountedGame {
  const position = r.grp === 'G' ? 'G' : r.grp === 'D' ? 'D' : 'F'
  // Only a forward game has a forward position; an unknown word gives none (the game stays F).
  const slot = position === 'F' && typeof r.pos === 'string' ? SLOT_OF[r.pos] : undefined
  return {
    playedAt: isoOf(r.played_at),
    goals: num(r.goals),
    assists: num(r.assists),
    pim: num(r.pim),
    position,
    ...(slot === undefined ? {} : { slot }),
    saves: num(r.saves),
    shotsAgainst: num(r.shots_against),
  }
}

/** Counted games of one human player in the active title from an instant on, oldest first. */
export function countedGamesSql(playerId: number, fromIso: string): SQL {
  return sql`select ${GAME_COLUMNS}
    from player_match_stats s
    join players p on p.id = s.player_id
    join matches m on m.id = s.match_id
    where s.player_id = ${playerId}
      and p.ai_goalie_side is null
      and m.game_title_id = (${activeTitleSql()})
      and m.result <> 'DNF'
      and m.played_at >= ${fromIso}::timestamptz
    order by m.played_at, m.id`
}

export async function listCountedGames(
  playerId: number,
  fromIso: string,
  d: FoDb = foDb(),
): Promise<CountedGame[]> {
  const rows = await d.execute<GameRaw>(countedGamesSql(playerId, fromIso))
  return rows.map(gameFromRow)
}

export interface GoalEvidenceInput {
  id: number
  playerId: number
  /** ISO time the window starts. */
  fromAt: string
}

/** `(values ...) as c(goal_id, player_id, from_at)`: one row per goal, so one query serves all. */
function goalValuesSql(goals: readonly GoalEvidenceInput[]): SQL {
  const rows = goals.map(
    (g) => sql`(${g.id}::bigint, ${g.playerId}::int, ${g.fromAt}::timestamptz)`,
  )
  return sql`(values ${sql.join(rows, sql`, `)}) as c(goal_id, player_id, from_at)`
}

/** Counted games of each goal's player from the goal's `from_at` on, oldest first (one query). */
export function goalEvidenceSql(goals: readonly GoalEvidenceInput[]): SQL {
  return sql`select c.goal_id, ${GAME_COLUMNS}
    from ${goalValuesSql(goals)}
    join player_match_stats s on s.player_id = c.player_id
    join players p on p.id = s.player_id
    join matches m on m.id = s.match_id
    where p.ai_goalie_side is null
      and m.game_title_id = (${activeTitleSql()})
      and m.result <> 'DNF'
      and m.played_at >= c.from_at
    order by c.goal_id, m.played_at, m.id`
}

/**
 * Evidence for a batch of goals: ONE query in all (the games carry every number a check needs;
 * `loadClaimEvidence` needs a second one for totals, a goal check does not). Counted games only,
 * active title only. An empty list does not touch the database. A goal with no game gets an empty
 * list.
 */
export async function loadGoalEvidence(
  goals: readonly GoalEvidenceInput[],
  d: FoDb = foDb(),
): Promise<Map<number, { fromAt: string; games: CountedGame[] }>> {
  const out = new Map<number, { fromAt: string; games: CountedGame[] }>()
  if (goals.length === 0) return out
  for (const g of goals) out.set(g.id, { fromAt: new Date(g.fromAt).toISOString(), games: [] })
  const rows = await d.execute<GameRaw>(goalEvidenceSql(goals))
  for (const r of rows) {
    const ev = out.get(num(r.goal_id ?? 0))
    if (ev !== undefined) ev.games.push(gameFromRow(r))
  }
  return out
}

// ── Position split, club norms, team record (FIX-H data layer) ───────────────
// Read-only. The same counted games as above: the active title, `m.result <> 'DNF'`, no AI goalie.

/**
 * A player's last `window` counted games of the active title by position group (games and points
 * a game in each group). One read: `listCountedGames` over the whole title, then `positionSplitOf`.
 */
export async function getPositionSplit(
  playerId: number,
  window: number = POSITION_SPLIT_WINDOW,
  d: FoDb = foDb(),
): Promise<PositionSplit> {
  return positionSplitOf(await listCountedGames(playerId, '1970-01-01T00:00:00Z', d), window)
}

type GroupTotalsRaw = {
  grp: string
  games: number | string
  players: number | string
  goals: number | string | null
  assists: number | string | null
  saves: number | string | null
  shots_against: number | string | null
}

/**
 * The club's totals per position group over the counted games of the active title: one row for
 * each group that has a game. Every human player with a stat line counts (members and guests; an
 * AI goalie never). `excludePlayerId` leaves one player out, so a player is not part of the norm
 * he is set against; null leaves nobody out.
 */
export function clubGroupTotalsSql(excludePlayerId: number | null): SQL {
  const exclude = excludePlayerId === null ? sql`` : sql` and s.player_id <> ${excludePlayerId}`
  return sql`select t.grp, count(*) as games, count(distinct t.player_id) as players,
      sum(t.goals) as goals, sum(t.assists) as assists, sum(t.saves) as saves,
      sum(t.shots_against) as shots_against
    from (
      select ${GROUP_SQL} as grp, s.player_id, s.goals, s.assists,
        coalesce(s.saves, 0) as saves, coalesce(s.shots_against, 0) as shots_against
      from player_match_stats s
      join players p on p.id = s.player_id
      join matches m on m.id = s.match_id
      where p.ai_goalie_side is null
        and m.game_title_id = (${activeTitleSql()})
        and m.result <> 'DNF'${exclude}) t
    group by t.grp
    order by t.grp`
}

const isGroup = (v: string): v is PositionGroup =>
  (POSITION_GROUPS as readonly string[]).includes(v)

/** The club's norm per position group (points a game; save percentage for G). One query. */
export async function listClubGroupNorms(
  excludePlayerId: number | null = null,
  d: FoDb = foDb(),
): Promise<Record<PositionGroup, ClubGroupNorm>> {
  const rows = await d.execute<GroupTotalsRaw>(clubGroupTotalsSql(excludePlayerId))
  const totals: GroupTotals[] = []
  for (const r of rows) {
    // An unknown group word is left out: it is never counted as another group.
    if (!isGroup(r.grp)) continue
    totals.push({
      group: r.grp,
      games: num(r.games),
      players: num(r.players),
      goals: num(r.goals ?? 0),
      assists: num(r.assists ?? 0),
      saves: num(r.saves ?? 0),
      shotsAgainst: num(r.shots_against ?? 0),
    })
  }
  return clubNormsOf(totals)
}

type RecordRaw = {
  with_wins: number | string
  with_losses: number | string
  with_otl: number | string
  without_wins: number | string
  without_losses: number | string
  without_otl: number | string
}

/**
 * The team's counted games of the active title by result, split by whether the player has a stat
 * line in the game ("with him") or not ("without him"). One row, six counts.
 */
export function teamRecordSplitSql(playerId: number): SQL {
  return sql`select
      count(*) filter (where x.match_id is not null and m.result = 'WIN') as with_wins,
      count(*) filter (where x.match_id is not null and m.result = 'LOSS') as with_losses,
      count(*) filter (where x.match_id is not null and m.result = 'OTL') as with_otl,
      count(*) filter (where x.match_id is null and m.result = 'WIN') as without_wins,
      count(*) filter (where x.match_id is null and m.result = 'LOSS') as without_losses,
      count(*) filter (where x.match_id is null and m.result = 'OTL') as without_otl
    from matches m
    left join (select distinct s.match_id from player_match_stats s where s.player_id = ${playerId}) x
      on x.match_id = m.id
    where m.game_title_id = (${activeTitleSql()})
      and m.result <> 'DNF'`
}

/** The team's record this title with the player and without him (wins, losses, win percentage). */
export async function getTeamRecordSplit(
  playerId: number,
  d: FoDb = foDb(),
): Promise<TeamRecordSplit> {
  const rows = await d.execute<RecordRaw>(teamRecordSplitSql(playerId))
  const r = rows[0]
  return teamRecordSplitOf({
    with: {
      wins: num(r?.with_wins ?? 0),
      losses: num(r?.with_losses ?? 0),
      otl: num(r?.with_otl ?? 0),
    },
    without: {
      wins: num(r?.without_wins ?? 0),
      losses: num(r?.without_losses ?? 0),
      otl: num(r?.without_otl ?? 0),
    },
  })
}

// ── The coach's word (design 5.4) ────────────────────────────────────────────

const COACH_WINDOW = 10
const COACH_MIN_GAMES = 6
const COACH_UP = 0.1
const COACH_DOWN = 0.2

/** The numbers behind the coach's word: the last 10 counted games against the norm of all games given. */
export interface CoachForm {
  word: -1 | 0 | 1
  /** True when most of the games are goalie games (the measure is then save percentage). */
  goalie: boolean
  /** All counted games given. */
  games: number
  /** The games in the recent window (10 at most). */
  recentGames: number
  /** Points (goals plus assists) in the recent window. */
  recentPoints: number
  /** The measure over all games: points a game for a skater, save percentage for a goalie. */
  norm: number | null
  /** The same measure over the recent window. */
  recent: number | null
}

/**
 * Bunk's word with its numbers, pure: +1 when the last 10 counted games run 10% or more above the
 * player's own norm over all the games given (at least 6 games); -1 when 20% or more below; else 0.
 * The measure is points a game for a skater and save percentage for a goalie (a goalie's word
 * is nearly always 0: a save percentage rarely moves 10%). `games` are oldest first. Fewer than 6
 * games, or a norm of 0, give 0.
 */
export function coachFormOf(games: readonly CountedGame[]): CoachForm {
  const recentList = games.slice(-COACH_WINDOW)
  const goalie = games.filter((g) => g.position === 'G').length * 2 > games.length
  const measure = (list: readonly CountedGame[]): number | null => {
    if (goalie) {
      const shots = list.reduce((n, g) => n + g.shotsAgainst, 0)
      return shots > 0 ? list.reduce((n, g) => n + g.saves, 0) / shots : null
    }
    return list.length > 0 ? list.reduce((n, g) => n + g.goals + g.assists, 0) / list.length : null
  }
  const norm = measure(games)
  const recent = measure(recentList)
  let word: -1 | 0 | 1 = 0
  if (games.length >= COACH_MIN_GAMES && norm !== null && recent !== null && norm > 0) {
    if (recent >= norm * (1 + COACH_UP) - 1e-9) word = 1
    else if (recent <= norm * (1 - COACH_DOWN) + 1e-9) word = -1
  }
  return {
    word,
    goalie,
    games: games.length,
    recentGames: recentList.length,
    recentPoints: recentList.reduce((n, g) => n + g.goals + g.assists, 0),
    norm,
    recent,
  }
}

/** Bunk's word alone (design 5.4): see `coachFormOf`. */
export function coachWordOf(games: readonly CountedGame[]): -1 | 0 | 1 {
  return coachFormOf(games).word
}

/** The coach's word for a player: his counted games of the active title through `coachWordOf`. */
export async function getCoachWord(playerId: number, d: FoDb = foDb()): Promise<-1 | 0 | 1> {
  return coachWordOf(await listCountedGames(playerId, '1970-01-01T00:00:00Z', d))
}

// ── Deadline candidates (design 7.4) ─────────────────────────────────────────

/**
 * Human, current members with an approved deal and no flag "do not sign" for the season and no
 * executed negotiation this season (either origin). Whether the deal is expiring is decided
 * after, with the calendar, in `listDeadlineCandidates`.
 */
export function candidatesSql(clubSeasonId: number): SQL {
  return sql`select c.id, c.player_id, c.ai_name, c.is_ai, c.contract_type, c.cap_hit, c.length_years,
      c.signed_season_id, p.gamertag, ${FO_DISPLAY_NAME_SQL} as name, ${DISCORD_ID_SQL} as discord_user_id,
      coalesce(pp.press_level, 'full') as press_level
    from player_contracts c
    join players p on p.id = c.player_id
    left join player_profiles pp on pp.player_id = p.id
    where c.status = 'approved' and not c.is_ai and ${HUMAN_CURRENT_SQL}
      and not exists (
        select 1 from front_office_no_sign ns
        where ns.player_id = p.id and ns.club_season_id = ${clubSeasonId})
      and not exists (
        select 1 from front_office_negotiations n
        where n.player_id = p.id and n.club_season_id = ${clubSeasonId} and n.state = 'executed')
    order by p.id`
}

export function candidateTalksSql(clubSeasonId: number, playerIds: readonly number[]): SQL {
  return sql`select ${NEG_COLUMNS} from front_office_negotiations n
    where n.club_season_id = ${clubSeasonId}
      and n.player_id in (${sql.join(
        playerIds.map((id) => sql`${id}`),
        sql`, `,
      )})
    order by n.id desc`
}

/** The newest turn with an offer, per talk. */
export function lastOffersSql(talkIds: readonly number[]): SQL {
  return sql`select distinct on (t.negotiation_id) t.negotiation_id, t.decision -> 'offer' as offer
    from front_office_turns t
    where t.negotiation_id in (${sql.join(
      talkIds.map((id) => sql`${id}`),
      sql`, `,
    )})
      and jsonb_typeof(t.decision -> 'offer') = 'object'
    order by t.negotiation_id, t.id desc`
}

/** Pure: an offer read from jsonb; null for anything that is not a complete set of terms. */
export function dealTermsOf(v: unknown): DealTerms | null {
  const o = typeof v === 'string' ? (JSON.parse(v) as unknown) : v
  if (typeof o !== 'object' || o === null) return null
  const r = o as Record<string, unknown>
  const type = r.contractType
  if (!(FO_CONTRACT_TYPES as readonly unknown[]).includes(type)) return null
  if (typeof r.capHit !== 'number' || !Number.isFinite(r.capHit)) return null
  if (typeof r.seasons !== 'number' || !Number.isInteger(r.seasons) || r.seasons < 1) return null
  return { contractType: type as FoContractType, capHit: r.capHit, seasons: r.seasons }
}

const NOT_A_TALK: readonly NegotiationState[] = ['cancelled', 'overridden', 'reversed']

/**
 * The expiring human members the deadline default may sign (design 7.4): an approved deal with
 * exactly one season left now (the contract-year rule), no executed negotiation this season, no
 * "do not sign" flag. The rest of the policy is the service's: `states` and `signedThisSeason` let
 * it skip a player whose talk was reversed or overridden, or whose deal is a GM deal of this
 * season. Returns [] before the first club season. Rows with a deal the calendar cannot place are
 * left out (the cap check would refuse them anyway).
 */
export async function listDeadlineCandidates(
  now: Date,
  d: FoDb = foDb(),
): Promise<DeadlineCandidate[]> {
  const cal = await loadCalendar(d)
  const place = currentPlace(cal, now)
  const season = place === null ? undefined : cal[place]
  if (place === null || season === undefined) return []

  const rows = await d.execute<
    Parameters<typeof contractFromDealRow>[0] & {
      gamertag: string
      name: string | null
      discord_user_id: string | null
      press_level: string | null
    }
  >(candidatesSql(season.id))
  const expiring = rows.flatMap((r) => {
    try {
      const contract = contractFromDealRow(r, cal)
      if (seasonsLeftOf(contract.lengthYears, contract.signedIndex, place) !== 1) return []
      return [{ r, contract }]
    } catch {
      return []
    }
  })
  if (expiring.length === 0) return []

  const playerIds = expiring.map((e) => e.contract.playerId)
  const talkRows = (await d.execute<NegRaw>(candidateTalksSql(season.id, playerIds))).map(
    negotiationFromRow,
  )
  const talkOf = new Map<number, NegotiationRow>()
  for (const t of talkRows) {
    if (t.origin === 'talks' && !NOT_A_TALK.includes(t.state) && !talkOf.has(t.playerId))
      talkOf.set(t.playerId, t) // newest first, so the first one wins
  }
  const offers = new Map<number, DealTerms>()
  const talkIds = [...talkOf.values()].map((t) => t.id)
  if (talkIds.length > 0) {
    const offerRows = await d.execute<{ negotiation_id: number | string; offer: unknown }>(
      lastOffersSql(talkIds),
    )
    for (const o of offerRows) {
      const terms = dealTermsOf(o.offer)
      if (terms !== null) offers.set(num(o.negotiation_id), terms)
    }
  }

  return expiring.map(({ r, contract }) => {
    const talk = talkOf.get(contract.playerId) ?? null
    return {
      player: playerFromRow({
        id: contract.playerId,
        gamertag: r.gamertag,
        name: foNameOf(r),
        discord_user_id: r.discord_user_id,
        press_level: r.press_level,
        is_member: true,
      }),
      contract,
      talk,
      lastOffer: talk === null ? null : (offers.get(talk.id) ?? talk.sheet?.terms ?? null),
      states: talkRows.filter((t) => t.playerId === contract.playerId).map((t) => t.state),
      signedThisSeason: r.signed_season_id !== null && num(r.signed_season_id) === season.id,
    }
  })
}
