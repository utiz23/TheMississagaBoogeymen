// Club Finals detector (detectClubFinals): turns stored attempts into journal
// events. Pure: the same attempts always give the same events and keys.
import type { MemoryEventDraft } from './types.js'
import { nightKey } from '../keys.js'

const DAY_MS = 86_400_000
/** Without a known season end, an active attempt with no game for this long counts as over. */
const IDLE_CLOSED_DAYS = 14

export interface FinalsGameInput {
  matchId: number
  playedAt: Date
  round: number
  roundWon: boolean
  eliminated: boolean
  finalWon: boolean
}

export interface FinalsAttemptInput {
  gameTitleId: number
  attempt: number
  startedAt: Date
  endedAt: Date
  status: 'active' | 'eliminated' | 'final_won'
  roundReached: number
  roundsWon: number
  wins: number
  losses: number
  lastMatchId: number
  games: FinalsGameInput[] // asc by playedAt
  /** End of the club season holding the attempt's last game; null/absent while that season runs or no end is set. */
  seasonEndsAt?: Date | null
}

/**
 * An attempt still `active` in the table although it can no longer go on: its club season has
 * ended (Club Finals closes with the season, before the worker can mark the attempt), or, with no
 * season end known, its last game is more than 14 days old.
 */
function closedAt(a: FinalsAttemptInput, now: Date): Date | null {
  if (a.status !== 'active') return null
  const lastGame = a.games.at(-1)?.playedAt ?? a.endedAt
  const last = Math.max(lastGame.getTime(), a.endedAt.getTime())
  if (a.seasonEndsAt) {
    return a.seasonEndsAt.getTime() <= now.getTime()
      ? new Date(Math.max(a.seasonEndsAt.getTime(), last))
      : null
  }
  return now.getTime() - last > IDLE_CLOSED_DAYS * DAY_MS ? new Date(last) : null
}

function base(
  a: FinalsAttemptInput,
  at: Date,
): Pick<
  MemoryEventDraft,
  | 'source'
  | 'trust'
  | 'occurredAt'
  | 'night'
  | 'gameTitleId'
  | 'subjectPlayerIds'
  | 'subjectClub'
  | 'subjectReporter'
  | 'expiresAt'
> {
  return {
    source: 'club_finals',
    trust: 'fact',
    occurredAt: at,
    night: nightKey(at),
    gameTitleId: a.gameTitleId,
    subjectPlayerIds: [],
    subjectClub: true,
    subjectReporter: null,
    expiresAt: null,
  }
}

export function detectClubFinals(
  attempts: FinalsAttemptInput[],
  now: Date = new Date(),
): MemoryEventDraft[] {
  const out: MemoryEventDraft[] = []
  for (const a of attempts) {
    const id = `${a.gameTitleId}:${a.attempt}`
    out.push({
      ...base(a, a.startedAt),
      dedupeKey: `finals_started:${id}`,
      kind: 'club_finals_run_started',
      matchId: null,
      summary: `Club Finals attempt ${a.attempt} started`,
      data: { attempt: a.attempt },
      importance: 3,
    })

    const seenRounds = new Set<number>()
    for (const g of a.games) {
      if (!g.roundWon || seenRounds.has(g.round)) continue
      seenRounds.add(g.round)
      out.push({
        ...base(a, g.playedAt),
        dedupeKey: `finals_round_won:${id}:${g.round}`,
        kind: 'club_finals_round_won',
        matchId: g.matchId,
        summary: `Club Finals attempt ${a.attempt}: won round ${g.round}`,
        data: { round: g.round, matchId: g.matchId },
        importance: 3,
      })
    }

    if (a.status === 'eliminated') {
      out.push({
        ...base(a, a.endedAt),
        dedupeKey: `finals_eliminated:${id}`,
        kind: 'club_finals_eliminated',
        matchId: a.lastMatchId,
        summary: `Club Finals attempt ${a.attempt}: eliminated in round ${a.roundReached}`,
        data: { round: a.roundReached, matchId: a.lastMatchId, wins: a.wins, losses: a.losses },
        importance: 5,
      })
    } else if (closedAt(a, now) !== null) {
      // Same kind as an elimination (the table's CHECK has no closed kind); `data.outcome`
      // 'closed' tells them apart. The run did not end by losing: the competition closed.
      out.push({
        ...base(a, closedAt(a, now)!),
        dedupeKey: `finals_closed:${id}`,
        kind: 'club_finals_eliminated',
        matchId: a.lastMatchId,
        summary: `Club Finals attempt ${a.attempt}: closed with the run in round ${a.roundReached}`,
        data: {
          attempt: a.attempt,
          round: a.roundReached,
          outcome: 'closed',
          matchId: a.lastMatchId,
          wins: a.wins,
          losses: a.losses,
        },
        importance: 4,
      })
    } else if (a.status === 'final_won') {
      out.push({
        ...base(a, a.endedAt),
        dedupeKey: `finals_won:${id}`,
        kind: 'club_finals_won',
        matchId: a.lastMatchId,
        summary: `Club Finals attempt ${a.attempt}: title won`,
        data: { round: a.roundReached, matchId: a.lastMatchId, wins: a.wins, losses: a.losses },
        importance: 5,
      })
    }
  }
  return out
}
