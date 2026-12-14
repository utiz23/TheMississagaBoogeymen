import type { InsightClubGame, InsightPlayerGame } from '@eanhl/db/queries'

/**
 * Club insights on `/games`: pure rules. Rows in, at most 2 club, 2 hot and 2 cold lines out.
 * Nothing here reaches the database. Spec: `docs/superpowers/specs/2026-12-13-games-club-insights-design.md`.
 *
 * Hot and cold mean a player against his own season, not against the team. Every figure is
 * computed from the rows; a line only shows on a clear move.
 */

// ── Rule values (each is covered by a test) ─────────────────────────────────────────────────

/** Games in the window: a player's own last 10, or the club's last 10. */
export const INSIGHT_WINDOW = 10
/** Season games in the mode a player needs for a line. */
export const INSIGHT_MIN_GAMES = 10
/** The club needs this many games in the mode for club lines. */
export const CLUB_MIN_GAMES = 10
/** A player move needs |last10 - season| / season of at least this. */
export const PLAYER_RATIO = 0.4
/** ... and an absolute move per game of at least the stat's floor. */
export const PLAYER_FLOORS = {
  goals: 0.2,
  assists: 0.3,
  points: 0.4,
  shots: 1.0,
  hits: 1.5,
  takeawaysInt: 1.0,
  giveaways: 1.5,
} as const
/** Plus/minus has no ratio test: an absolute move per game of at least this. */
export const PLUS_MINUS_MIN_MOVE = 1.0
export const MAX_PLAYER_LINES_PER_GROUP = 2
export const MAX_CLUB_LINES = 2
/** Goals and assists show as "last 10" counts when both per-game values are under this. */
export const COUNT_FORM_BELOW = 1.0
export const CLUB_THRESHOLDS = {
  /** Win % move, in points. */
  winPct: 15,
  /** Goal share move, in points. */
  goalShare: 5,
  /** Shot share move, in points. */
  shotShare: 5,
  /** Power play % move, in points. */
  ppPct: 8,
  /** Power play chances the window needs. */
  ppMinChances: 10,
  /** Hits for per game: relative move (0.2 = 20%). */
  hitsRatio: 0.2,
} as const
/** Goal share fell this far (points) while shot share moved less than the same: "Outshooting, not outscoring". */
export const OUTSHOOT_SHOT_SHARE_HELD_BELOW = CLUB_THRESHOLDS.shotShare

/** Float guard for "at least" tests on computed means. */
const EPS = 1e-9

// ── Types ───────────────────────────────────────────────────────────────────────────────────

export type InsightMode = '6s' | '3s'
export type Tone = 'good' | 'bad' | 'neutral'
export type Direction = 'up' | 'down'

export interface InsightBar {
  /** The opponent of that game. */
  label: string
  value: number
  /** The game beat the season value in the good direction. */
  over: boolean
  /** Shown instead of the value when set (for example W / L / OTL). */
  text?: string
}

export interface InsightDetail {
  summary: string
  /** Oldest to newest. */
  bars: InsightBar[]
  seasonValue: number
  facts: { label: string; value: string }[]
}

export interface InsightLine {
  key: string
  group: 'club' | 'hot' | 'cold'
  headline: string
  metricLabel: string
  value: string
  direction: Direction
  tone: Tone
  seasonText: string
  detail: InsightDetail
}

export interface Insights {
  club: InsightLine[]
  hot: InsightLine[]
  cold: InsightLine[]
}

/** The page's mode filter to the insight mode. `dev` has no insights. */
export function insightModeOf(filter: string | null): InsightMode | null {
  if (filter === null || filter === '6s' || filter === 'finals') return '6s'
  if (filter === '3s') return '3s'
  return null
}

// ── Format ──────────────────────────────────────────────────────────────────────────────────

const fixed = (n: number, digits: number): string => {
  const s = n.toFixed(digits)
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s
}
const signed = (n: number, digits: number): string => {
  const s = fixed(n, digits)
  return n > 0 && !s.startsWith('-') && Number(s) !== 0 ? `+${s}` : s
}
const mean = (xs: readonly number[]): number =>
  xs.length === 0 ? 0 : xs.reduce((a, b) => a + b, 0) / xs.length
const sum = (xs: readonly number[]): number => xs.reduce((a, b) => a + b, 0)

// ── Players ─────────────────────────────────────────────────────────────────────────────────

type PlayerStat = keyof typeof PLAYER_FLOORS | 'plusMinus'

interface StatMeta {
  /** Label of the per-game form. */
  label: string
  /** Noun for the summary sentence ("hits", "shots"). */
  noun: string
  /** Up is bad for the club. */
  upIsBad: boolean
  pick: (g: InsightPlayerGame) => number
  up: (name: string) => string
  down: (name: string) => string
}

const PLAYER_STATS: Record<PlayerStat, StatMeta> = {
  goals: {
    label: 'Goals / game',
    noun: 'goals',
    upIsBad: false,
    pick: (g) => g.goals,
    up: (n) => `${n} found the net`,
    down: (n) => `${n}'s goals dried up`,
  },
  assists: {
    label: 'Assists / game',
    noun: 'assists',
    upIsBad: false,
    pick: (g) => g.assists,
    up: (n) => `${n} is setting people up`,
    down: (n) => `${n} stopped dishing`,
  },
  points: {
    label: 'Points / game',
    noun: 'points',
    upIsBad: false,
    pick: (g) => g.goals + g.assists,
    up: (n) => `${n} is stacking points`,
    down: (n) => `${n}'s points dried up`,
  },
  shots: {
    label: 'Shots / game',
    noun: 'shots',
    upIsBad: false,
    pick: (g) => g.shots,
    up: (n) => `${n} is firing from everywhere`,
    down: (n) => `${n} stopped shooting`,
  },
  hits: {
    label: 'Hits / game',
    noun: 'hits',
    upIsBad: false,
    pick: (g) => g.hits,
    up: (n) => `${n} is running people over`,
    down: (n) => `${n} stopped hitting`,
  },
  takeawaysInt: {
    label: 'Takeaways + INT / game',
    noun: 'takeaways and interceptions',
    upIsBad: false,
    pick: (g) => g.takeawaysInt,
    up: (n) => `${n} is picking pockets`,
    down: (n) => `${n} stopped taking the puck`,
  },
  giveaways: {
    label: 'Giveaways / game',
    noun: 'giveaways',
    upIsBad: true,
    pick: (g) => g.giveaways,
    up: (n) => `${n} is gifting the puck away`,
    down: (n) => `${n} is holding on to the puck`,
  },
  plusMinus: {
    label: 'Plus/minus / game',
    noun: 'plus/minus',
    upIsBad: false,
    pick: (g) => g.plusMinus,
    up: (n) => `${n} is on the right side of every goal`,
    down: (n) => `${n} is on the ice for too many goals against`,
  },
}

const PLAYER_STAT_ORDER: PlayerStat[] = [
  'goals',
  'assists',
  'points',
  'shots',
  'hits',
  'takeawaysInt',
  'giveaways',
  'plusMinus',
]

const byTime = (
  a: { playedAt: string; matchId: number },
  b: { playedAt: string; matchId: number },
) => (a.playedAt < b.playedAt ? -1 : a.playedAt > b.playedAt ? 1 : a.matchId - b.matchId)

interface PlayerCandidate {
  line: InsightLine
  strength: number
  name: string
}

function playerCandidate(
  name: string,
  playerId: number,
  stat: PlayerStat,
  games: readonly InsightPlayerGame[],
): PlayerCandidate | null {
  const meta = PLAYER_STATS[stat]
  const window = games.slice(-INSIGHT_WINDOW)
  const season = mean(games.map(meta.pick))
  const last = mean(window.map(meta.pick))
  const diff = last - season

  let strength: number
  if (stat === 'plusMinus') {
    if (Math.abs(diff) + EPS < PLUS_MINUS_MIN_MOVE) return null
    strength = Math.abs(diff) / PLUS_MINUS_MIN_MOVE
  } else {
    if (season <= 0) return null
    const ratio = Math.abs(diff) / season
    if (ratio + EPS < PLAYER_RATIO) return null
    if (Math.abs(diff) + EPS < PLAYER_FLOORS[stat]) return null
    strength = ratio
  }

  const direction: Direction = diff > 0 ? 'up' : 'down'
  const good = (direction === 'up') !== meta.upIsBad
  const tone: Tone = good ? 'good' : 'bad'

  const countForm =
    (stat === 'goals' || stat === 'assists') && last < COUNT_FORM_BELOW && season < COUNT_FORM_BELOW
  const isPm = stat === 'plusMinus'
  const fmt = (n: number) => (isPm ? signed(n, 1) : fixed(n, 1))
  const metricLabel = countForm ? `${stat === 'goals' ? 'Goals' : 'Assists'}, last 10` : meta.label
  const value = countForm ? String(sum(window.map(meta.pick))) : fmt(last)
  const seasonText = countForm ? `season ${fixed(season, 1)}/g` : `season ${fmt(season)}`
  const change = isPm ? signed(diff, 1) : `${signed((diff / season) * 100, 0)}%`

  const summary = countForm
    ? `${value} ${meta.noun} in the last ${window.length} games, against ${fixed(season, 1)} a game for the season.`
    : `${fmt(last)} ${meta.noun} a game over the last ${window.length}, against ${fmt(season)} for the season.`

  const bars: InsightBar[] = window.map((g) => {
    const v = meta.pick(g)
    return {
      label: g.opponentName,
      value: v,
      over: meta.upIsBad ? v < season : v > season,
    }
  })

  return {
    name,
    strength,
    line: {
      key: `player:${playerId}:${stat}`,
      group: good ? 'hot' : 'cold',
      headline: direction === 'up' ? meta.up(name) : meta.down(name),
      metricLabel,
      value,
      direction,
      tone,
      seasonText,
      detail: {
        summary,
        bars,
        seasonValue: season,
        facts: [
          { label: 'last 10', value: fmt(last) },
          { label: 'season', value: fmt(season) },
          { label: 'change', value: change },
          { label: 'season games', value: String(games.length) },
        ],
      },
    },
  }
}

function playerLines(players: readonly InsightPlayerGame[]): {
  hot: InsightLine[]
  cold: InsightLine[]
} {
  const byPlayer = new Map<number, InsightPlayerGame[]>()
  for (const g of players) {
    const list = byPlayer.get(g.playerId)
    if (list) list.push(g)
    else byPlayer.set(g.playerId, [g])
  }

  const best: PlayerCandidate[] = []
  for (const [playerId, list] of byPlayer) {
    if (list.length < INSIGHT_MIN_GAMES) continue
    const games = [...list].sort(byTime)
    const name = games[games.length - 1]?.name ?? String(playerId)
    // Plus/minus is a fallback (Lead 12-14, after the live preview): its |diff| scale beat the
    // ratio stats and hid the clearer moves (Stick's hits +85%, Erb's goals -80%).
    let top: PlayerCandidate | null = null
    let pm: PlayerCandidate | null = null
    for (const stat of PLAYER_STAT_ORDER) {
      const c = playerCandidate(name, playerId, stat, games)
      if (!c) continue
      if (stat === 'plusMinus') pm = c
      else if (!top || c.strength > top.strength + EPS) top = c
    }
    const chosen = top ?? pm
    if (chosen) best.push(chosen)
  }

  const isPm = (c: PlayerCandidate) => c.line.key.includes('plusMinus')
  const rank = (a: PlayerCandidate, b: PlayerCandidate) =>
    Number(isPm(a)) - Number(isPm(b)) ||
    b.strength - a.strength ||
    a.name.localeCompare(b.name) ||
    a.line.key.localeCompare(b.line.key)
  // At most one plus/minus line on the whole list, so two lines never read the same.
  let pmShown = false
  const pick = (group: 'hot' | 'cold') => {
    const out: InsightLine[] = []
    for (const c of best.filter((x) => x.line.group === group).sort(rank)) {
      if (out.length >= MAX_PLAYER_LINES_PER_GROUP) break
      if (isPm(c)) {
        if (pmShown) continue
        pmShown = true
      }
      out.push(c.line)
    }
    return out
  }
  return { hot: pick('hot'), cold: pick('cold') }
}

// ── Club ────────────────────────────────────────────────────────────────────────────────────

interface ClubMetric {
  key: string
  label: string
  /** Season and window value, plus the per-game bar value (null: no value that game). */
  of: (games: readonly InsightClubGame[]) => number | null
  /** Per game value for the bars. */
  perGame: (g: InsightClubGame) => number
  threshold: number
  /** `ratio`: relative move; otherwise a move in points. */
  ratio?: boolean
  /** Format the season/window value. */
  fmt: (n: number) => string
  /** The window needs this to be true to count. */
  eligible?: (window: readonly InsightClubGame[]) => boolean
  up: string
  down: string
}

const share = (num: number, other: number): number | null =>
  num + other > 0 ? (num / (num + other)) * 100 : null

const pct1 = (n: number) => `${fixed(n, 1)}%`

const CLUB_METRICS: ClubMetric[] = [
  {
    key: 'wins',
    label: 'Wins, last 10',
    of: (gs) =>
      gs.length ? (gs.filter((g) => g.result === 'WIN').length / gs.length) * 100 : null,
    perGame: (g) => (g.result === 'WIN' ? 100 : 0),
    threshold: CLUB_THRESHOLDS.winPct,
    fmt: (n) => `${fixed(n, 0)}%`,
    up: 'On a roll',
    down: 'Rough stretch',
  },
  {
    key: 'goalShare',
    label: 'Goal share',
    of: (gs) => share(sum(gs.map((g) => g.scoreFor)), sum(gs.map((g) => g.scoreAgainst))),
    perGame: (g) => share(g.scoreFor, g.scoreAgainst) ?? 50,
    threshold: CLUB_THRESHOLDS.goalShare,
    fmt: pct1,
    up: 'Finishing everything',
    down: 'Goals are drying up',
  },
  {
    key: 'shotShare',
    label: 'Shot share',
    of: (gs) => share(sum(gs.map((g) => g.shotsFor)), sum(gs.map((g) => g.shotsAgainst))),
    perGame: (g) => share(g.shotsFor, g.shotsAgainst) ?? 50,
    threshold: CLUB_THRESHOLDS.shotShare,
    fmt: pct1,
    up: 'Owning the shot clock',
    down: 'Getting outshot',
  },
  {
    key: 'powerPlay',
    label: 'Power play',
    of: (gs) => {
      const opp = sum(gs.map((g) => g.ppOpportunities))
      return opp > 0 ? (sum(gs.map((g) => g.ppGoals)) / opp) * 100 : null
    },
    perGame: (g) => (g.ppOpportunities > 0 ? (g.ppGoals / g.ppOpportunities) * 100 : 0),
    threshold: CLUB_THRESHOLDS.ppPct,
    fmt: pct1,
    eligible: (w) => sum(w.map((g) => g.ppOpportunities)) >= CLUB_THRESHOLDS.ppMinChances,
    up: 'Power play is clicking',
    down: 'Power play went cold',
  },
  {
    key: 'hits',
    label: 'Hits / game',
    of: (gs) => (gs.length ? mean(gs.map((g) => g.hitsFor)) : null),
    perGame: (g) => g.hitsFor,
    threshold: CLUB_THRESHOLDS.hitsRatio,
    ratio: true,
    fmt: (n) => fixed(n, 1),
    up: 'Hitting everything that moves',
    down: 'The hits dried up',
  },
]

function clubLines(club: readonly InsightClubGame[]): InsightLine[] {
  if (club.length < CLUB_MIN_GAMES) return []
  const games = [...club].sort(byTime)
  const window = games.slice(-INSIGHT_WINDOW)

  const moveOf = (m: ClubMetric) => {
    const s = m.of(games)
    const l = m.of(window)
    if (s === null || l === null) return null
    if (m.eligible && !m.eligible(window)) return null
    const diff = l - s
    const move = m.ratio ? (s > 0 ? Math.abs(diff) / s : 0) : Math.abs(diff)
    return { s, l, diff, move }
  }

  // Shot share move, for the "Outshooting, not outscoring" rule.
  const shotMove = moveOf(CLUB_METRICS.find((m) => m.key === 'shotShare') as ClubMetric)

  const found: { line: InsightLine; norm: number }[] = []
  for (const m of CLUB_METRICS) {
    const r = moveOf(m)
    if (!r || r.move + EPS < m.threshold) continue
    const direction: Direction = r.diff > 0 ? 'up' : 'down'
    const tone: Tone = direction === 'up' ? 'good' : 'bad'
    const wins = window.filter((g) => g.result === 'WIN').length
    const value = m.key === 'wins' ? String(wins) : m.fmt(r.l)
    let headline = direction === 'up' ? m.up : m.down
    if (
      m.key === 'goalShare' &&
      direction === 'down' &&
      shotMove &&
      Math.abs(shotMove.diff) < OUTSHOOT_SHOT_SHARE_HELD_BELOW
    ) {
      headline = 'Outshooting, not outscoring'
    }
    const changeText = m.ratio ? `${signed((r.diff / r.s) * 100, 0)}%` : `${signed(r.diff, 1)} pts`
    const summary =
      m.key === 'wins'
        ? `${wins} wins in the last ${window.length} games, against ${m.fmt(r.s)} for the season.`
        : `${m.label.replace(', last 10', '')}: ${m.fmt(r.l)} over the last ${window.length} games, against ${m.fmt(r.s)} for the season.`
    found.push({
      norm: r.move / m.threshold,
      line: {
        key: `club:${m.key}`,
        group: 'club',
        headline,
        metricLabel: m.label,
        value,
        direction,
        tone,
        seasonText: `season ${m.fmt(r.s)}`,
        detail: {
          summary,
          bars: window.map((g) => {
            const v = m.perGame(g)
            return {
              label: g.opponentName,
              value: Math.round(v * 10) / 10,
              over: v > r.s,
              ...(m.key === 'wins'
                ? { text: g.result === 'WIN' ? 'W' : g.result === 'OTL' ? 'OTL' : 'L' }
                : {}),
            }
          }),
          seasonValue: r.s,
          facts: [
            { label: 'last 10', value: m.key === 'wins' ? `${wins} W` : m.fmt(r.l) },
            { label: 'season', value: m.fmt(r.s) },
            { label: 'change', value: changeText },
            { label: 'season games', value: String(games.length) },
          ],
        },
      },
    })
  }
  return found
    .sort((a, b) => b.norm - a.norm || a.line.key.localeCompare(b.line.key))
    .slice(0, MAX_CLUB_LINES)
    .map((f) => f.line)
}

// ── Entry ───────────────────────────────────────────────────────────────────────────────────

export function buildInsights(input: {
  players: readonly InsightPlayerGame[]
  club: readonly InsightClubGame[]
}): Insights {
  const { hot, cold } = playerLines(input.players)
  return { club: clubLines(input.club), hot, cold }
}

// ── View model (what the component renders; pure so a test can read it) ────────────────────

export interface InsightBarView {
  label: string
  /** The text above the bar. */
  text: string
  /** Bar height, percent of the chart (never 0, so an empty bar stays visible). */
  heightPct: number
  over: boolean
}

export interface InsightRowView {
  key: string
  headline: string
  metricLabel: string
  /** The small key of a club tile: the metric and its window, for example "Wins · last 10". */
  tileKey: string
  value: string
  arrow: '↑' | '↓'
  tone: Tone
  seasonText: string
  summary: string
  bars: InsightBarView[]
  /** Position of the dashed season line, percent of the chart height. */
  seasonLinePct: number
  facts: { label: string; value: string }[]
}

export interface InsightGroupView {
  key: 'club' | 'hot' | 'cold'
  label: 'Club' | 'Hot' | 'Cold'
  rows: InsightRowView[]
}

const GROUPS = [
  { key: 'club', label: 'Club' },
  { key: 'hot', label: 'Hot' },
  { key: 'cold', label: 'Cold' },
] as const

/** Minimum bar height, percent. */
const MIN_BAR_PCT = 3

const round1 = (n: number): number => Math.round(n * 10) / 10

/** "Wins, last 10" gives "Wins · last 10"; a label without a window gets one. */
function tileKeyOf(metricLabel: string): string {
  return metricLabel.endsWith(', last 10')
    ? metricLabel.replace(/, last 10$/, ' · last 10')
    : `${metricLabel} · last 10`
}

function rowView(l: InsightLine): InsightRowView {
  const values = l.detail.bars.map((b) => b.value)
  const lo = Math.min(0, ...values)
  const hi = Math.max(l.detail.seasonValue, ...values)
  const range = hi - lo > 0 ? hi - lo : 1
  const pct = (v: number) => round1(((v - lo) / range) * 100)
  return {
    key: l.key,
    headline: l.headline,
    metricLabel: l.metricLabel,
    tileKey: tileKeyOf(l.metricLabel),
    value: l.value,
    arrow: l.direction === 'up' ? '↑' : '↓',
    tone: l.tone,
    seasonText: l.seasonText,
    summary: l.detail.summary,
    bars: l.detail.bars.map((b) => ({
      label: b.label,
      text: b.text ?? (Number.isInteger(b.value) ? String(b.value) : fixed(b.value, 1)),
      heightPct: Math.max(MIN_BAR_PCT, pct(b.value)),
      over: b.over,
    })),
    seasonLinePct: pct(l.detail.seasonValue),
    facts: l.detail.facts,
  }
}

/** The groups that have lines, in the order Club, Hot, Cold. Null when there is nothing to show. */
export function insightView(insights: Insights): InsightGroupView[] | null {
  const groups = GROUPS.map((g) => ({
    key: g.key,
    label: g.label,
    rows: insights[g.key].map(rowView),
  })).filter((g) => g.rows.length > 0)
  return groups.length > 0 ? groups : null
}

// ── Short text for the narrow views (the left rail and the folded bar) ───────────────────────
// Pure text helpers. They change no rule and no number: they only shorten what a line already says.

/** "Wins, last 10" gives "Wins"; "Hits / game" gives "Hits"; "Goal share" stays. */
export function shortLabelOf(metricLabel: string): string {
  return metricLabel.replace(/, last 10$/, '').replace(/ \/ game$/, '')
}

/** The small key of a rail tile: "Goal share · L10". */
export function railTileKey(metricLabel: string): string {
  return `${shortLabelOf(metricLabel)} · L10`
}

const RAIL_UNITS: Record<string, { count: string; perGame: string }> = {
  Goals: { count: 'G', perGame: 'G/g' },
  Assists: { count: 'A', perGame: 'A/g' },
  Points: { count: 'P', perGame: 'P/g' },
  Shots: { count: 'shots', perGame: 'shots/g' },
  Hits: { count: 'hits', perGame: 'hits/g' },
  'Takeaways + INT': { count: 'TK+INT', perGame: 'TK+INT/g' },
  Giveaways: { count: 'GV', perGame: 'GV/g' },
  'Plus/minus': { count: '+/-', perGame: '+/-' },
}

export interface RailMetric {
  value: string
  /** Short unit, for example "G", "hits/g", "+/-". Empty when the metric has none. */
  unit: string
  /** For example "season 0.3/g". */
  season: string
}

/** The short metric line of a Hot or Cold row in the rail: value, short unit, season. */
export function railMetric(l: {
  metricLabel: string
  value: string
  seasonText: string
}): RailMetric {
  const short = shortLabelOf(l.metricLabel)
  const perGame = l.metricLabel.endsWith(' / game')
  const units = RAIL_UNITS[short]
  const unit = units ? (perGame ? units.perGame : units.count) : ''
  return { value: l.value, unit, season: l.seasonText }
}

export interface InsightChips {
  /** The first club line: short label, value, arrow and tone. Null when there is no club line. */
  lead: { label: string; value: string; arrow: '↑' | '↓'; tone: Tone } | null
  hot: number
  cold: number
}

/** What the folded bar shows. Null when there are no lines at all. */
export function insightChips(insights: Insights): InsightChips | null {
  if (insights.club.length + insights.hot.length + insights.cold.length === 0) return null
  const first = insights.club[0]
  return {
    lead: first
      ? {
          label: shortLabelOf(first.metricLabel),
          value: first.value,
          arrow: first.direction === 'up' ? '↑' : '↓',
          tone: first.tone,
        }
      : null,
    hot: insights.hot.length,
    cold: insights.cold.length,
  }
}
