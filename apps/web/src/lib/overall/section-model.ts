// The display rules of the Overall section on the player page. It reads the stored profiles only:
// no skill number is worked out here (the worker does that; packages/db/src/skill/profile.ts).
// Types only from the queries module: it opens the database on import.
import type { TitleProfile } from '@eanhl/db/queries'
import type { FormStat, Ingredient, PointsRow } from '@eanhl/db/skill'

export const INGREDIENT_LABELS: Record<Ingredient, string> = {
  eaOffence: "EA's offence rating",
  goals: 'Goals',
  assists: 'Assists',
  shots: 'Shots',
  eaDefence: "EA's defence rating",
  takeaways: 'Takeaways',
  interceptions: 'Interceptions',
  blockedShots: 'Blocked shots',
  passesCompleted: 'Completed passes',
  passPct: 'Pass %',
  giveawaysPerPuckMinute: 'Fewer giveaways',
}

export const FORM_STAT_LABELS: Record<FormStat, string> = {
  goals: 'Goals',
  assists: 'Assists',
  shots: 'Shots',
  takeaways: 'Takeaways',
  interceptions: 'Interceptions',
  passesCompleted: 'Completed passes',
  passPct: 'Pass %',
  giveawaysPerPuckMinute: 'Giveaways per puck min',
}

export const LOWER_IS_BETTER: ReadonlySet<Ingredient | FormStat> = new Set<Ingredient | FormStat>([
  'giveawaysPerPuckMinute',
])

/** 'Steady' = the last games are within this share of the season. */
const STEADY = 0.08

const finite = (v: number | null | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v)

// ─── Ranking ────────────────────────────────────────────────────────────────────

/** The players with a main Overall: best first, ties by player id. */
export function rankedProfiles(profiles: readonly TitleProfile[]): TitleProfile[] {
  const overall = (p: TitleProfile) => p.detail.overall?.overall ?? 0
  return profiles
    .filter((p) => p.detail.overall !== null)
    .sort((a, b) => overall(b) - overall(a) || a.playerId - b.playerId)
}

/** The player one place above; for the top player the one below. null: no Compare tab. */
export function defaultCompareTarget(
  profiles: readonly TitleProfile[],
  playerId: number,
): number | null {
  const ranked = rankedProfiles(profiles)
  const i = ranked.findIndex((p) => p.playerId === playerId)
  if (i < 0) return null
  return ranked[i === 0 ? 1 : i - 1]?.playerId ?? null
}

function ordinal(n: number): string {
  const tens = n % 100
  const suffix = tens >= 11 && tens <= 13 ? 'TH' : (['TH', 'ST', 'ND', 'RD'][n % 10] ?? 'TH')
  return `${String(n)}${suffix}`
}

export function rankLabel(rank: number, profiles: readonly TitleProfile[]): string {
  const shared = profiles.filter((p) => p.detail.rank === rank).length > 1
  return shared ? `${ordinal(rank)} · SHARED` : ordinal(rank)
}

// ─── Numbers as shown ───────────────────────────────────────────────────────────

/** A score as a whole number, or '–'. */
export function wholeNumber(v: number | null | undefined): string {
  return finite(v) ? String(Math.round(v)) : '–'
}

/** A plain stat as shown. Pass % is stored as a share (0.73). */
export function formatStat(
  key: Ingredient | FormStat,
  v: number | null | undefined,
  digits: number,
): string {
  if (!finite(v)) return '–'
  return key === 'passPct' ? `${String(Math.round(v * 100))}%` : v.toFixed(digits)
}

export function signedPoints(v: number | null | undefined): string {
  if (!finite(v)) return '–'
  const s = v.toFixed(1)
  if (s === '0.0' || s === '-0.0') return '0.0'
  return v > 0 ? `+${s}` : s
}

/** The total line of a drop-down: "70 average +18 = 88", from the shown whole number. */
export function totalLine(value: number): { diff: string; total: string } {
  const diff = Math.round(value) - 70
  return { diff: diff < 0 ? String(diff) : `+${String(diff)}`, total: wholeNumber(value) }
}

/** Who leads, on the numbers as shown: 87 against 86.5 (shown 87) is a tie. */
export function leader(
  a: number | null,
  b: number | null,
  digits: number,
  lowerIsBetter: boolean,
): 'a' | 'b' | 'tie' | null {
  if (!finite(a) || !finite(b)) return null
  const x = Number(a.toFixed(digits))
  const y = Number(b.toFixed(digits))
  if (x === y) return 'tie'
  return x > y !== lowerIsBetter ? 'a' : 'b'
}

export function leadCount(rows: readonly ('a' | 'b' | 'tie' | null)[]): { a: number; b: number } {
  return { a: rows.filter((r) => r === 'a').length, b: rows.filter((r) => r === 'b').length }
}

/** The last games against the season. percent is null when the season value is 0. */
export function formChange(
  season: number | null,
  last: number | null,
  lowerIsBetter: boolean,
): { kind: 'better' | 'worse' | 'steady'; percent: number | null } | null {
  if (!finite(season) || !finite(last)) return null
  const diff = last - season
  const share = season === 0 ? null : Math.abs(diff / season)
  const percent = share === null ? null : Math.round(share * 100)
  if (diff === 0 || (share !== null && share <= STEADY)) return { kind: 'steady', percent }
  return { kind: diff > 0 !== lowerIsBetter ? 'better' : 'worse', percent }
}

/** The Overall against 10 counted games ago, in whole numbers. null: no arrow. */
export function arrowOf(nowOverall: number | null, arrowFrom: number | null): number | null {
  if (!finite(nowOverall) || !finite(arrowFrom)) return null
  const change = Math.round(nowOverall) - arrowFrom
  return change === 0 ? null : change
}

// ─── Drop-downs ─────────────────────────────────────────────────────────────────

/** Two players' points side by side. A row one player does not have is null. */
export function comparePointRows(
  a: readonly PointsRow[],
  b: readonly PointsRow[],
): { key: PointsRow['key']; a: number | null; b: number | null }[] {
  const keys = [...new Set([...a, ...b].map((r) => r.key))]
  const points = (rows: readonly PointsRow[], key: PointsRow['key']) =>
    rows.find((r) => r.key === key)?.points ?? null
  return keys.map((key) => ({ key, a: points(a, key), b: points(b, key) }))
}

// ─── Bars and the triangle ──────────────────────────────────────────────────────

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v))

/** A score's place on the 40 to 99 scale, 0 to 1. */
export function partShare(value: number): number {
  return (clamp(value, 40, 99) - 40) / 59
}

/** Breakdown bars: the longer of the player's and the average value ends below the right edge. */
export function breakdownShares(
  mine: number | null,
  average: number | null,
): { mine: number | null; average: number | null } {
  const top = 1.15 * Math.max(finite(mine) ? mine : 0, finite(average) ? average : 0)
  const share = (v: number | null) => (!finite(v) ? null : top > 0 ? clamp(v / top, 0, 1) : 0)
  return { mine: share(mine), average: share(average) }
}

/** Compare stat bars: the place in the team's range; the longer bar is the better value. */
export function teamBarShare(
  value: number | null,
  team: readonly (number | null)[],
  lowerIsBetter: boolean,
): number | null {
  if (!finite(value)) return null
  const all = team.filter(finite)
  const lo = Math.min(value, ...all)
  const hi = Math.max(value, ...all)
  if (hi === lo) return 0.95
  const up = (value - lo) / (hi - lo)
  return Math.round((0.1 + 0.85 * (lowerIsBetter ? 1 - up : up)) * 1000) / 1000
}

/**
 * The corners of the Offence (top), Defence (bottom left) and Possession (bottom right) shape in a
 * square of `size`: 40 at the centre, 99 at the corner.
 */
export function trianglePoints(
  values: readonly [number, number, number],
  size: number,
): [number, number][] {
  const cx = size / 2
  const cy = size * 0.56
  const radius = size * 0.4
  return [-90, 150, 30].map((degrees, i): [number, number] => {
    const r = radius * partShare(values[i] ?? 40)
    const angle = (degrees * Math.PI) / 180
    return [cx + r * Math.cos(angle), cy + r * Math.sin(angle)]
  })
}

// ─── Words ──────────────────────────────────────────────────────────────────────

const MONTHS = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ')

/** The stored dates are already America/Edmonton days ('YYYY-MM-DD'): no time zone here. */
function dayLabel(date: string): string {
  const [, month, day] = date.split('-').map(Number)
  return `${MONTHS[(month ?? 1) - 1] ?? ''} ${String(day ?? '')}`
}

export function dateRange(from: string, to: string): string {
  return from === to ? dayLabel(from) : `${dayLabel(from)} to ${dayLabel(to)}`
}

/** The one line the Form tab shows when the profile has no form. */
export function formNotice(games: number): string {
  return games < 40
    ? `${String(games)} counted games. Recent form starts at 40.`
    : 'Recent form is not available for these games.'
}
