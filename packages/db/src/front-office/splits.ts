// Three summaries of real game data for a contract talk (FIX-H data layer). Pure: no clock, no
// random, no database. They hold no rule and decide nothing: a caller reads them and decides.
//
// 1. `positionSplitOf`: a player's recent counted games by position group (forward, defence,
//    goalie), with his points a game in each group, and his forward games by forward position
//    (left wing, center, right wing).
// 2. `clubNormsOf`: the club's points a game (and save percentage) per position group, from the
//    totals of `listClubGroupNorms` in the query layer.
// 3. `teamRecordSplitOf`: the team's record in the games the player played and in the games he did
//    not play.
//
// Nothing here is private to the front office: every number is the club's own game data.
import type { StatsGame } from './why.js'

export const POSITION_GROUPS = ['F', 'D', 'G'] as const
/** F = forward (center and both wings), D = defence, G = goalie. Same groups as `CountedGame`. */
export type PositionGroup = (typeof POSITION_GROUPS)[number]

export const FORWARD_SLOTS = ['LW', 'C', 'RW'] as const
/** A forward position: left wing, center, right wing. Each is a part of group F. */
export type ForwardSlot = (typeof FORWARD_SLOTS)[number]

/** The default number of recent counted games a position split reads. */
export const POSITION_SPLIT_WINDOW = 26

const round = (x: number, places: number): number => {
  const f = 10 ** places
  return Math.round(x * f) / f
}

/** A count from a query row or a fixture: a whole number of 0 or more, else 0. */
const count = (v: number): number => (Number.isInteger(v) && v > 0 ? v : 0)

// ── 1. the player's recent games by position group ──────────────────────────

/** One position group in a player's recent games. */
export interface GroupLine {
  group: PositionGroup
  /** Games he played in this group. */
  games: number
  /** The part of the summary's games played in this group, 0 to 1 (3 decimals). */
  share: number
  goals: number
  assists: number
  /** Goals plus assists. */
  points: number
  /** Points a game in this group (2 decimals); null when he played no game in it. */
  ppg: number | null
  saves: number
  shotsAgainst: number
  /** Group G only: the save percentage as a fraction (3 decimals); null with no shot against. */
  savePct: number | null
}

/** One forward position in a player's recent games. */
export interface SlotLine {
  slot: ForwardSlot
  /** Forward games he played at this position. */
  games: number
  goals: number
  assists: number
  /** Goals plus assists. */
  points: number
  /** Points a game at this position (2 decimals); null when he played no game at it. */
  ppg: number | null
}

export interface PositionSplit {
  /** The number of recent games asked for. */
  window: number
  /** The games in the summary: `window`, or fewer when he has played fewer. */
  games: number
  groups: Record<PositionGroup, GroupLine>
  /**
   * His forward games (group F) by forward position. A forward game that names no forward
   * position is in group F and in none of these, so the three can add up to fewer games than F.
   */
  slots: Record<ForwardSlot, SlotLine>
  /** The group with the most games (a tie goes to F, then D, then G); null with no game. */
  top: PositionGroup | null
}

/**
 * The last `window` games of `games` by position group. `games` are oldest first, as
 * `listCountedGames` gives them. The list is not changed.
 */
export function positionSplitOf(
  games: readonly StatsGame[],
  window: number = POSITION_SPLIT_WINDOW,
): PositionSplit {
  if (!Number.isInteger(window) || window < 1)
    throw new RangeError('the window is a whole number of games, 1 or more')
  const recent = games.slice(-window)
  const line = (group: PositionGroup): GroupLine => {
    const g = recent.filter((x) => x.position === group)
    const goals = g.reduce((n, x) => n + x.goals, 0)
    const assists = g.reduce((n, x) => n + x.assists, 0)
    const saves = g.reduce((n, x) => n + x.saves, 0)
    const shotsAgainst = g.reduce((n, x) => n + x.shotsAgainst, 0)
    return {
      group,
      games: g.length,
      share: recent.length === 0 ? 0 : round(g.length / recent.length, 3),
      goals,
      assists,
      points: goals + assists,
      ppg: g.length === 0 ? null : round((goals + assists) / g.length, 2),
      saves,
      shotsAgainst,
      savePct: group === 'G' && shotsAgainst > 0 ? round(saves / shotsAgainst, 3) : null,
    }
  }
  const groups: Record<PositionGroup, GroupLine> = { F: line('F'), D: line('D'), G: line('G') }
  const slotLine = (slot: ForwardSlot): SlotLine => {
    const g = recent.filter((x) => x.position === 'F' && x.slot === slot)
    const goals = g.reduce((n, x) => n + x.goals, 0)
    const assists = g.reduce((n, x) => n + x.assists, 0)
    return {
      slot,
      games: g.length,
      goals,
      assists,
      points: goals + assists,
      ppg: g.length === 0 ? null : round((goals + assists) / g.length, 2),
    }
  }
  const slots: Record<ForwardSlot, SlotLine> = {
    LW: slotLine('LW'),
    C: slotLine('C'),
    RW: slotLine('RW'),
  }
  let top: PositionGroup | null = null
  for (const g of POSITION_GROUPS) {
    if (groups[g].games > 0 && (top === null || groups[g].games > groups[top].games)) top = g
  }
  return { window, games: recent.length, groups, slots, top }
}

// ── 2. the club's norm per position group ───────────────────────────────────

/** The totals of one position group over the club's counted player-games (one query row). */
export interface GroupTotals {
  group: PositionGroup
  /** Player-games: one for each player in each game. */
  games: number
  /** Different players behind those games. */
  players: number
  goals: number
  assists: number
  saves: number
  shotsAgainst: number
}

/** What the club's players do in one position group. */
export interface ClubGroupNorm {
  group: PositionGroup
  /** Player-games behind the norm. A small number is a weak norm: the caller decides. */
  games: number
  /** Different players behind the norm. With one or two, the norm is close to one person's line. */
  players: number
  /** Points a player-game (2 decimals); null with no game. */
  ppg: number | null
  /** Group G only: the save percentage as a fraction (3 decimals); null with no shot against. */
  savePct: number | null
}

/** The norm of every position group. A group with no row has 0 games and no numbers. */
export function clubNormsOf(rows: readonly GroupTotals[]): Record<PositionGroup, ClubGroupNorm> {
  const norm = (group: PositionGroup): ClubGroupNorm => {
    const mine = rows.filter((r) => r.group === group)
    const games = mine.reduce((n, r) => n + count(r.games), 0)
    const players = mine.reduce((n, r) => n + count(r.players), 0)
    const points = mine.reduce((n, r) => n + count(r.goals) + count(r.assists), 0)
    const saves = mine.reduce((n, r) => n + count(r.saves), 0)
    const shots = mine.reduce((n, r) => n + count(r.shotsAgainst), 0)
    return {
      group,
      games,
      players,
      ppg: games === 0 ? null : round(points / games, 2),
      savePct: group === 'G' && shots > 0 ? round(saves / shots, 3) : null,
    }
  }
  return { F: norm('F'), D: norm('D'), G: norm('G') }
}

// ── 3. the team's record with and without a player ──────────────────────────

/** Counted games by result (a game that did not finish is not counted). */
export interface RecordTotals {
  wins: number
  /** Losses in regulation time. */
  losses: number
  /** Losses in overtime. */
  otl: number
}

export interface RecordLine {
  wins: number
  /** Every game not won: regulation and overtime losses together ("79-53" is wins-losses). */
  losses: number
  /** The overtime losses inside `losses`. */
  otl: number
  games: number
  /** Wins as a percentage of the games (1 decimal: 59.8); null with no game. */
  winPct: number | null
}

export interface TeamRecordSplit {
  /** The games the player has a stat line in. */
  with: RecordLine
  /** The team's other games. */
  without: RecordLine
}

export function recordLineOf(t: RecordTotals): RecordLine {
  const wins = count(t.wins)
  const otl = count(t.otl)
  const losses = count(t.losses) + otl
  const games = wins + losses
  return { wins, losses, otl, games, winPct: games === 0 ? null : round((wins / games) * 100, 1) }
}

export function teamRecordSplitOf(t: {
  with: RecordTotals
  without: RecordTotals
}): TeamRecordSplit {
  return { with: recordLineOf(t.with), without: recordLineOf(t.without) }
}
