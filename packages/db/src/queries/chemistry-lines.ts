import { sql } from 'drizzle-orm'
import { db } from '../client.js'
import type { GameMode, MatchResult } from '../schema/index.js'

/**
 * Line chemistry (the "Lines" tab of the chemistry section on `/stats`): the club's forward
 * lines (LW, C, RW) and defence pairs of one title, with the record of each. Read only.
 * Spec: `docs/planning/2026-12-05-chemistry-brainstorm.md`, section 4.
 *
 * How a line is found:
 *  - EASHL has no line changes, so the skaters of a game are its lines for the full game.
 *  - The slot of a skater is `player_match_stats.position` of that game. EA tells the two wings
 *    apart. EA does NOT tell the two defence slots apart (`defenseMen` for both), so a defence
 *    pair has no left or right.
 *  - EA sends no row for an AI skater. A slot with no human skater is an AI slot.
 *  - A skater with fewer than `LINES_REGULAR_MIN_GAMES` skater games in the same title and mode
 *    is a guest. All guests are one group, so "X - Y - guest" is one line.
 *  - The AI goalies (`players.ai_goalie_side`) are goalie rows and never part of a line.
 *
 * Like the other chemistry queries, this one counts on read (one row per skater per game; a few
 * hundred games at most).
 */

/** Lines are a 6s lineup: 3 forward slots and 2 defence slots. */
export const LINES_GAME_MODE: GameMode = '6s'

/** Skater games (same title and mode) a player needs to have a name of his own in a line. */
export const LINES_REGULAR_MIN_GAMES = 5

/** One skater of one game, as `lineChemistryQuery` returns it. */
export interface LineSkaterRow {
  matchId: number
  result: MatchResult
  scoreFor: number
  scoreAgainst: number
  /** Null when the game has no human skater row (the game still counts for the team). */
  playerId: number | null
  /** `player_match_stats.position` of this game: leftWing, center, rightWing, defenseMen. */
  position: string | null
  toiSeconds: number | null
  gamertag: string | null
  /** `player_profiles.player_name`; the tab makes the short name from it. */
  playerName: string | null
}

/** Who was in one slot of a line. */
export type LineSlot =
  | {
      kind: 'player'
      playerId: number
      gamertag: string
      playerName: string | null
      /** Skater games of this player in the same title and mode (any slot). */
      skaterGames: number
    }
  /** A skater with fewer games than the minimum. All guests are one group. */
  | { kind: 'guest' }
  /** No human skater in the slot. */
  | { kind: 'ai' }

/**
 * A record. `games` = wins + losses + otl + dnf. The goals are the team's goals in the games
 * that were NOT a DNF, so they share the divisor of the win rate (wins + losses + otl).
 */
export interface LineRecord {
  games: number
  wins: number
  losses: number
  otl: number
  dnf: number
  goalsFor: number
  goalsAgainst: number
}

export interface ForwardLine extends LineRecord {
  /** Stable id of the line, for example `p12|p7|guest`. */
  key: string
  /** Left wing, centre, right wing. */
  slots: [LineSlot, LineSlot, LineSlot]
}

export interface DefencePair extends LineRecord {
  key: string
  /** No left or right. Players first (most games first), then guest, then AI. */
  slots: [LineSlot, LineSlot]
}

export interface LineChemistry {
  gameMode: GameMode
  /** The minimum the lines were built with (`LINES_REGULAR_MIN_GAMES`). */
  regularMinGames: number
  /** The team's record in the same games: the baseline for each line. */
  team: LineRecord
  /** Most games first. */
  forwardLines: ForwardLine[]
  /** Most games first. */
  defencePairs: DefencePair[]
  /**
   * Human skater rows that are in no line: a position that is not a 6s skater slot, or more
   * skaters than a position has slots. 0 in clean data. A row here can make a slot show "AI"
   * that a human played.
   */
  unplacedSkaters: number
}

const FORWARD_POSITIONS = ['leftWing', 'center', 'rightWing'] as const
const DEFENCE_POSITION = 'defenseMen'
const DEFENCE_SLOTS = 2

interface GameSkater {
  playerId: number
  position: string | null
  toiSeconds: number
  gamertag: string
  playerName: string | null
}

interface Game {
  result: MatchResult
  scoreFor: number
  scoreAgainst: number
  skaters: GameSkater[]
}

function emptyRecord(): LineRecord {
  return { games: 0, wins: 0, losses: 0, otl: 0, dnf: 0, goalsFor: 0, goalsAgainst: 0 }
}

/** Adds one game to a record. A DNF game counts as a game; its goals are left out. */
export function addGameToRecord(
  record: LineRecord,
  game: { result: MatchResult; scoreFor: number; scoreAgainst: number },
): void {
  record.games += 1
  if (game.result === 'DNF') {
    record.dnf += 1
    return
  }
  if (game.result === 'WIN') record.wins += 1
  else if (game.result === 'OTL') record.otl += 1
  else record.losses += 1
  record.goalsFor += game.scoreFor
  record.goalsAgainst += game.scoreAgainst
}

/** The key of one slot: `p<id>` for a player, else `guest` or `ai`. */
export function lineSlotKey(slot: LineSlot): string {
  return slot.kind === 'player' ? `p${String(slot.playerId)}` : slot.kind
}

/** The text of one slot: the gamertag, "guest" or "AI". */
export function lineSlotLabel(slot: LineSlot): string {
  if (slot.kind === 'player') return slot.gamertag
  return slot.kind === 'guest' ? 'guest' : 'AI'
}

/** The text of a full line, for example "Silky - Orlov - guest". */
export function lineLabel(slots: readonly LineSlot[]): string {
  return slots.map(lineSlotLabel).join(' - ')
}

/** Most ice time first, then the lower player id: the same pick each time. */
function byIceTime(a: GameSkater, b: GameSkater): number {
  return b.toiSeconds - a.toiSeconds || a.playerId - b.playerId
}

/** Players first (most games first, then the lower id), then guest, then AI. */
function defenceSlotOrder(a: LineSlot, b: LineSlot): number {
  const rank = (s: LineSlot) => (s.kind === 'player' ? 0 : s.kind === 'guest' ? 1 : 2)
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  if (a.kind === 'player' && b.kind === 'player') {
    return b.skaterGames - a.skaterGames || a.playerId - b.playerId
  }
  return 0
}

function byMostGames(a: LineRecord & { key: string }, b: LineRecord & { key: string }): number {
  return b.games - a.games || b.wins - a.wins || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)
}

/**
 * Builds the lines from the skater rows of one title and mode. No SQL here.
 *
 * Each game gives one forward line and one defence pair. A game with no skater row at all
 * gives "AI - AI - AI" and "AI - AI": the game is not hidden.
 */
export function buildLineChemistry(
  rows: readonly LineSkaterRow[],
  opts: { gameMode?: GameMode; regularMinGames?: number } = {},
): LineChemistry {
  const gameMode = opts.gameMode ?? LINES_GAME_MODE
  const regularMinGames = opts.regularMinGames ?? LINES_REGULAR_MIN_GAMES

  const games = new Map<number, Game>()
  const skaterGames = new Map<number, number>()
  for (const row of rows) {
    let game = games.get(row.matchId)
    if (game === undefined) {
      game = {
        result: row.result,
        scoreFor: row.scoreFor,
        scoreAgainst: row.scoreAgainst,
        skaters: [],
      }
      games.set(row.matchId, game)
    }
    if (row.playerId === null) continue
    // One row per player per game is the table's rule. A second row is not a second game.
    if (game.skaters.some((s) => s.playerId === row.playerId)) continue
    game.skaters.push({
      playerId: row.playerId,
      position: row.position,
      toiSeconds: row.toiSeconds ?? 0,
      gamertag: row.gamertag ?? `#${String(row.playerId)}`,
      playerName: row.playerName,
    })
    skaterGames.set(row.playerId, (skaterGames.get(row.playerId) ?? 0) + 1)
  }

  const slotOf = (skater: GameSkater | undefined): LineSlot => {
    if (skater === undefined) return { kind: 'ai' }
    const played = skaterGames.get(skater.playerId) ?? 0
    if (played < regularMinGames) return { kind: 'guest' }
    return {
      kind: 'player',
      playerId: skater.playerId,
      gamertag: skater.gamertag,
      playerName: skater.playerName,
      skaterGames: played,
    }
  }

  const team = emptyRecord()
  const forwardLines = new Map<string, ForwardLine>()
  const defencePairs = new Map<string, DefencePair>()
  let unplacedSkaters = 0

  for (const game of games.values()) {
    addGameToRecord(team, game)
    let placed = 0

    const forwardSlots = FORWARD_POSITIONS.map((position) => {
      const skater = game.skaters.filter((s) => s.position === position).sort(byIceTime)[0]
      if (skater !== undefined) placed += 1
      return slotOf(skater)
    }) as [LineSlot, LineSlot, LineSlot]
    const forwardKey = forwardSlots.map(lineSlotKey).join('|')
    let line = forwardLines.get(forwardKey)
    if (line === undefined) {
      line = { key: forwardKey, slots: forwardSlots, ...emptyRecord() }
      forwardLines.set(forwardKey, line)
    }
    addGameToRecord(line, game)

    const defenders = game.skaters
      .filter((s) => s.position === DEFENCE_POSITION)
      .sort(byIceTime)
      .slice(0, DEFENCE_SLOTS)
    placed += defenders.length
    const defenceSlots = Array.from({ length: DEFENCE_SLOTS }, (_, i) => slotOf(defenders[i])).sort(
      defenceSlotOrder,
    ) as [LineSlot, LineSlot]
    const defenceKey = defenceSlots.map(lineSlotKey).join('|')
    let pair = defencePairs.get(defenceKey)
    if (pair === undefined) {
      pair = { key: defenceKey, slots: defenceSlots, ...emptyRecord() }
      defencePairs.set(defenceKey, pair)
    }
    addGameToRecord(pair, game)

    unplacedSkaters += game.skaters.length - placed
  }

  return {
    gameMode,
    regularMinGames,
    team,
    forwardLines: [...forwardLines.values()].sort(byMostGames),
    defencePairs: [...defencePairs.values()].sort(byMostGames),
    unplacedSkaters,
  }
}

/**
 * The SQL behind `getLineChemistry`, split out so a test can read it without a database.
 *
 * One row per human skater per game, and one row with a null player for a game that has no
 * human skater row, so the team's record counts each game. Each column has its table alias:
 * no column is interpolated, so none can bind to the wrong table.
 */
export function lineChemistryQuery(gameTitleId: number, gameMode: GameMode) {
  return sql`select m.id as "matchId",
      m.result as "result",
      m.score_for as "scoreFor",
      m.score_against as "scoreAgainst",
      s.player_id as "playerId",
      s.position as "position",
      s.toi_seconds as "toiSeconds",
      p.gamertag as "gamertag",
      pp.player_name as "playerName"
    from matches m
    left join player_match_stats s
      on s.match_id = m.id
      and s.is_goalie = false
      and not exists (
        select 1 from players g where g.id = s.player_id and g.ai_goalie_side is not null
      )
    left join players p on p.id = s.player_id
    left join player_profiles pp on pp.player_id = p.id
    where m.game_title_id = ${gameTitleId} and m.game_mode = ${gameMode}
    order by m.id, s.player_id`
}

// A type alias, not an interface: `db.execute<T>` needs T to fit `Record<string, unknown>`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawLineSkater = {
  matchId: number | string
  result: MatchResult
  scoreFor: number | string
  scoreAgainst: number | string
  playerId: number | string | null
  position: string | null
  toiSeconds: number | string | null
  gamertag: string | null
  playerName: string | null
}

const numOrNull = (v: number | string | null): number | null => (v === null ? null : Number(v))

export function lineSkaterFromRow(r: RawLineSkater): LineSkaterRow {
  return {
    matchId: Number(r.matchId),
    result: r.result,
    scoreFor: Number(r.scoreFor),
    scoreAgainst: Number(r.scoreAgainst),
    playerId: numOrNull(r.playerId),
    position: r.position,
    toiSeconds: numOrNull(r.toiSeconds),
    gamertag: r.gamertag,
    playerName: r.playerName,
  }
}

/**
 * Forward lines, defence pairs and the team's baseline record for one title.
 *
 * Lines are a 6s lineup, and 3s games are never mixed with 6s games:
 *  - `gameMode` null ("all modes" on the page) or '6s' reads the 6s games;
 *  - `gameMode` '3s' returns null: a 3s lineup has no forward line and no defence pair.
 */
export async function getLineChemistry(
  gameTitleId: number,
  gameMode: GameMode | null,
): Promise<LineChemistry | null> {
  if (gameMode !== null && gameMode !== LINES_GAME_MODE) return null
  const rows = await db.execute<RawLineSkater>(lineChemistryQuery(gameTitleId, LINES_GAME_MODE))
  return buildLineChemistry(rows.map(lineSkaterFromRow), { gameMode: LINES_GAME_MODE })
}
