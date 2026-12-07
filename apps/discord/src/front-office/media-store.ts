import type { FoPressLevel } from '@eanhl/db/front-office'
import type { MediaDeal, MediaNightFacts, MediaPlayerFacts } from './media-scene.ts'
import type { SqlRunner } from './store.ts'

/**
 * The database side of media scenes (task press-fo-media). READ ONLY, with one exception: the scene
 * marker, an audit row (`news_press_box_audit`, kind `fo_media_scene`) written BEFORE a scene is
 * posted, so the automatic rule never posts the same night or contract event twice, even after a
 * restart. No new table, no migration. Nothing here writes a memory event: a scene (and a rumour in
 * it) is never stored as a fact.
 *
 * What it reads, and only that: a player's name, press level, games by title, last game, his own
 * availability claims (no digits), his approved deal (type, cap hit, length: public on /contracts);
 * the last night's results; a Club Finals moment of that night; the members away; and the contract
 * events of the front office (a talk's state, origin, player and time: never a snapshot, an offer,
 * a reason or a note).
 */

export const MEDIA_MARKER_KIND = 'fo_media_scene'
const EDMONTON = 'America/Edmonton'
// A game counts when its result is WIN, LOSS or OTL (a DNF is not a game).

export interface MediaPlayerRow {
  id: number
  name: string
  pressLevel: FoPressLevel
}

export interface MediaNight extends MediaNightFacts {
  /** The Edmonton date, `YYYY-MM-DD` (a marker key; never in a prompt). */
  night: string
  /** When the night's last game ended. */
  lastAt: Date
}

export interface MediaContractEvent {
  playerId: number
  kind: 'signed' | 'deadline' | 'talks_ended'
  at: Date
}

export interface MediaStore {
  /** A human player by gamertag or display name (case ignored); null when none or not one. */
  findPlayer(query: string): Promise<MediaPlayerRow | null>
  playerRow(playerId: number): Promise<MediaPlayerRow | null>
  playerFacts(playerId: number, now: Date): Promise<MediaPlayerFacts | null>
  lastNight(): Promise<MediaNight | null>
  /** The human players of a night (ids), most games first. */
  nightPlayers(night: string): Promise<number[]>
  /** A Club Finals moment of the night, as a short label; null for none. */
  bigMoment(night: string): Promise<string | null>
  /** Members away: an `absence_started` fact in the last 45 days and no game since. */
  awayPlayers(now: Date): Promise<number[]>
  contractEvents(since: Date): Promise<MediaContractEvent[]>
  hasMarker(target: string): Promise<boolean>
  /** The summaries of the latest markers, newest first. */
  recentMarkers(limit: number): Promise<string[]>
  addMarker(target: string, summary: string): Promise<void>
  /** Every human player's gamertag and display name (the name check of a line). */
  rosterNames(): Promise<string[]>
}

const num = (v: unknown): number => (typeof v === 'number' ? v : Number(v))
const str = (v: unknown): string => (typeof v === 'string' ? v : String(v ?? ''))
const pressOf = (v: unknown): FoPressLevel =>
  v === 'full' || v === 'easy' || v === 'out' ? v : 'out'
const dateOf = (v: unknown): Date | null => {
  if (v === null || v === undefined) return null
  const d = v instanceof Date ? v : new Date(str(v))
  return Number.isNaN(d.getTime()) ? null : d
}

// The words of the site (`apps/web/src/lib/contracts/format.ts`), as in announce-barlow.ts.
const typeText = (t: string): string =>
  t === 'entry-level' ? 'Entry-level (2-way)' : t === 'two-way' ? '2-way deal' : 'One-way'
const capText = (dollars: number): string => {
  if (dollars < 1_000_000) return `$${String(Math.round(dollars / 1000))}K`
  const trimmed = (dollars / 1_000_000).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')
  return `$${trimmed}M`
}
const termText = (n: number): string => `${String(n)} ${n === 1 ? 'season' : 'seasons'}`

export function dealOf(r: Record<string, unknown>): MediaDeal {
  const seasons = num(r['length_years'])
  return {
    typeText: typeText(str(r['contract_type'])),
    capText: capText(num(r['cap_hit'])),
    termText: termText(seasons),
    seasons,
  }
}

const DAY_MS = 86_400_000

export function createMediaStore(deps: {
  sql: SqlRunner
  audit: (entry: { kind: string; target: string; summary: string }) => Promise<void>
}): MediaStore {
  const { sql } = deps
  const rowOf = (r: Record<string, unknown>): MediaPlayerRow => ({
    id: num(r['id']),
    name: str(r['name']),
    pressLevel: pressOf(r['press_level']),
  })
  async function playerRow(playerId: number): Promise<MediaPlayerRow | null> {
    const rows = await sql`
      select p.id, coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name,
        coalesce(pp.press_level, 'full') as press_level
      from players p
      left join player_profiles pp on pp.player_id = p.id
      where p.ai_goalie_side is null and p.id = ${playerId}`
    return rows[0] === undefined ? null : rowOf(rows[0])
  }
  return {
    async findPlayer(query) {
      const q = query.trim()
      if (q === '') return null
      const rows = await sql`
        select p.id, coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name,
          coalesce(pp.press_level, 'full') as press_level
        from players p
        left join player_profiles pp on pp.player_id = p.id
        where p.ai_goalie_side is null
          and (lower(p.gamertag) = lower(${q}) or lower(btrim(pp.player_name)) = lower(${q}))
        order by p.id
        limit 2`
      return rows.length === 1 && rows[0] !== undefined ? rowOf(rows[0]) : null
    },

    playerRow,

    async playerFacts(playerId, now) {
      const head = await playerRow(playerId)
      if (head === null) return null
      const titles = await sql`
        select gt.name as title, s.games_played,
          (select count(*) from matches m
            where m.game_title_id = gt.id and m.result in ('WIN', 'LOSS', 'OTL')) as club_games
        from player_game_title_stats s
        join game_titles gt on gt.id = s.game_title_id
        where s.player_id = ${playerId} and s.game_mode is null and s.games_played > 0
        order by gt.release_order desc nulls last
        limit 2`
      const last = await sql`
        with last as (
          select max(m.played_at) as at
          from player_match_stats pms
          join matches m on m.id = pms.match_id
          where pms.player_id = ${playerId}
        )
        select (select at from last) as last_at,
          (select count(*) from matches m
            join game_titles gt on gt.id = m.game_title_id
            where gt.is_active and m.result in ('WIN', 'LOSS', 'OTL')
              and m.played_at > (select at from last)) as since`
      const says = await sql`
        select e.data->>'statement' as statement
        from news_memory_events e
        where e.kind = 'claim' and ${playerId} = any(e.subject_player_ids)
          and e.trust not in ('rejected', 'contradicted')
          and e.data->'check'->>'kind' = 'availability'
          and e.occurred_at > ${new Date(now.getTime() - 90 * DAY_MS).toISOString()}::timestamptz
        order by e.occurred_at desc
        limit 2`
      const deal = await sql`
        select c.contract_type, c.cap_hit, c.length_years
        from player_contracts c
        where c.player_id = ${playerId} and c.status = 'approved'
        limit 1`
      const lastAt = dateOf(last[0]?.['last_at'])
      return {
        name: head.name,
        pressLevel: head.pressLevel,
        titles: titles.map((r) => ({
          title: str(r['title']),
          gamesPlayed: num(r['games_played']),
          clubGames: num(r['club_games']),
        })),
        daysSinceLastGame:
          lastAt === null ? null : Math.floor((now.getTime() - lastAt.getTime()) / DAY_MS),
        clubGamesSinceLastGame: lastAt === null ? null : num(last[0]?.['since']),
        // His own words, labelled as his in the prompt; a claim with a digit is left out (its
        // number would not be data).
        says: says.map((r) => str(r['statement'])).filter((s) => s !== '' && !/\d/.test(s)),
        deal: deal[0] === undefined ? null : dealOf(deal[0]),
      }
    },

    async lastNight() {
      const rows = await sql`
        select to_char((m.played_at at time zone ${EDMONTON})::date, 'YYYY-MM-DD') as night,
          count(*) as games,
          count(*) filter (where m.result = 'WIN') as wins,
          count(*) filter (where m.result = 'LOSS') as losses,
          count(*) filter (where m.result = 'OTL') as otl,
          coalesce(sum(m.score_for), 0) as goals_for,
          coalesce(sum(m.score_against), 0) as goals_against,
          max(m.played_at) as last_at
        from matches m
        join game_titles gt on gt.id = m.game_title_id
        where gt.is_active and m.result in ('WIN', 'LOSS', 'OTL')
        group by 1
        order by 1 desc
        limit 1`
      const r = rows[0]
      const lastAt = dateOf(r?.['last_at'])
      if (r === undefined || lastAt === null) return null
      return {
        night: str(r['night']),
        lastAt,
        games: num(r['games']),
        wins: num(r['wins']),
        losses: num(r['losses']),
        otl: num(r['otl']),
        goalsFor: num(r['goals_for']),
        goalsAgainst: num(r['goals_against']),
      }
    },

    async nightPlayers(night) {
      const rows = await sql`
        select pms.player_id as id, count(*) as games
        from player_match_stats pms
        join matches m on m.id = pms.match_id
        join players p on p.id = pms.player_id
        join game_titles gt on gt.id = m.game_title_id
        where gt.is_active and p.ai_goalie_side is null and m.result in ('WIN', 'LOSS', 'OTL')
          and to_char((m.played_at at time zone ${EDMONTON})::date, 'YYYY-MM-DD') = ${night}
        group by 1
        order by 2 desc, 1`
      return rows.map((r) => num(r['id']))
    },

    async bigMoment(night) {
      const rows = await sql`
        select e.kind from news_memory_events e
        where e.kind in ('club_finals_won', 'club_finals_round_won')
          and to_char(e.night, 'YYYY-MM-DD') = ${night}
        order by (e.kind = 'club_finals_won') desc
        limit 1`
      const k = rows[0]?.['kind']
      return k === 'club_finals_won'
        ? 'won the Club Finals'
        : k === 'club_finals_round_won'
          ? 'won a Club Finals round'
          : null
    },

    async awayPlayers(now) {
      const rows = await sql`
        select distinct e.subject_player_ids[1] as id
        from news_memory_events e
        where e.kind = 'absence_started' and e.trust = 'fact'
          and e.occurred_at > ${new Date(now.getTime() - 45 * DAY_MS).toISOString()}::timestamptz
          and not exists (
            select 1 from player_match_stats pms join matches m on m.id = pms.match_id
            where pms.player_id = e.subject_player_ids[1] and m.played_at > e.occurred_at)
        order by 1`
      return rows.map((r) => num(r['id']))
    },

    async contractEvents(since) {
      // State, origin, player and time only: no snapshot, offer, reason or note is selected.
      const rows = await sql`
        select n.player_id, n.origin, n.state,
          coalesce(n.executed_at, n.updated_at) as at
        from front_office_negotiations n
        where (n.state = 'executed' and n.executed_at > ${since.toISOString()}::timestamptz)
           or (n.state = 'ended' and n.origin = 'talks'
               and n.updated_at > ${since.toISOString()}::timestamptz)
        order by 4 desc`
      return rows.flatMap((r): MediaContractEvent[] => {
        const at = dateOf(r['at'])
        if (at === null) return []
        const kind =
          r['state'] === 'ended' ? 'talks_ended' : r['origin'] === 'default' ? 'deadline' : 'signed'
        return [{ playerId: num(r['player_id']), kind, at }]
      })
    },

    async hasMarker(target) {
      const rows = await sql`
        select 1 as hit from news_press_box_audit a
        where a.kind = ${MEDIA_MARKER_KIND} and a.target = ${target}
        limit 1`
      return rows.length > 0
    },

    async recentMarkers(limit) {
      const rows = await sql`
        select a.summary from news_press_box_audit a
        where a.kind = ${MEDIA_MARKER_KIND}
        order by a.at desc
        limit ${limit}`
      return rows.map((r) => str(r['summary']))
    },

    addMarker: (target, summary) => deps.audit({ kind: MEDIA_MARKER_KIND, target, summary }),

    async rosterNames() {
      const rows = await sql`
        select p.gamertag, nullif(btrim(pp.player_name), '') as name
        from players p
        left join player_profiles pp on pp.player_id = p.id
        where p.ai_goalie_side is null`
      const out = new Set<string>()
      for (const r of rows) {
        out.add(str(r['gamertag']))
        if (typeof r['name'] === 'string') out.add(r['name'])
      }
      return [...out].filter((n) => n.trim() !== '')
    },
  }
}

/**
 * The real store. The import of `@eanhl/db` opens the pool, so the entry point calls this only
 * after the config check (like the announcement store).
 */
export async function loadMediaStore(): Promise<MediaStore> {
  const { sql } = await import('@eanhl/db')
  const queries = await import('@eanhl/db/queries')
  return createMediaStore({
    sql: sql as unknown as SqlRunner,
    audit: (entry) => queries.auditFo(entry),
  })
}

/**
 * One query of the store as plain SQL with its values written in (the dry run sends it through
 * `psql` with a read-only transaction). Numbers stay numbers; text and dates are quoted.
 */
export function renderSql(strings: TemplateStringsArray, values: readonly unknown[]): string {
  const lit = (v: unknown): string => {
    if (v === null || v === undefined) return 'null'
    if (typeof v === 'number') {
      if (!Number.isFinite(v)) throw new Error('renderSql: a number is not finite')
      return String(v)
    }
    const s = v instanceof Date ? v.toISOString() : String(v)
    return `'${s.replace(/'/g, "''")}'`
  }
  return strings.reduce(
    (acc, part, i) => acc + part + (i < values.length ? lit(values[i]) : ''),
    '',
  )
}
