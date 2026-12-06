/**
 * Depth chart placement (operator's rule, 2026-12-05; in the previews this was
 * rule P3, "main first, then fill").
 *
 * Step 1, main position first. Every player has a card at his **main**
 * position (most games this title). A position lists its main players by
 * games at that position.
 *
 * Step 2, fill the open slots. The slots still open take second-position
 * cards: a position that is not the player's main, where he has at least
 * DEPTH_MIN_GAMES games. The cards with the most games go first, and a player
 * gets at most ONE extra card. These cards are marked `isDepth`. A fill card
 * never takes a slot from a main-position player.
 *
 * Order in a position: main players with games, then the fill cards, then
 * main players with no games this title (carried over or pinned). So a
 * 0-game player is after everyone with games.
 *
 * The chart has FORWARD_LINES forward lines and DEFENSE_PAIRS defense pairs.
 * A position with more main players than slots keeps the players with the
 * most games; the others have no card (`unplaced`). The goalie row has a card
 * for every main goalie (the AI goalies too, no upper limit) and takes a fill
 * card only while it has fewer than GOALIE_FILL_SLOTS cards.
 *
 * Games per position come from EA's season split (lw/c/rw/d/goalie GP). A
 * player with games but no EA split falls back to locally recorded positions;
 * a player with no games this title shows only at his profile / EA favorite
 * position.
 *
 * This replaces the rule of 2026-10-08 (a card at every position with 3+
 * games, so one player could show five times).
 */

export type ChartPos = 'LW' | 'C' | 'RW' | 'D' | 'G'

export interface ChartMember {
  playerId: number
  gamesPlayed: number
  lwGp: number
  cGp: number
  rwGp: number
  dGp: number
  goalieGp: number
  favoritePosition: string | null
  preferredPosition: string | null
}

export interface ChartSlot<R> {
  player: R
  /** True for a fill card (step 2): the slot is not the player's main position. */
  isDepth: boolean
  /** Games at this slot's position. */
  games: number
}

export interface BuiltDepthChart<R> {
  forwards: { lw: ChartSlot<R> | null; c: ChartSlot<R> | null; rw: ChartSlot<R> | null }[]
  defense: { ld: ChartSlot<R> | null; rd: ChartSlot<R> | null }[]
  goalies: ChartSlot<R>[]
  /** Players with no card on the chart (their main position was full), most games first. */
  unplaced: R[]
}

export const DEPTH_MIN_GAMES = 3
export const FORWARD_LINES = 4
export const DEFENSE_PAIRS = 3
/** The goalie row takes a fill card only while it has fewer cards than this. */
export const GOALIE_FILL_SLOTS = 2
/** Column order of the chart and of the "Depth by position" tables. */
export const CHART_POSITIONS: readonly ChartPos[] = ['LW', 'C', 'RW', 'D', 'G']
/** Which position wins a tie for the main position. */
const POSITION_ORDER: readonly ChartPos[] = ['C', 'LW', 'RW', 'D', 'G']

const FROM_EA: Readonly<Record<string, ChartPos>> = {
  leftWing: 'LW',
  center: 'C',
  rightWing: 'RW',
  defenseMen: 'D',
  goalie: 'G',
}

export function chartPos(position: string | null): ChartPos | null {
  return position === null ? null : (FROM_EA[position] ?? null)
}

// ─── Games per position ─────────────────────────────────────────────────────

export type Counts = Record<ChartPos, number>

/**
 * Games per position from locally recorded matches (getPlayerPositionEligibility
 * rows): the fallback for a player with games but no EA position split.
 */
export function localPositionCounts(
  rows: readonly { playerId: number; position: string | null; gameCount: number }[],
): Map<number, Partial<Counts>> {
  const local = new Map<number, Partial<Counts>>()
  for (const r of rows) {
    const pos = chartPos(r.position)
    if (pos === null) continue
    const counts = local.get(r.playerId) ?? {}
    counts[pos] = (counts[pos] ?? 0) + r.gameCount
    local.set(r.playerId, counts)
  }
  return local
}

function countsFor(m: ChartMember, local: Partial<Counts> | undefined): Counts {
  const ea: Counts = { LW: m.lwGp, C: m.cGp, RW: m.rwGp, D: m.dGp, G: m.goalieGp }
  const skaterSplit = ea.LW + ea.C + ea.RW + ea.D
  if (skaterSplit > 0 || local === undefined) return ea
  return {
    LW: local.LW ?? 0,
    C: local.C ?? 0,
    RW: local.RW ?? 0,
    D: local.D ?? 0,
    G: Math.max(ea.G, local.G ?? 0),
  }
}

export function mainPosition(m: ChartMember, counts: Counts): ChartPos {
  const preferred = chartPos(m.preferredPosition)
  const favorite = chartPos(m.favoritePosition)
  const top = Math.max(...POSITION_ORDER.map((p) => counts[p]))
  if (top === 0) return preferred ?? favorite ?? 'C'
  const tied = POSITION_ORDER.filter((p) => counts[p] === top)
  return tied.find((p) => p === preferred) ?? tied.find((p) => p === favorite) ?? tied[0] ?? 'C'
}

// ─── One profile per player ─────────────────────────────────────────────────

export interface AlsoPlays {
  pos: ChartPos
  games: number
}

/** One player with his games per position worked out once. */
export interface PlayerProfile<R> {
  player: R
  counts: Counts
  /** Most games this title; a player with no games shows at his profile / EA favorite position. */
  main: ChartPos
  /** Every other position with at least DEPTH_MIN_GAMES games, most games first. */
  also: AlsoPlays[]
}

/** One profile per player (a repeated playerId keeps its first row). */
export function playerProfiles<R extends ChartMember>(
  rows: readonly R[],
  localCounts: ReadonlyMap<number, Partial<Counts>> = new Map(),
): PlayerProfile<R>[] {
  const seen = new Set<number>()
  const out: PlayerProfile<R>[] = []
  for (const player of rows) {
    if (seen.has(player.playerId)) continue
    seen.add(player.playerId)
    const counts = countsFor(player, localCounts.get(player.playerId))
    const main = mainPosition(player, counts)
    const also = CHART_POSITIONS.filter((pos) => pos !== main && counts[pos] >= DEPTH_MIN_GAMES)
      .map((pos) => ({ pos, games: counts[pos] }))
      .sort((a, b) => b.games - a.games)
    out.push({ player, counts, main, also })
  }
  return out
}

// ─── Placement ──────────────────────────────────────────────────────────────

const SKATER_SLOTS = {
  LW: FORWARD_LINES,
  C: FORWARD_LINES,
  RW: FORWARD_LINES,
  D: DEFENSE_PAIRS * 2,
} as const

/** Most games at the position first; a card with 0 games is last. */
function byGames<R extends ChartMember>(a: ChartSlot<R>, b: ChartSlot<R>): number {
  return (
    b.games - a.games ||
    Number(a.isDepth) - Number(b.isDepth) ||
    b.player.gamesPlayed - a.player.gamesPlayed ||
    a.player.playerId - b.player.playerId
  )
}

/** Main-position cards with games, then fill cards, then cards with 0 games. */
function mainFirst<R extends ChartMember>(a: ChartSlot<R>, b: ChartSlot<R>): number {
  const tier = (s: ChartSlot<R>) => (s.games <= 0 ? 2 : s.isDepth ? 1 : 0)
  return tier(a) - tier(b) || byGames(a, b)
}

/** The depth chart for these roster rows, by the rule at the top of this file. */
export function placeMainThenFill<R extends ChartMember>(
  rows: readonly R[],
  localCounts?: ReadonlyMap<number, Partial<Counts>>,
): BuiltDepthChart<R> {
  const profiles = playerProfiles(rows, localCounts)
  const board: Record<ChartPos, ChartSlot<R>[]> = { LW: [], C: [], RW: [], D: [], G: [] }

  // Step 1: every player's main-position card, most games first, cut to the
  // position's slots. Main goalies have no limit.
  for (const pos of CHART_POSITIONS) {
    board[pos] = profiles
      .filter((p) => p.main === pos)
      .map((p): ChartSlot<R> => ({ player: p.player, games: p.counts[pos], isDepth: false }))
      .sort(byGames)
      .slice(0, pos === 'G' ? Infinity : SKATER_SLOTS[pos])
  }

  // Step 2: second-position cards into the slots still open, most games
  // first, at most one extra card per player.
  const slots = (pos: ChartPos) => (pos === 'G' ? GOALIE_FILL_SLOTS : SKATER_SLOTS[pos])
  const fills = profiles
    .flatMap((p) =>
      p.also.map((a): { pos: ChartPos; card: ChartSlot<R> } => ({
        pos: a.pos,
        card: { player: p.player, games: a.games, isDepth: true },
      })),
    )
    .sort((a, b) => byGames(a.card, b.card))
  const hasExtra = new Set<number>()
  for (const { pos, card } of fills) {
    const id = card.player.playerId
    if (hasExtra.has(id) || board[pos].length >= slots(pos)) continue
    board[pos].push(card)
    hasExtra.add(id)
  }
  for (const pos of CHART_POSITIONS) board[pos].sort(mainFirst)

  const shown = new Set<number>()
  for (const pos of CHART_POSITIONS) for (const c of board[pos]) shown.add(c.player.playerId)
  return {
    forwards: Array.from({ length: FORWARD_LINES }, (_, i) => ({
      lw: board.LW[i] ?? null,
      c: board.C[i] ?? null,
      rw: board.RW[i] ?? null,
    })),
    defense: Array.from({ length: DEFENSE_PAIRS }, (_, i) => ({
      ld: board.D[i * 2] ?? null,
      rd: board.D[i * 2 + 1] ?? null,
    })),
    goalies: board.G,
    unplaced: profiles
      .filter((p) => !shown.has(p.player.playerId))
      .map((p) => p.player)
      .sort((a, b) => b.gamesPlayed - a.gamesPlayed || a.playerId - b.playerId),
  }
}
