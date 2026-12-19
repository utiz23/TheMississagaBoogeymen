import {
  NIGHT_MAX_MILESTONES,
  NIGHT_MAX_OPPONENT_CHARS,
  NIGHT_MAX_SCORERS,
  nightRecordText,
  type DiscordNightCard,
  type NightMilestone,
  type NightPlayer,
  type NightRecord,
  type NightResult,
} from '@eanhl/db/discord'
import { compareMilestones, milestoneCrossed, type MilestoneStat } from '@eanhl/db/news'

/** One game of the night, any result (a DNF is listed but counts in nothing else). */
export interface NightCardGameInput {
  id: number
  result: NightResult
  scoreFor: number
  scoreAgainst: number
  shotsFor: number
  shotsAgainst: number
  opponentName: string
  gameMode: string | null
  playedAt: Date
}

/** One player's night over the counted games, every position and both modes added up. */
export interface NightCardPlayerInput {
  playerId: number
  gamertag: string
  aiGoalie: boolean
  gp: number
  goals: number
  assists: number
}

export interface NightCardTotals {
  goals: number
  assists: number
  points: number
  games: number
}

export interface NightCardInput {
  /** The night key, YYYY-MM-DD. */
  night: string
  titleName: string
  games: readonly NightCardGameInput[]
  players: readonly NightCardPlayerInput[]
  /** The profile (site) names of players that have one. */
  names: ReadonlyMap<number, string>
  /** Team members, present and past (getClubMemberIds). */
  memberIds: ReadonlySet<number>
  /** Title totals of the members before the night's first game and after its last. */
  totalsBefore: ReadonlyMap<number, NightCardTotals>
  totalsAfter: ReadonlyMap<number, NightCardTotals>
  /** The title's results through the night's last game, any order, any mode. */
  titleResults: readonly string[]
  soFar: boolean
}

const MILESTONE_STATS: readonly MilestoneStat[] = ['goals', 'assists', 'points', 'games']

const DAY = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'long' })
const DATE = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric' })

/** The night key is already the America/Edmonton evening date: read it as a plain date. */
function nightDate(night: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(night)
  if (m === null) throw new Error(`night card: "${night}" is not a YYYY-MM-DD night`)
  return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
}

/** A night key as the route receives it: YYYY-MM-DD and a real date. */
export function parseNightParam(value: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (m === null) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])))
  return d.toISOString().slice(0, 10) === value ? value : null
}

/** An opponent name cut to the card's limit, ending with an ellipsis when it was longer. */
export function cutOpponent(name: string): string {
  const chars = Array.from(name.trim())
  if (chars.length <= NIGHT_MAX_OPPONENT_CHARS) return chars.join('')
  return `${chars
    .slice(0, NIGHT_MAX_OPPONENT_CHARS - 1)
    .join('')
    .trimEnd()}…`
}

function recordOf(results: readonly string[]): NightRecord {
  const r: NightRecord = { wins: 0, losses: 0, otl: 0 }
  for (const x of results) {
    if (x === 'WIN') r.wins += 1
    else if (x === 'LOSS') r.losses += 1
    else if (x === 'OTL') r.otl += 1
  }
  return r
}

const counted = (g: { result: NightResult }): boolean => g.result !== 'DNF'

function modeLabel(games: readonly NightCardGameInput[]): string | null {
  const modes = new Set(games.map((g) => g.gameMode))
  const six = modes.has('6s')
  const three = modes.has('3s')
  if (six && three) return '6s and 3s'
  return six ? '6s' : three ? '3s' : null
}

/** Compares two players: points, then goals, then fewer games, then name. */
function byScoring(a: NightPlayer, b: NightPlayer): number {
  return (
    b.points - a.points ||
    b.goals - a.goals ||
    a.gp - b.gp ||
    (a.name.toLowerCase() < b.name.toLowerCase()
      ? -1
      : a.name.toLowerCase() > b.name.toLowerCase()
        ? 1
        : 0)
  )
}

/**
 * Pure: the night card's numbers. Null when the night has no counted game (WIN, LOSS, OTL).
 * Counted games only feed the record, goals, shots, shutouts, game count and mode; a DNF is listed in
 * Results and nowhere else. Names are the site's display names (a member's profile name), else the
 * gamertag. The worker's AI goalies never appear.
 */
export function buildNightCard(input: NightCardInput): DiscordNightCard | null {
  const all = [...input.games].sort(
    (a, b) => a.playedAt.getTime() - b.playedAt.getTime() || a.id - b.id,
  )
  const played = all.filter(counted)
  if (played.length === 0) return null

  const record: NightRecord = recordOf(played.map((g) => g.result))
  const sum = (pick: (g: NightCardGameInput) => number): number =>
    played.reduce((n, g) => n + pick(g), 0)

  const displayName = (playerId: number, gamertag: string): string =>
    input.names.get(playerId)?.trim() || gamertag

  const people = input.players.filter((p) => !p.aiGoalie)
  const scorers: NightPlayer[] = people
    .map((p) => ({
      name: displayName(p.playerId, p.gamertag),
      gp: p.gp,
      goals: p.goals,
      assists: p.assists,
      points: p.goals + p.assists,
    }))
    .filter((p) => p.points >= 1)
    .sort(byScoring)
    .slice(0, NIGHT_MAX_SCORERS)

  const zero: NightCardTotals = { goals: 0, assists: 0, points: 0, games: 0 }
  const milestones: NightMilestone[] = []
  for (const p of people) {
    if (!input.memberIds.has(p.playerId)) continue
    const after = input.totalsAfter.get(p.playerId)
    if (after === undefined) continue
    const before = input.totalsBefore.get(p.playerId) ?? zero
    for (const stat of MILESTONE_STATS) {
      const value = milestoneCrossed(stat, before[stat], after[stat])
      if (value !== null) {
        milestones.push({ name: displayName(p.playerId, p.gamertag), stat, value })
      }
    }
  }
  milestones.sort(compareMilestones)

  const night = nightDate(input.night)
  const last = all[all.length - 1]!
  const lastCounted = played[played.length - 1]!
  return {
    night: input.night,
    dayLabel: `${DAY.format(night)} night`,
    dateLabel: DATE.format(night),
    record,
    recordText: nightRecordText(record),
    games: played.length,
    modeLabel: modeLabel(played),
    goals: { for: sum((g) => g.scoreFor), against: sum((g) => g.scoreAgainst) },
    shots: { for: sum((g) => g.shotsFor), against: sum((g) => g.shotsAgainst) },
    shutouts: played.filter((g) => g.result === 'WIN' && g.scoreAgainst === 0).length,
    results: all.map((g) => ({
      result: g.result,
      opponent: cutOpponent(g.opponentName),
      scoreFor: g.scoreFor,
      scoreAgainst: g.scoreAgainst,
    })),
    scorers,
    milestones: milestones.slice(0, NIGHT_MAX_MILESTONES),
    title: { name: input.titleName, record: recordOf(input.titleResults) },
    lastGameEndedAt: last.playedAt.toISOString(),
    coversUntil: lastCounted.playedAt.toISOString(),
    soFar: input.soFar,
  }
}
