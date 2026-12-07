/**
 * A long-absent member's return game is a Big event (operator, 2026-12-06): the words, the weight and
 * the writer facts for one game. Modelled on `club-finals.ts`.
 *
 * The rule (`isLongAbsence`, packages/db news memory): the member missed 20 or more counted club games
 * of the title AND 21 or more Edmonton nights passed since his previous game. Every number here is
 * counted by the memory detector (`scanReturns`) from the stored games; nothing in this file counts.
 * Members only: a guest or an AI goalie is never in the detector's input, and a player who is not on
 * the game's sheet (for example a "Leave me out" player) is dropped by `returnsOnSheet`.
 *
 * The level only goes UP to the floor (`big`: a game story, 3 to 5 posts, the scrum opens and the
 * picked player is pinged). A higher level from another rule (Club Finals "huge") stays.
 */
import type { BuzzLevel, BuzzPlan, MemberReturn, NewsGameFacts } from '@eanhl/db/news'
import { BUZZ_LEVELS } from '@eanhl/db/news'
import { planForLevel } from './club-finals.ts'

/** What the writers and the scrum get about one return, all counted from the stored games. */
export interface ReturnFacts {
  playerId: number
  /** The name as the game's sheet spells it (the only spelling the writers may use). */
  name: string
  /** Counted club games of the title played while he was away. */
  clubGamesMissed: number
  /** Nights since his previous game. */
  daysOut: number
}

/** The lowest news level of a game with a long-absence return. */
export const RETURN_FLOOR: BuzzLevel = 'big'

const LEVEL_ORDER: readonly BuzzLevel[] = BUZZ_LEVELS

/**
 * The returns of one game that count: long absences of players who are on the sheet. `found` is what
 * the store read for this match (`returnsOfMatches`); a short gap is dropped here.
 */
export function returnsOnSheet(
  found: readonly MemberReturn[],
  game: Pick<NewsGameFacts, 'players'>,
): ReturnFacts[] {
  const out: ReturnFacts[] = []
  for (const r of found) {
    if (!r.long) continue
    const line = game.players.find((p) => p.playerId === r.playerId)
    if (line === undefined) continue
    out.push({
      playerId: r.playerId,
      name: line.name,
      clubGamesMissed: r.clubGamesMissed,
      daysOut: r.gapDays,
    })
  }
  return out
}

/** The floor of a game, or null when nobody came back after a long absence. */
export function returnFloor(returns: readonly ReturnFacts[]): BuzzLevel | null {
  return returns.length > 0 ? RETURN_FLOOR : null
}

/** A game with a long-absence return: the scrum opens whatever the game's own buzz. */
export function isReturnBigMoment(returns: readonly ReturnFacts[]): boolean {
  return returnFloor(returns) !== null
}

/**
 * The game's plan with the return floor applied. No return, a game that already weighs at least the
 * floor, and a game that ended early (it stays quiet, spec §12.12-3) keep their own plan. Otherwise the
 * level goes up to the floor and posts and articles are drawn again for it. Pure and seeded.
 */
export function applyReturnFloor(
  plan: BuzzPlan,
  game: Pick<NewsGameFacts, 'matchId' | 'endedEarly'>,
  returns: readonly ReturnFacts[],
): BuzzPlan {
  const floor = returnFloor(returns)
  if (floor === null || game.endedEarly) return plan
  if (LEVEL_ORDER.indexOf(plan.level) >= LEVEL_ORDER.indexOf(floor)) return plan
  return {
    ...plan,
    level: floor,
    ...planForLevel(game.matchId, floor),
    reasons: [...plan.reasons, `Long-absence return ${floor}`],
  }
}

// ── Facts for the writers ────────────────────────────────────────────────────

const games = (n: number): string => `${String(n)} club ${n === 1 ? 'game' : 'games'}`

/** One return as a writer line. `opponent` names the game on a night sheet (several games). */
export function returnFactLines(r: ReturnFacts, opponent: string | null = null): string[] {
  const where = opponent === null ? '' : `The game against ${opponent}: `
  return [
    `${where}${r.name} is back after a long absence. He missed ${games(r.clubGamesMissed)} and had been out for ${String(r.daysOut)} days.`,
  ]
}

export const RETURN_START = 'RETURN (the club tracker; exact, true and not on the fact sheet)'
export const RETURN_END = 'END OF RETURN'

/**
 * The return block of a request, or null when no game has a return. `entries` come in game order; a
 * night sheet names each game by its opponent.
 */
export function returnBlock(
  entries: readonly { opponent: string | null; returns: readonly ReturnFacts[] }[],
): string | null {
  const lines = entries.flatMap((e) =>
    e.returns.flatMap((r) => returnFactLines(r, e.opponent).map((l) => `- ${l}`)),
  )
  if (lines.length === 0) return null
  return [
    RETURN_START,
    ...lines,
    'This is a big moment: the player is back after weeks away. Give it a clear place in the piece, next to what he did in the game (his own line comes from the sheet). Use only the numbers above for the absence; a sentence may hold at most 3 numbers in all, so give the absence its own sentence or clause. Never say why he was away (no injury, trade, school, work or family) and never guess when he will play next.',
    RETURN_END,
  ].join('\n')
}

/** The review's view: the same facts as true desk notes (no header, one note per line). */
export function returnTrusted(
  entries: readonly { opponent: string | null; returns: readonly ReturnFacts[] }[],
): string[] {
  return entries.flatMap((e) =>
    e.returns.flatMap((r) => returnFactLines(r, e.opponent).map((l) => `Club tracker: ${l}`)),
  )
}

/** Every number the return facts of these games state: allowed in the text. */
export function returnNumbers(returns: readonly ReturnFacts[]): Set<number> {
  const out = new Set<number>()
  for (const r of returns) {
    out.add(r.clubGamesMissed)
    out.add(r.daysOut)
  }
  return out
}

/** The scrum question's desk notes for a game's returns ("Return: ..."). */
export function returnPressNotes(returns: readonly ReturnFacts[]): string[] {
  return returns.flatMap((r) => returnFactLines(r).map((l) => `Return: ${l}`))
}

// ── The store side ───────────────────────────────────────────────────────────

/**
 * What a store gives the news desk and the press: the detector's returns of some games, by match id. The
 * real reader is `createReturnsReader` in memory/pass.ts (this file stays free of database imports).
 */
export type ReturnsOf = (matchIds: readonly number[]) => Promise<Map<number, MemberReturn[]>>
