// Club Finals detector (detectClubFinals): turns stored attempts into journal
// events. Pure: the same attempts always give the same events and keys.
import type { MemoryEventDraft } from './types.js'
import { nightKey } from '../keys.js'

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

export function detectClubFinals(attempts: FinalsAttemptInput[]): MemoryEventDraft[] {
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
