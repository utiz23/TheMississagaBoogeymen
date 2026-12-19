/**
 * The night card: what the web app's /internal/discord/night/[night]/data route returns and the
 * discord service consumes (the card image shows the same numbers). Lives here (no DB client
 * import) so web and discord share one definition. Parsed at the network boundary, never trusted.
 * Plain numbers and names only: no AI, no free text written by a model.
 */

export const NIGHT_RESULTS = ['WIN', 'LOSS', 'OTL', 'DNF'] as const
export type NightResult = (typeof NIGHT_RESULTS)[number]

export const NIGHT_MILESTONE_STATS = ['goals', 'assists', 'points', 'games'] as const
export type NightMilestoneStat = (typeof NIGHT_MILESTONE_STATS)[number]

/** The most players in the "Top scorers" table. */
export const NIGHT_MAX_SCORERS = 4
/** The most milestones on the card. */
export const NIGHT_MAX_MILESTONES = 6
/** The longest opponent name on the card, ellipsis included. */
export const NIGHT_MAX_OPPONENT_CHARS = 28

export interface NightRecord {
  wins: number
  losses: number
  otl: number
}

export interface NightGame {
  result: NightResult
  /** Cut to NIGHT_MAX_OPPONENT_CHARS with an ellipsis. */
  opponent: string
  scoreFor: number
  scoreAgainst: number
}

export interface NightPlayer {
  /** The site's display name for a member; the gamertag for anybody else. */
  name: string
  gp: number
  goals: number
  assists: number
  points: number
}

export interface NightMilestone {
  name: string
  stat: NightMilestoneStat
  value: number
}

export interface DiscordNightCard {
  /** The night key, YYYY-MM-DD (America/Edmonton evening date). */
  night: string
  /** "Friday night". */
  dayLabel: string
  /** "Dec 18". */
  dateLabel: string
  /** Counted games only (WIN, LOSS, OTL). */
  record: NightRecord
  /** "8-2-1". */
  recordText: string
  /** Counted games. */
  games: number
  /** "6s", "3s", "6s and 3s"; null when no counted game has a mode. */
  modeLabel: string | null
  goals: { for: number; against: number }
  shots: { for: number; against: number }
  /** Counted games won with 0 goals against. */
  shutouts: number
  /** Every game of the night in play order, a DNF included. */
  results: NightGame[]
  /** At most NIGHT_MAX_SCORERS players with 1 point or more, best first. The first one is the highlight. */
  scorers: NightPlayer[]
  /** At most NIGHT_MAX_MILESTONES, best first. */
  milestones: NightMilestone[]
  title: { name: string; record: NightRecord }
  /** ISO time the night's last game ended (matches.played_at), a DNF included: the clock of the night. */
  lastGameEndedAt: string
  /** ISO time the last COUNTED game the card covers ended. A newer counted game makes the card old. */
  coversUntil: string
  /** The night is not over: the sub line starts with "So far". */
  soFar: boolean
}

export const nightRecordText = (r: NightRecord): string => `${r.wins}-${r.losses}-${r.otl}`

function fail(path: string, why: string): never {
  throw new Error(`discord night contract: ${path} ${why}`)
}
function obj(v: unknown, path: string): Record<string, unknown> {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) fail(path, 'is not an object')
  return v as Record<string, unknown>
}
function int(v: unknown, path: string): number {
  if (typeof v !== 'number' || !Number.isSafeInteger(v)) fail(path, 'is not an integer')
  if (v < 0) fail(path, 'is negative')
  return v
}
function str(v: unknown, path: string): string {
  if (typeof v !== 'string') fail(path, 'is not a string')
  return v
}
function arr(v: unknown, path: string, max: number): unknown[] {
  if (!Array.isArray(v)) fail(path, 'is not an array')
  if (v.length > max) fail(path, `has more than ${String(max)} items`)
  return v
}
function pair(v: unknown, path: string): { for: number; against: number } {
  const o = obj(v, path)
  return { for: int(o['for'], `${path}.for`), against: int(o['against'], `${path}.against`) }
}
function record(v: unknown, path: string): NightRecord {
  const o = obj(v, path)
  return {
    wins: int(o['wins'], `${path}.wins`),
    losses: int(o['losses'], `${path}.losses`),
    otl: int(o['otl'], `${path}.otl`),
  }
}

const NIGHT_RE = /^\d{4}-\d{2}-\d{2}$/

function parseGame(v: unknown, path: string): NightGame {
  const o = obj(v, path)
  const result = o['result']
  if (!NIGHT_RESULTS.includes(result as NightResult)) fail(`${path}.result`, 'is invalid')
  return {
    result: result as NightResult,
    opponent: str(o['opponent'], `${path}.opponent`),
    scoreFor: int(o['scoreFor'], `${path}.scoreFor`),
    scoreAgainst: int(o['scoreAgainst'], `${path}.scoreAgainst`),
  }
}

function parsePlayer(v: unknown, path: string): NightPlayer {
  const o = obj(v, path)
  const goals = int(o['goals'], `${path}.goals`)
  const assists = int(o['assists'], `${path}.assists`)
  const points = int(o['points'], `${path}.points`)
  if (points !== goals + assists) fail(`${path}.points`, 'is not goals + assists')
  return {
    name: str(o['name'], `${path}.name`),
    gp: int(o['gp'], `${path}.gp`),
    goals,
    assists,
    points,
  }
}

function parseMilestone(v: unknown, path: string): NightMilestone {
  const o = obj(v, path)
  const stat = o['stat']
  if (!NIGHT_MILESTONE_STATS.includes(stat as NightMilestoneStat))
    fail(`${path}.stat`, 'is invalid')
  return {
    name: str(o['name'], `${path}.name`),
    stat: stat as NightMilestoneStat,
    value: int(o['value'], `${path}.value`),
  }
}

export function parseDiscordNightCard(value: unknown): DiscordNightCard {
  const o = obj(value, 'root')
  const night = str(o['night'], 'night')
  if (!NIGHT_RE.test(night)) fail('night', 'is not YYYY-MM-DD')
  const soFar = o['soFar']
  if (typeof soFar !== 'boolean') fail('soFar', 'is not a boolean')
  const modeLabel = o['modeLabel']
  if (modeLabel !== null && typeof modeLabel !== 'string') fail('modeLabel', 'is not a string')
  const title = obj(o['title'], 'title')
  const lastGameEndedAt = str(o['lastGameEndedAt'], 'lastGameEndedAt')
  if (Number.isNaN(Date.parse(lastGameEndedAt))) fail('lastGameEndedAt', 'is not a date')
  const coversUntil = str(o['coversUntil'], 'coversUntil')
  if (Number.isNaN(Date.parse(coversUntil))) fail('coversUntil', 'is not a date')
  return {
    night,
    dayLabel: str(o['dayLabel'], 'dayLabel'),
    dateLabel: str(o['dateLabel'], 'dateLabel'),
    record: record(o['record'], 'record'),
    recordText: str(o['recordText'], 'recordText'),
    games: int(o['games'], 'games'),
    modeLabel,
    goals: pair(o['goals'], 'goals'),
    shots: pair(o['shots'], 'shots'),
    shutouts: int(o['shutouts'], 'shutouts'),
    results: arr(o['results'], 'results', 200).map((g, i) => parseGame(g, `results[${String(i)}]`)),
    scorers: arr(o['scorers'], 'scorers', NIGHT_MAX_SCORERS).map((p, i) =>
      parsePlayer(p, `scorers[${String(i)}]`),
    ),
    milestones: arr(o['milestones'], 'milestones', NIGHT_MAX_MILESTONES).map((m, i) =>
      parseMilestone(m, `milestones[${String(i)}]`),
    ),
    title: {
      name: str(title['name'], 'title.name'),
      record: record(title['record'], 'title.record'),
    },
    lastGameEndedAt,
    coversUntil,
    soFar,
  }
}
