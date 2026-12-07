// Absence and return detectors (detectAbsences, detectReturns). Pure: the caller (Task 8
// source) filters to active members and to the active title and window.
import { nightKey } from '../keys.js'
import { nightDaysBetween } from './dates.js'
import { MEMORY_LIMITS, type MemoryEventDraft } from './types.js'

export interface CountedGame {
  matchId: number
  playedAt: Date
}
export interface MemberGames {
  playerId: number
  name: string
  games: CountedGame[] // asc, counted, active title, inside the window
}
export interface AbsenceInput {
  now: Date
  gameTitleId: number
  clubGames: CountedGame[] // asc, same title and window
  members: MemberGames[] // active members only (the source filters, Task 8)
}

function sortedAsc(games: CountedGame[]): CountedGame[] {
  return [...games].sort((a, b) => a.playedAt.getTime() - b.playedAt.getTime())
}

function clubGamesBetween(clubGames: CountedGame[], from: Date, to: Date | null): number {
  const lo = from.getTime()
  const hi = to ? to.getTime() : Infinity
  return clubGames.filter((g) => {
    const t = g.playedAt.getTime()
    return t > lo && t < hi
  }).length
}

/** A member with no game for 10+ nights while the club played. One event per member. */
export function detectAbsences(input: AbsenceInput): MemoryEventDraft[] {
  const out: MemoryEventDraft[] = []
  for (const member of input.members) {
    // 0 or 1 game ever in the title: no arc (nothing to be absent from).
    if (member.games.length < 2) continue
    const last = sortedAsc(member.games).at(-1)!
    const daysAway = nightDaysBetween(last.playedAt, input.now)
    if (daysAway < MEMORY_LIMITS.absenceMinDays) continue
    const clubGamesSince = clubGamesBetween(input.clubGames, last.playedAt, null)
    if (clubGamesSince < 1) continue
    const lastNight = nightKey(last.playedAt)
    out.push({
      dedupeKey: `absence_started:${member.playerId}:${last.matchId}`,
      kind: 'absence_started',
      source: 'game_data',
      trust: 'fact',
      occurredAt: last.playedAt,
      night: lastNight,
      matchId: last.matchId,
      gameTitleId: input.gameTitleId,
      subjectPlayerIds: [member.playerId],
      subjectClub: false,
      subjectReporter: null,
      summary: `${member.name} has not played since ${lastNight}`,
      data: { lastMatchId: last.matchId, lastNight, daysAway, clubGamesSince },
      importance: 3,
      expiresAt: null,
    })
  }
  return out
}

/**
 * A long absence (operator, 2026-12-06): the member missed this many club games of the title AND this
 * many nights passed since his previous game. A return after a long absence is a Big event.
 */
export const LONG_ABSENCE_MIN_CLUB_GAMES = 20
export const LONG_ABSENCE_MIN_DAYS = 21
/** Importance of a return after a long absence; any other return keeps 3. */
export const LONG_RETURN_IMPORTANCE = 5

export function isLongAbsence(gapDays: number, clubGamesMissed: number): boolean {
  return gapDays >= LONG_ABSENCE_MIN_DAYS && clubGamesMissed >= LONG_ABSENCE_MIN_CLUB_GAMES
}

/** One game that ends a gap of 10+ nights, with a club game inside the gap. All numbers are counted from the input. */
export interface MemberReturn {
  playerId: number
  name: string
  matchId: number
  playedAt: Date
  previousMatchId: number
  /** Edmonton nights from his previous game to this one. */
  gapDays: number
  /** Counted club games of the title played between his previous game and this one. */
  clubGamesMissed: number
  /** `isLongAbsence(gapDays, clubGamesMissed)`. */
  long: boolean
}

/** Every return in the input, per member in game order. The one source of `detectReturns` and `returnsOfMatches`. */
export function scanReturns(input: AbsenceInput): MemberReturn[] {
  const out: MemberReturn[] = []
  for (const member of input.members) {
    const games = sortedAsc(member.games)
    for (let i = 1; i < games.length; i++) {
      const prev = games[i - 1]!
      const game = games[i]!
      const gapDays = nightDaysBetween(prev.playedAt, game.playedAt)
      if (gapDays < MEMORY_LIMITS.absenceMinDays) continue
      const clubGamesMissed = clubGamesBetween(input.clubGames, prev.playedAt, game.playedAt)
      if (clubGamesMissed < 1) continue
      out.push({
        playerId: member.playerId,
        name: member.name,
        matchId: game.matchId,
        playedAt: game.playedAt,
        previousMatchId: prev.matchId,
        gapDays,
        clubGamesMissed,
        long: isLongAbsence(gapDays, clubGamesMissed),
      })
    }
  }
  return out
}

/** The returns that happened in the given games (a map by match id; matches with none are absent). */
export function returnsOfMatches(
  input: AbsenceInput,
  matchIds: readonly number[],
): Map<number, MemberReturn[]> {
  const wanted = new Set(matchIds)
  const out = new Map<number, MemberReturn[]>()
  for (const r of scanReturns(input)) {
    if (!wanted.has(r.matchId)) continue
    out.set(r.matchId, [...(out.get(r.matchId) ?? []), r])
  }
  return out
}

/** A game that ends a gap of 10+ nights, with a club game inside the gap. Importance 5 after a long absence, else 3. */
export function detectReturns(input: AbsenceInput): MemoryEventDraft[] {
  return scanReturns(input).map((r) => ({
    dedupeKey: `return_game:${r.playerId}:${r.matchId}`,
    kind: 'return_game' as const,
    source: 'game_data' as const,
    trust: 'fact' as const,
    occurredAt: r.playedAt,
    night: nightKey(r.playedAt),
    matchId: r.matchId,
    gameTitleId: input.gameTitleId,
    subjectPlayerIds: [r.playerId],
    subjectClub: false,
    subjectReporter: null,
    summary: `${r.name} is back after ${r.gapDays} days away`,
    data: {
      returnMatchId: r.matchId,
      previousMatchId: r.previousMatchId,
      gapDays: r.gapDays,
      clubGamesMissed: r.clubGamesMissed,
    },
    importance: r.long ? LONG_RETURN_IMPORTANCE : 3,
    expiresAt: null,
  }))
}
