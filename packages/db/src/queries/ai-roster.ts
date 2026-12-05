import { sql } from 'drizzle-orm'
import { db } from '../client.js'
import type { ContractAiSide } from '../schema/index.js'
import { publicContractFromRow, type PublicContractRow } from './contracts.js'

/**
 * The club's AI fill-ins (task ai-roster, page `/roster/ai`). Read only.
 *
 * Who is on the list:
 *  - the AI goalies (`players.ai_goalie_side`), with or without a deal;
 *  - every other AI player with an APPROVED deal marked `player_contracts.is_ai`: the AI skaters
 *    with no `players` row (`ai_name`), and Jimmy Cap, who has a row.
 *
 * Games are the precomputed club total of the asked title (`player_game_title_stats`, the
 * all-modes row). Nothing is counted on read. An AI skater with no `players` row has no game
 * lines, so the count is null: the site does not track his games.
 *
 * Only public deal columns are read (no `gm_note`, no `why`, no `explanation`, no `replaced_at`).
 */

export interface AiRosterRow {
  /** `players.id`; null for an AI skater with no row. */
  playerId: number | null
  /** The gamertag of the `players` row, or the AI skater's name on the deal. */
  name: string
  jerseyNumber: number | null
  /** 'home' or 'away' for an AI goalie; null for an AI skater. */
  goalieSide: ContractAiSide | null
  /** Club games of the asked title; null when the site has no total for this player. */
  gamesPlayed: number | null
  /** The approved pretend deal; null when there is none. */
  deal: PublicContractRow | null
}

/**
 * The SQL behind `listAiRoster`, split out so a test can read it without a database. Goalies
 * first, then A-Z by name.
 */
export function aiRosterQuery(gameTitleId: number) {
  return sql`select src.player_id as roster_player_id,
      coalesce(p.gamertag, c.ai_name) as gamertag,
      coalesce(pp.jersey_number, c.ai_jersey) as jersey_number,
      p.ai_goalie_side,
      s.games_played,
      c.id, c.player_id, c.is_ai, c.ai_side, c.ai_position, c.signed_season_id,
      c.contract_type, c.cap_hit, c.length_years,
      c.signed_title_id, gt.name as signed_title_name, gt.release_order as signed_title_order,
      c.proposed_by, c.approved_at
    from (
      select g.id as player_id, gc.id as contract_id
      from players g
      left join player_contracts gc on gc.player_id = g.id and gc.status = 'approved'
      where g.ai_goalie_side is not null
      union all
      select sc.player_id, sc.id as contract_id
      from player_contracts sc
      left join players sp on sp.id = sc.player_id
      where sc.status = 'approved' and sc.is_ai and sp.ai_goalie_side is null
    ) src
    left join players p on p.id = src.player_id
    left join player_contracts c on c.id = src.contract_id
    left join game_titles gt on gt.id = c.signed_title_id
    left join player_profiles pp on pp.player_id = p.id
    left join player_game_title_stats s
      on s.player_id = p.id and s.game_title_id = ${gameTitleId} and s.game_mode is null
    order by (p.ai_goalie_side is null), lower(coalesce(p.gamertag, c.ai_name))`
}

// A type alias, not an interface: `db.execute<T>` needs T to fit `Record<string, unknown>`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawAiRoster = {
  roster_player_id: number | string | null
  gamertag: string | null
  jersey_number: number | string | null
  ai_goalie_side: ContractAiSide | null
  games_played: number | string | null
  /** The deal's id; null when the player has no approved deal. */
  id: number | string | null
  player_id: number | string | null
  is_ai: boolean | null
  ai_side: ContractAiSide | null
  ai_position: string | null
  signed_season_id: number | string | null
  contract_type: PublicContractRow['contractType'] | null
  cap_hit: number | string | null
  length_years: number | string | null
  signed_title_id: number | string | null
  signed_title_name: string | null
  signed_title_order: number | string | null
  proposed_by: PublicContractRow['proposedBy'] | null
  approved_at: Date | string | null
}

const numOrNull = (v: number | string | null): number | null => (v === null ? null : Number(v))

/** The deal of a row, or null when the join found none (every deal column is then null). */
function dealOf(r: RawAiRoster): PublicContractRow | null {
  if (
    r.id === null ||
    r.signed_season_id === null ||
    r.contract_type === null ||
    r.cap_hit === null ||
    r.length_years === null ||
    r.signed_title_id === null ||
    r.signed_title_name === null ||
    r.proposed_by === null
  ) {
    return null
  }
  return publicContractFromRow({
    id: r.id,
    player_id: r.player_id,
    is_ai: r.is_ai ?? false,
    ai_side: r.ai_side,
    ai_position: r.ai_position,
    signed_season_id: r.signed_season_id,
    ai_goalie_side: r.ai_goalie_side,
    contract_type: r.contract_type,
    cap_hit: r.cap_hit,
    length_years: r.length_years,
    signed_title_id: r.signed_title_id,
    signed_title_name: r.signed_title_name,
    signed_title_order: r.signed_title_order,
    proposed_by: r.proposed_by,
    approved_at: r.approved_at,
    gamertag: r.gamertag ?? '',
    jersey_number: r.jersey_number,
  })
}

export function aiRosterFromRow(r: RawAiRoster): AiRosterRow {
  return {
    playerId: numOrNull(r.roster_player_id),
    name: r.gamertag ?? '',
    jerseyNumber: numOrNull(r.jersey_number),
    goalieSide: r.ai_goalie_side,
    gamesPlayed: numOrNull(r.games_played),
    deal: dealOf(r),
  }
}

/** Every AI fill-in the site knows, with the club games of `gameTitleId`. */
export async function listAiRoster(gameTitleId: number): Promise<AiRosterRow[]> {
  const rows = await db.execute<RawAiRoster>(aiRosterQuery(gameTitleId))
  return rows.map(aiRosterFromRow)
}
