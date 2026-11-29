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

/** A game that ends a gap of 10+ nights, with a club game inside the gap. */
export function detectReturns(input: AbsenceInput): MemoryEventDraft[] {
  const out: MemoryEventDraft[] = []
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
        dedupeKey: `return_game:${member.playerId}:${game.matchId}`,
        kind: 'return_game',
        source: 'game_data',
        trust: 'fact',
        occurredAt: game.playedAt,
        night: nightKey(game.playedAt),
        matchId: game.matchId,
        gameTitleId: input.gameTitleId,
        subjectPlayerIds: [member.playerId],
        subjectClub: false,
        subjectReporter: null,
        summary: `${member.name} is back after ${gapDays} days away`,
        data: {
          returnMatchId: game.matchId,
          previousMatchId: prev.matchId,
          gapDays,
          clubGamesMissed,
        },
        importance: 3,
        expiresAt: null,
      })
    }
  }
  return out
}
