import {
  playerProfiles,
  type ChartMember,
  type ChartPos,
  type Counts,
  type PlayerProfile,
} from '../depth-chart-build.ts'

/**
 * The pregame lineup page's query: which players, in which game title. Pure, so it is tested.
 * `?title=7&players=3,2,1,8,6` (positive whole numbers, no repeats, at most MAX_PREGAME_PLAYERS).
 * Anything else is null (the page answers 404).
 */
export const MAX_PREGAME_PLAYERS = 10

export interface PregameQuery {
  titleId: number
  playerIds: number[]
}

const ID_RE = /^[1-9][0-9]{0,9}$/

export function parsePregameQuery(
  title: string | string[] | undefined,
  players: string | string[] | undefined,
): PregameQuery | null {
  if (typeof title !== 'string' || typeof players !== 'string') return null
  if (!ID_RE.test(title)) return null
  const parts = players.split(',')
  if (parts.length === 0 || parts.length > MAX_PREGAME_PLAYERS) return null
  if (!parts.every((p) => ID_RE.test(p))) return null
  const ids = parts.map(Number)
  if (new Set(ids).size !== ids.length) return null
  return { titleId: Number(title), playerIds: ids }
}

// ─── Rink placement ─────────────────────────────────────────────────────────

/** The five skater slots of the rink, front to back: forwards, then the defense pair. */
export const PREGAME_SKATER_SLOTS = ['LW', 'C', 'RW', 'LD', 'RD'] as const
export type PregameSkaterSlot = (typeof PREGAME_SKATER_SLOTS)[number]

/** The chart position a slot is filled from (LD and RD are both D). */
const SLOT_POS: Readonly<Record<PregameSkaterSlot, ChartPos>> = {
  LW: 'LW',
  C: 'C',
  RW: 'RW',
  LD: 'D',
  RD: 'D',
}

/** Which position wins a tie for the best open slot (the same order as the depth chart). */
const TIE_ORDER: readonly PregameSkaterSlot[] = ['C', 'LW', 'RW', 'LD', 'RD']

export interface PregameRink<R> {
  /** Each skater slot holds one player, or null (open). */
  slots: Record<PregameSkaterSlot, R | null>
  /**
   * Players who are in but have no slot: the 6th and later skaters, and goalie-main players
   * who have no skater slot of their own. Most games first.
   */
  bench: R[]
  /** Whether a player who is in has goalie as main position (the G slot stays the placeholder). */
  hasGoalieMain: boolean
}

const byUse = <R extends ChartMember>(a: PlayerProfile<R>, b: PlayerProfile<R>, pos: ChartPos) =>
  b.counts[pos] - a.counts[pos] ||
  b.player.gamesPlayed - a.player.gamesPlayed ||
  a.player.playerId - b.player.playerId

/**
 * Where the players who are in stand on the rink. The rule of the roster depth chart ("main
 * first, then fill", depth-chart-build.ts), for one unit of 5 skaters:
 *
 * 1. Each player takes a slot at his main position, most games at that position first. LW, C
 *    and RW have one slot each, D has two (LD, RD).
 * 2. A player whose main slot is full takes the open slot where he has most games (at least
 *    DEPTH_MIN_GAMES), most games first. Then a skater with no such slot takes any open slot
 *    where he has most games (a tie goes C, LW, RW, D).
 * 3. A goalie-main player takes a slot only at a skater position where he has DEPTH_MIN_GAMES
 *    games. The G slot is never filled here: pregame nobody knows who plays goal.
 * 4. Everyone left is on the bench. Nobody is placed twice.
 */
export function placePregameRink<R extends ChartMember>(
  rows: readonly R[],
  localCounts?: ReadonlyMap<number, Partial<Counts>>,
): PregameRink<R> {
  const profiles = playerProfiles(rows, localCounts)
  const slots: Record<PregameSkaterSlot, R | null> = {
    LW: null,
    C: null,
    RW: null,
    LD: null,
    RD: null,
  }
  const placed = new Set<number>()
  const put = (slot: PregameSkaterSlot, profile: PlayerProfile<R>) => {
    slots[slot] = profile.player
    placed.add(profile.player.playerId)
  }
  // D slots fill in the order LD, RD.
  const firstOpen = (pos: ChartPos): PregameSkaterSlot | undefined =>
    (pos === 'D' ? (['LD', 'RD'] as const) : TIE_ORDER).find(
      (s) => SLOT_POS[s] === pos && slots[s] === null,
    )

  // Step 1: main position, most games at the position first.
  for (const pos of ['LW', 'C', 'RW', 'D'] as const) {
    const mains = profiles.filter((p) => p.main === pos).sort((a, b) => byUse(a, b, pos))
    for (const p of mains) {
      const slot = firstOpen(pos)
      if (slot === undefined) break
      put(slot, p)
    }
  }

  // Step 2a: a second position with games, most games first (goalie-main players included).
  const fills = profiles
    .filter((p) => !placed.has(p.player.playerId))
    .flatMap((p) =>
      p.also.filter((a) => a.pos !== 'G').map((a) => ({ profile: p, pos: a.pos, games: a.games })),
    )
    .sort(
      (a, b) =>
        b.games - a.games ||
        b.profile.player.gamesPlayed - a.profile.player.gamesPlayed ||
        a.profile.player.playerId - b.profile.player.playerId,
    )
  for (const f of fills) {
    if (placed.has(f.profile.player.playerId)) continue
    const slot = firstOpen(f.pos)
    if (slot !== undefined) put(slot, f.profile)
  }

  // Step 2b: a skater left with no slot takes the open slot where he has most games.
  const rest = profiles
    .filter((p) => !placed.has(p.player.playerId) && p.main !== 'G')
    .sort(
      (a, b) =>
        b.player.gamesPlayed - a.player.gamesPlayed || a.player.playerId - b.player.playerId,
    )
  for (const p of rest) {
    const choices = TIE_ORDER.filter((s) => slots[s] === null)
    const best = choices.reduce<PregameSkaterSlot | undefined>(
      (acc, s) => (acc === undefined || p.counts[SLOT_POS[s]] > p.counts[SLOT_POS[acc]] ? s : acc),
      undefined,
    )
    if (best !== undefined) put(best, p)
  }

  const bench = profiles
    .filter((p) => !placed.has(p.player.playerId))
    .map((p) => p.player)
    .sort((a, b) => b.gamesPlayed - a.gamesPlayed || a.playerId - b.playerId)
  return { slots, bench, hasGoalieMain: profiles.some((p) => p.main === 'G') }
}

// ─── The one lineup, for the card and for the text ──────────────────────────

/** A player who is in: with his roster row, or only an id (no row for him: shown as "IN"). */
export type PregameEntry<R> = { kind: 'player'; player: R } | { kind: 'unknown'; playerId: number }

export interface PregameLineup<R> {
  slots: Record<PregameSkaterSlot, PregameEntry<R> | null>
  bench: PregameEntry<R>[]
  hasGoalieMain: boolean
}

/**
 * THE placement of tonight's lineup. The rink card and the JSON route (the text of the post) both
 * come from this one function. `rows` are the players who are in and have a roster row;
 * `unknownIds` are the ones who are in but have none (they take open skater slots, then the bench).
 */
export function buildPregameLineup<R extends ChartMember>(
  rows: readonly R[],
  unknownIds: readonly number[] = [],
  localCounts?: ReadonlyMap<number, Partial<Counts>>,
): PregameLineup<R> {
  const rink = placePregameRink(rows, localCounts)
  const slots = {} as Record<PregameSkaterSlot, PregameEntry<R> | null>
  for (const s of PREGAME_SKATER_SLOTS) {
    const player = rink.slots[s]
    slots[s] = player === null ? null : { kind: 'player', player }
  }
  const bench: PregameEntry<R>[] = rink.bench.map((player) => ({ kind: 'player', player }))
  for (const playerId of unknownIds) {
    const open = PREGAME_SKATER_SLOTS.find((s) => slots[s] === null)
    const entry: PregameEntry<R> = { kind: 'unknown', playerId }
    if (open !== undefined) slots[open] = entry
    else bench.push(entry)
  }
  return { slots, bench, hasGoalieMain: rink.hasGoalieMain }
}

export interface PregameLineupJson {
  slots: {
    pos: 'LW' | 'C' | 'RW' | 'D' | 'G'
    playerId: number | null
    name: string | null
    open: boolean
  }[]
  bench: { playerId: number; name: string | null }[]
}

/**
 * The JSON of the lineup (order LW, C, RW, D, D, G). G is always open: nobody knows who plays
 * goal before puck drop. `nameOf` gives the name the card shows.
 */
export function pregameLineupJson<R extends ChartMember>(
  lineup: PregameLineup<R>,
  nameOf: (player: R) => string,
): PregameLineupJson {
  const slot = (
    pos: 'LW' | 'C' | 'RW' | 'D',
    entry: PregameEntry<R> | null,
  ): PregameLineupJson['slots'][number] => {
    if (entry === null) return { pos, playerId: null, name: null, open: true }
    if (entry.kind === 'unknown') return { pos, playerId: entry.playerId, name: null, open: false }
    return { pos, playerId: entry.player.playerId, name: nameOf(entry.player), open: false }
  }
  return {
    slots: [
      slot('LW', lineup.slots.LW),
      slot('C', lineup.slots.C),
      slot('RW', lineup.slots.RW),
      slot('D', lineup.slots.LD),
      slot('D', lineup.slots.RD),
      { pos: 'G', playerId: null, name: null, open: true },
    ],
    bench: lineup.bench.map((e) =>
      e.kind === 'unknown'
        ? { playerId: e.playerId, name: null }
        : { playerId: e.player.playerId, name: nameOf(e.player) },
    ),
  }
}
