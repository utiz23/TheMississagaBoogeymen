import { sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import type {
  AbsenceInput,
  CardInputs,
  CardPlayerInput,
  ClubCardInputs,
  ContractYearInput,
  CountedGame,
  DeriveContext,
  FeudInput,
  FinalsAttemptInput,
  FinalsGameInput,
  GmNoteInput,
  MemberGames,
  MemoryEvent,
  OpenFeud,
} from '../news/memory/index.js'
import type { ReporterId } from '../news/reporters.js'
import { PRESS_LEVELS, type PressLevel } from '../schema/press-levels.js'
import { listApprovedContracts } from './contracts.js'
import { listClubSeasons, type ClubSeasonRow } from './contract-history.js'
import { MEMBER_CONDITION } from './club-members.js'
import { listRelationships } from './news-relationships.js'
import { listMemoryEvents, listMemoryStorylines, type ListMemoryEventsArgs } from './news-memory.js'

// Bot memory, rollout step 1: the inputs the pure detectors and the card builders need, read from
// the existing tables. Every function here is READ-ONLY. A counted game is `result <> 'DNF'`, the
// same rule as `listNewsNightMatchesSql`. Nothing here writes; the runner (Task 9) calls the
// detectors and then `insertMemoryEvents`.

const DAY_MS = 24 * 60 * 60 * 1000
const num = (v: string | number): number => Number(v)
const iso = (d: Date): string => d.toISOString()
const DISPLAY_NAME = sql.raw(`coalesce(nullif(btrim(pp.player_name), ''), p.gamertag)`)

/** `$1, $2, ...` list of ids for an IN clause. Callers never pass an empty list. */
const idList = (ids: readonly number[]): SQL =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  )

// ── Calendar helpers (the same line the web contract pages use) ─────────────

/** Place of the running season in the sorted calendar (the latest that has started), or null. */
export function currentSeasonPlace(seasons: readonly ClubSeasonRow[], now: Date): number | null {
  let current: number | null = null
  seasons.forEach((s, i) => {
    if (s.startsAt.getTime() <= now.getTime()) current = i
  })
  return current
}

/**
 * Start of the absence window (D10): the previous club season of the title, or the running
 * season's own start when it is season 1. With no season row for the title: 70 days back.
 */
export function absenceWindowStart(
  seasons: readonly ClubSeasonRow[],
  titleId: number,
  now: Date,
): Date {
  const own = seasons.filter((s) => s.gameTitleId === titleId && s.startsAt <= now)
  const current = own.at(-1)
  if (current === undefined) return new Date(now.getTime() - 70 * DAY_MS)
  const previous = own.at(-2)
  return (previous ?? current).startsAt
}

// ── Absence and return (D10) ─────────────────────────────────────────────────

/** The active title: the newest title flagged `is_active`. */
export function activeTitleSql(): SQL {
  return sql`select g.id from game_titles g where g.is_active order by g.release_order desc nulls last, g.id desc limit 1`
}

/** Counted club games of one title since `from`, oldest first. */
export function clubGamesSql(titleId: number, from: Date | null, now: Date): SQL {
  return sql`
    select m.id, m.played_at
    from matches m
    where m.game_title_id = ${titleId} and m.result <> 'DNF'
      ${from === null ? sql`` : sql`and m.played_at >= ${iso(from)}::timestamptz`}
      and m.played_at <= ${iso(now)}::timestamptz
    order by m.played_at, m.id`
}

/**
 * Counted games of active members in the window, one row per (member, game). Members: the
 * member rule, no AI goalie, not pinned to the roster, no AI deal; a member with no game in the
 * window has no row, so a player who never played in the title is never "active".
 */
export function memberGamesSql(titleId: number, from: Date, now: Date): SQL {
  return sql`
    select p.id as player_id, ${DISPLAY_NAME} as name, m.id as match_id, m.played_at
    from players p
    left join player_profiles pp on pp.player_id = p.id
    join player_match_stats s on s.player_id = p.id
    join matches m on m.id = s.match_id
    where ${MEMBER_CONDITION}
      and p.ai_goalie_side is null
      and not p.pinned_to_roster
      and not exists (
        select 1 from player_contracts c
        where c.player_id = p.id and c.is_ai and c.status = 'approved'
      )
      and m.game_title_id = ${titleId} and m.result <> 'DNF'
      and m.played_at >= ${iso(from)}::timestamptz
      and m.played_at <= ${iso(now)}::timestamptz
    order by p.id, m.played_at, m.id`
}

/**
 * The detectors' input. Null when there is no active title or the club has no counted game in
 * the window (a title that has just launched opens no arc).
 */
export async function loadAbsenceInput(now: Date): Promise<AbsenceInput | null> {
  const titles = await db.execute<{ id: number | string }>(activeTitleSql())
  const titleRow = titles[0]
  if (titleRow === undefined) return null
  const gameTitleId = num(titleRow.id)
  const from = absenceWindowStart(await listClubSeasons(), gameTitleId, now)

  const clubRows = await db.execute<{ id: number | string; played_at: Date | string }>(
    clubGamesSql(gameTitleId, from, now),
  )
  if (clubRows.length === 0) return null
  const clubGames: CountedGame[] = clubRows.map((r) => ({
    matchId: num(r.id),
    playedAt: new Date(r.played_at),
  }))

  const rows = await db.execute<{
    player_id: number | string
    name: string
    match_id: number | string
    played_at: Date | string
  }>(memberGamesSql(gameTitleId, from, now))
  const byPlayer = new Map<number, MemberGames>()
  for (const r of rows) {
    const id = num(r.player_id)
    const entry = byPlayer.get(id) ?? { playerId: id, name: r.name, games: [] }
    entry.games.push({ matchId: num(r.match_id), playedAt: new Date(r.played_at) })
    byPlayer.set(id, entry)
  }
  return { now, gameTitleId, clubGames, members: [...byPlayer.values()] }
}

// ── Club Finals ──────────────────────────────────────────────────────────────

export function clubFinalsAttemptsSql(since: Date): SQL {
  return sql`
    select a.game_title_id, a.attempt, a.started_at, a.ended_at, a.status, a.round_reached,
      a.rounds_won, a.wins, a.losses, a.last_match_id,
      (select s.ends_at from club_seasons s
        where s.game_title_id = a.game_title_id and s.starts_at <= a.ended_at
          and (s.ends_at is null or s.ends_at > a.ended_at)
        order by s.starts_at desc limit 1) as season_ends_at
    from club_finals_attempts a
    where a.ended_at >= ${iso(since)}::timestamptz
    order by a.game_title_id, a.attempt`
}

export function clubFinalsGamesSql(since: Date): SQL {
  return sql`
    select g.game_title_id, g.attempt, g.match_id, m.played_at, g.round, g.round_won,
      g.eliminated, g.final_won
    from club_finals_games g
    join matches m on m.id = g.match_id
    join club_finals_attempts a on a.game_title_id = g.game_title_id and a.attempt = g.attempt
    where a.ended_at >= ${iso(since)}::timestamptz
    order by g.game_title_id, g.attempt, m.played_at, g.match_id`
}

/** Attempts that ended since `sinceSeasonStart` (the running one included), with their games. */
export async function loadClubFinalsInputs(sinceSeasonStart: Date): Promise<FinalsAttemptInput[]> {
  const [attempts, games] = await Promise.all([
    db.execute<{
      game_title_id: number | string
      attempt: number | string
      started_at: Date | string
      ended_at: Date | string
      status: 'active' | 'eliminated' | 'final_won'
      round_reached: number | string
      rounds_won: number | string
      wins: number | string
      losses: number | string
      last_match_id: number | string
      season_ends_at: Date | string | null
    }>(clubFinalsAttemptsSql(sinceSeasonStart)),
    db.execute<{
      game_title_id: number | string
      attempt: number | string
      match_id: number | string
      played_at: Date | string
      round: number | string
      round_won: boolean
      eliminated: boolean
      final_won: boolean
    }>(clubFinalsGamesSql(sinceSeasonStart)),
  ])
  const gamesByAttempt = new Map<string, FinalsGameInput[]>()
  for (const g of games) {
    const key = `${String(num(g.game_title_id))}:${String(num(g.attempt))}`
    const list = gamesByAttempt.get(key) ?? []
    list.push({
      matchId: num(g.match_id),
      playedAt: new Date(g.played_at),
      round: num(g.round),
      roundWon: g.round_won,
      eliminated: g.eliminated,
      finalWon: g.final_won,
    })
    gamesByAttempt.set(key, list)
  }
  return attempts.map((a) => ({
    gameTitleId: num(a.game_title_id),
    attempt: num(a.attempt),
    startedAt: new Date(a.started_at),
    endedAt: new Date(a.ended_at),
    status: a.status,
    roundReached: num(a.round_reached),
    roundsWon: num(a.rounds_won),
    wins: num(a.wins),
    losses: num(a.losses),
    lastMatchId: num(a.last_match_id),
    seasonEndsAt: a.season_ends_at === null ? null : new Date(a.season_ends_at),
    games: gamesByAttempt.get(`${String(num(a.game_title_id))}:${String(num(a.attempt))}`) ?? [],
  }))
}

// ── Contract year ────────────────────────────────────────────────────────────

/** Display names (profile name, else gamertag) of players, by id. */
export async function loadDisplayNames(playerIds: readonly number[]): Promise<Map<number, string>> {
  if (playerIds.length === 0) return new Map()
  const rows = await db.execute<{ id: number | string; name: string }>(sql`
    select p.id, ${DISPLAY_NAME} as name
    from players p left join player_profiles pp on pp.player_id = p.id
    where p.id in (${idList(playerIds)})`)
  return new Map(rows.map((r) => [num(r.id), r.name]))
}

/**
 * Approved, non-AI deals of members with the running season. Season indexes follow the web's
 * ordering (title `release_order`, then number): the index of a season is its place in
 * `listClubSeasons()`. A deal whose signing season is not in the table is skipped.
 */
export async function loadContractYearInputs(now: Date): Promise<ContractYearInput[]> {
  const seasons = await listClubSeasons()
  const currentIndex = currentSeasonPlace(seasons, now)
  const current = currentIndex === null ? undefined : seasons[currentIndex]
  if (currentIndex === null || current === undefined) return []
  const deals = (await listApprovedContracts()).filter(
    (d): d is typeof d & { playerId: number } => d.playerId !== null && !d.isAi,
  )
  const names = await loadDisplayNames(deals.map((d) => d.playerId))
  const out: ContractYearInput[] = []
  for (const d of deals) {
    const signedIndex = seasons.findIndex((s) => s.id === d.signedSeasonId)
    if (signedIndex < 0) continue
    out.push({
      contractId: d.id,
      playerId: d.playerId,
      name: names.get(d.playerId) ?? d.gamertag,
      lengthYears: d.lengthYears,
      signedSeasonIndex: signedIndex,
      currentSeasonIndex: currentIndex,
      seasonStartsAt: current.startsAt,
      seasonEndsAt: current.endsAt,
      contractType: d.contractType,
      capHit: d.capHit,
    })
  }
  return out
}

// ── Feud ─────────────────────────────────────────────────────────────────────

/** The newest feud event of each (player, reporter) pair; a pair is open when it is a start. */
export function openFeudsSql(): SQL {
  return sql`
    select player_id, reporter, kind from (
      select distinct on (e.subject_player_ids[1], e.subject_reporter)
        e.subject_player_ids[1] as player_id, e.subject_reporter as reporter, e.kind
      from news_memory_events e
      where e.kind in ('feud_started', 'feud_healed')
        and e.subject_reporter is not null and cardinality(e.subject_player_ids) > 0
      order by e.subject_player_ids[1], e.subject_reporter, e.id desc
    ) latest
    where kind = 'feud_started'`
}

/** The relationship rows off neutral now, and the feuds the journal still holds open. */
export async function loadFeudInputs(
  now: Date,
): Promise<{ rows: FeudInput[]; openFeuds: OpenFeud[] }> {
  const [rels, open] = await Promise.all([
    listRelationships({ now }),
    db.execute<{ player_id: number | string; reporter: ReporterId }>(openFeudsSql()),
  ])
  return {
    rows: rels.map((r) => ({
      playerId: r.playerId,
      name: r.name,
      reporter: r.reporter,
      level: r.level,
      lastEventAt: r.lastEventAt,
    })),
    openFeuds: open.map((r) => ({ playerId: num(r.player_id), reporter: r.reporter })),
  }
}

// ── GM notes ─────────────────────────────────────────────────────────────────

export function gmNotesSql(since: Date): SQL {
  return sql`
    select g.id, g.player_id, g.match_id, g.night::text as night, g.note, g.critical, g.status,
      g.is_test, g.created_at
    from news_gm_notes g
    where g.created_at >= ${iso(since)}::timestamptz
    order by g.id`
}

/** GM notes made since `since` (the importer drops test, refused, crude and expired ones). */
export async function loadGmNoteInputs(since: Date): Promise<GmNoteInput[]> {
  const rows = await db.execute<{
    id: number | string
    player_id: number | string | null
    match_id: number | string | null
    night: string
    note: string
    critical: boolean
    status: GmNoteInput['status']
    is_test: boolean
    created_at: Date | string
  }>(gmNotesSql(since))
  return rows.map((r) => ({
    id: num(r.id),
    playerId: r.player_id === null ? null : num(r.player_id),
    matchId: r.match_id === null ? null : num(r.match_id),
    night: r.night,
    note: r.note,
    critical: r.critical,
    status: r.status,
    isTest: r.is_test,
    createdAt: new Date(r.created_at),
  }))
}

// ── Storyline derivation context ─────────────────────────────────────────────

export function pinnedStorylineWithTimeSql(): SQL {
  return sql`
    select id, title, angle, pinned_at from news_storylines
    where pinned and closed_at is null limit 1`
}

export function approvedContractIdsSql(): SQL {
  return sql`select c.id from player_contracts c where c.status = 'approved'`
}

/**
 * What `deriveStorylines` needs besides the events. A failed read throws: the runner then skips
 * the pass (a null pin from a read error would resolve the mirrored pin).
 */
export async function loadDeriveContext(now: Date): Promise<DeriveContext> {
  const seasons = await listClubSeasons()
  const place = currentSeasonPlace(seasons, now)
  const current = place === null ? undefined : seasons[place]
  const [titles, deals, pins] = await Promise.all([
    db.execute<{ id: number | string }>(activeTitleSql()),
    db.execute<{ id: number | string }>(approvedContractIdsSql()),
    db.execute<{
      id: number | string
      title: string
      angle: string
      pinned_at: Date | string | null
    }>(pinnedStorylineWithTimeSql()),
  ])
  const titleRow = titles[0]
  const clubGameTimes =
    titleRow === undefined
      ? []
      : (
          await db.execute<{ id: number | string; played_at: Date | string }>(
            clubGamesSql(num(titleRow.id), null, now),
          )
        ).map((r) => new Date(r.played_at))
  const pin = pins[0]
  return {
    now,
    currentSeasonIndex: place,
    currentSeasonEndsAt: current?.endsAt ?? null,
    approvedContractIds: new Set(deals.map((r) => num(r.id))),
    clubGameTimes,
    gmPin:
      pin === undefined
        ? null
        : {
            id: num(pin.id),
            title: pin.title,
            angle: pin.angle,
            pinnedAt: pin.pinned_at === null ? now : new Date(pin.pinned_at),
          },
  }
}

// ── Press levels ─────────────────────────────────────────────────────────────

const isPressLevel = (v: unknown): v is PressLevel =>
  typeof v === 'string' && (PRESS_LEVELS as readonly string[]).includes(v)

/**
 * `player_profiles.press_level` by player. For a list of ids every id has an entry (no profile
 * row = 'full'). For `null` (all players) only players with a profile row are in the map; a
 * missing player is 'full'.
 */
export async function loadPressLevels(
  playerIds: number[] | null,
): Promise<Map<number, PressLevel>> {
  if (playerIds !== null && playerIds.length === 0) return new Map()
  const rows = await db.execute<{ player_id: number | string; press_level: string }>(sql`
    select pp.player_id, pp.press_level from player_profiles pp
    ${playerIds === null ? sql`` : sql`where pp.player_id in (${idList(playerIds)})`}`)
  const map = new Map<number, PressLevel>()
  if (playerIds !== null) for (const id of playerIds) map.set(id, 'full')
  for (const r of rows)
    map.set(num(r.player_id), isPressLevel(r.press_level) ? r.press_level : 'full')
  return map
}

// ── Cards ────────────────────────────────────────────────────────────────────

const typeLabel = (t: string): string =>
  t === 'entry-level' ? 'Entry-level' : t === 'two-way' ? '2-way deal' : 'One-way'

/** Same wording as `formatCapHit` in the web contract helpers: $850K, $1.1M, $10M. */
function capText(dollars: number): string {
  if (!Number.isFinite(dollars) || dollars <= 0) return '-'
  if (dollars < 1_000_000) return `$${String(Math.round(dollars / 1000))}K`
  const trimmed = (dollars / 1_000_000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `$${trimmed}M`
}

/** Goalie, defence, forward (null when the profile has no position). */
export function positionGroup(preferred: string | null): 'F' | 'D' | 'G' | null {
  if (preferred === null || preferred.trim() === '') return null
  const p = preferred.toLowerCase()
  if (p === 'g' || p.startsWith('goal')) return 'G'
  if (p === 'd' || p === 'ld' || p === 'rd' || p.startsWith('def')) return 'D'
  return 'F'
}

export function cardIdentitySql(playerIds: readonly number[]): SQL {
  return sql`
    select p.id as player_id, ${DISPLAY_NAME} as name,
      coalesce(pp.press_level, 'full') as press_level,
      pp.preferred_position, nullif(btrim(pp.club_role_label), '') as role
    from players p left join player_profiles pp on pp.player_id = p.id
    where p.id in (${idList(playerIds)})`
}

/** The last counted game of each player in the active title. */
export function lastGamesSql(titleId: number, playerIds: readonly number[]): SQL {
  return sql`
    select distinct on (s.player_id) s.player_id, m.id as match_id, m.played_at
    from player_match_stats s
    join matches m on m.id = s.match_id
    where s.player_id in (${idList(playerIds)}) and m.game_title_id = ${titleId}
      and m.result <> 'DNF'
    order by s.player_id, m.played_at desc, m.id desc`
}

const EVENTS_PER_CARD = 12

/**
 * Card inputs for these players. A player with press level "out" gets his identity only: no
 * events, storylines or relationships are loaded for him (the card builder returns null anyway).
 */
export async function loadCardInputs(playerIds: number[], now: Date): Promise<CardInputs[]> {
  const ids = [...new Set(playerIds)]
  if (ids.length === 0) return []
  const seasons = await listClubSeasons()
  const place = currentSeasonPlace(seasons, now)
  const titles = await db.execute<{ id: number | string }>(activeTitleSql())
  const titleId = titles[0] === undefined ? null : num(titles[0].id)

  const [identity, deals, lastGames] = await Promise.all([
    db.execute<{
      player_id: number | string
      name: string
      press_level: string
      preferred_position: string | null
      role: string | null
    }>(cardIdentitySql(ids)),
    listApprovedContracts(),
    titleId === null
      ? Promise.resolve([])
      : db.execute<{
          player_id: number | string
          match_id: number | string
          played_at: Date | string
        }>(lastGamesSql(titleId, ids)),
  ])
  const dealOf = new Map(
    deals.flatMap((d) => (d.playerId !== null && !d.isAi ? [[d.playerId, d] as const] : [])),
  )
  const lastOf = new Map(lastGames.map((r) => [num(r.player_id), r]))

  const players = new Map<number, CardPlayerInput>()
  for (const r of identity) {
    const id = num(r.player_id)
    const deal = dealOf.get(id)
    const signedIndex =
      deal === undefined ? -1 : seasons.findIndex((s) => s.id === deal.signedSeasonId)
    const left =
      deal === undefined || signedIndex < 0 || place === null
        ? null
        : Math.max(0, deal.lengthYears - Math.max(0, place - signedIndex))
    const last = lastOf.get(id)
    players.set(id, {
      playerId: id,
      name: r.name,
      pressLevel: isPressLevel(r.press_level) ? r.press_level : 'full',
      position: positionGroup(r.preferred_position),
      role: r.role,
      deal:
        deal === undefined || left === null
          ? null
          : {
              typeText: typeLabel(deal.contractType),
              capText: capText(deal.capHit),
              seasonsLeft: left,
              state: left <= 0 ? 'free-agent' : left === 1 ? 'contract-year' : 'active',
            },
      lastGame:
        last === undefined
          ? null
          : { matchId: num(last.match_id), playedAt: new Date(last.played_at) },
    })
  }

  // "Leave me out": nothing else is read for him.
  const readable = ids.filter((id) => {
    const p = players.get(id)
    return p !== undefined && p.pressLevel !== 'out'
  })
  const [eventLists, storylines, relationships] =
    readable.length === 0
      ? [[], [], []]
      : await Promise.all([
          // One read per player, so a busy player cannot crowd out the others.
          Promise.all(
            readable.map((id) =>
              listMemoryEvents({ playerIds: [id], now, limit: EVENTS_PER_CARD }),
            ),
          ),
          listMemoryStorylines({ now, activeOnly: true, playerIds: readable }),
          listRelationships({ now, playerIds: readable }),
        ])
  const eventsOf = new Map(readable.map((id, i) => [id, eventLists[i] ?? []] as const))

  return ids.flatMap((id): CardInputs[] => {
    const player = players.get(id)
    if (player === undefined) return []
    if (player.pressLevel === 'out') {
      return [{ player, events: [], storylines: [], relationships: [] }]
    }
    return [
      {
        player,
        events: eventsOf.get(id) ?? [],
        storylines: storylines.filter((s) => s.subjectPlayerIds.includes(id)),
        relationships: relationships
          .filter((r) => r.playerId === id)
          .map((r) => ({ reporter: r.reporter, level: r.level })),
      },
    ]
  })
}

/** The read for the club's best Club Finals finish: every season of the title, no lower bound. */
export function clubFinishEventsArgs(titleId: number, now: Date): ListMemoryEventsArgs {
  return {
    subjectClub: true,
    kinds: ['club_finals_eliminated', 'club_finals_won'],
    trust: ['fact', 'confirmed'],
    gameTitleId: titleId,
    now,
    limit: 50,
  }
}

/** Two event lists as one, each event once (by id), newest first. */
export function mergeClubCardEvents(
  a: readonly MemoryEvent[],
  b: readonly MemoryEvent[],
): MemoryEvent[] {
  const byId = new Map<number, MemoryEvent>()
  for (const e of [...a, ...b]) byId.set(e.id, e)
  return [...byId.values()].sort(
    (x, y) => y.occurredAt.getTime() - x.occurredAt.getTime() || y.id - x.id,
  )
}

/**
 * The club card's inputs: the running season's label, the active club-wide storylines and the
 * club-wide events of the running season (or the last 60 days when no season has started), plus
 * the title's Club Finals finishes of ALL its seasons: the best finish is not bound to the season.
 */
export async function loadClubCardInputs(now: Date): Promise<ClubCardInputs> {
  const seasons = await listClubSeasons()
  const place = currentSeasonPlace(seasons, now)
  const current = place === null ? undefined : seasons[place]
  const since = current?.startsAt ?? new Date(now.getTime() - 60 * DAY_MS)
  const titles = await db.execute<{ id: number | string }>(activeTitleSql())
  const titleRow = titles[0]
  const [storylines, events, finishes] = await Promise.all([
    listMemoryStorylines({ now, activeOnly: true, subjectClub: true }),
    listMemoryEvents({ subjectClub: true, since, now, limit: 50 }),
    titleRow === undefined
      ? Promise.resolve([] as MemoryEvent[])
      : listMemoryEvents(clubFinishEventsArgs(num(titleRow.id), now)),
  ])
  return {
    seasonLabel:
      current === undefined ? null : `Season ${String(current.number)}, ${current.titleName}`,
    storylines,
    events: mergeClubCardEvents(events, finishes),
  }
}
