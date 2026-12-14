import test from 'node:test'
import assert from 'node:assert/strict'
import type { InsightClubGame, InsightPlayerGame } from '@eanhl/db/queries'
import {
  buildInsights,
  CLUB_THRESHOLDS,
  COUNT_FORM_BELOW,
  INSIGHT_MIN_GAMES,
  INSIGHT_WINDOW,
  insightChips,
  insightModeOf,
  MAX_CLUB_LINES,
  MAX_PLAYER_LINES_PER_GROUP,
  PLAYER_FLOORS,
  PLAYER_RATIO,
  PLUS_MINUS_MIN_MOVE,
  railMetric,
  railTileKey,
  shortLabelOf,
  type InsightLine,
  type Insights,
} from './insights.ts'

// ── Fixtures ────────────────────────────────────────────────────────────────────────────────

type Stat = 'goals' | 'assists' | 'shots' | 'hits' | 'takeawaysInt' | 'giveaways' | 'plusMinus'

const at = (i: number) => new Date(Date.UTC(2026, 10, 1) + i * 3_600_000).toISOString()

/** Split `total` over `n` games as evenly as whole numbers allow. */
function spread(total: number, n: number): number[] {
  const base = Math.floor(total / n)
  const rest = total - base * n
  return Array.from({ length: n }, (_, i) => base + (i < rest ? 1 : 0))
}

/** One player: games with per-game values per stat; a missing stat is 0. */
function player(
  id: number,
  name: string,
  values: Partial<Record<Stat, number[]>>,
  n: number,
): InsightPlayerGame[] {
  return Array.from({ length: n }, (_, i) => ({
    playerId: id,
    name,
    matchId: id * 1000 + i,
    playedAt: at(i),
    opponentName: `Opp${i}`,
    goals: values.goals?.[i] ?? 0,
    assists: values.assists?.[i] ?? 0,
    shots: values.shots?.[i] ?? 0,
    hits: values.hits?.[i] ?? 0,
    takeawaysInt: values.takeawaysInt?.[i] ?? 0,
    giveaways: values.giveaways?.[i] ?? 0,
    plusMinus: values.plusMinus?.[i] ?? 0,
  }))
}

/** A stat with `prior` total over the first `n - 10` games and `win` total over the last 10. */
const series = (prior: number, win: number, n = 20): number[] => [
  ...spread(prior, n - INSIGHT_WINDOW),
  ...spread(win, INSIGHT_WINDOW),
]

const one = (id: number, name: string, stat: Stat, prior: number, win: number, n = 20) =>
  player(id, name, { [stat]: series(prior, win, n) }, n)

const lines = (g: InsightPlayerGame[]) => {
  const r = buildInsights({ players: g, club: [] })
  return [...r.hot, ...r.cold]
}

interface ClubOver extends Partial<InsightClubGame> {}
function club(n: number, over: (i: number) => ClubOver = () => ({})): InsightClubGame[] {
  return Array.from({ length: n }, (_, i) => ({
    matchId: 5000 + i,
    playedAt: at(i),
    opponentName: `Club${i}`,
    result: 'WIN' as const,
    scoreFor: 3,
    scoreAgainst: 3,
    shotsFor: 30,
    shotsAgainst: 30,
    hitsFor: 20,
    ppGoals: 0,
    ppOpportunities: 0,
    ...over(i),
  }))
}
const clubLines = (g: InsightClubGame[]) => buildInsights({ players: [], club: g }).club
const clubLine = (g: InsightClubGame[], label: string) =>
  clubLines(g).find((l) => l.metricLabel === label)

// ── Players: the rule values ────────────────────────────────────────────────────────────────

void test('rule values are the spec values', () => {
  assert.equal(INSIGHT_WINDOW, 10)
  assert.equal(INSIGHT_MIN_GAMES, 10)
  assert.equal(PLAYER_RATIO, 0.4)
  assert.deepEqual(PLAYER_FLOORS, {
    goals: 0.2,
    assists: 0.3,
    points: 0.4,
    shots: 1.0,
    hits: 1.5,
    takeawaysInt: 1.0,
    giveaways: 1.5,
  })
  assert.equal(PLUS_MINUS_MIN_MOVE, 1.0)
  assert.equal(MAX_PLAYER_LINES_PER_GROUP, 2)
  assert.equal(MAX_CLUB_LINES, 2)
  assert.equal(COUNT_FORM_BELOW, 1.0)
  assert.deepEqual(CLUB_THRESHOLDS, {
    winPct: 15,
    goalShare: 5,
    shotShare: 5,
    ppPct: 8,
    ppMinChances: 10,
    hitsRatio: 0.2,
  })
})

void test('hot: hits up 85% gives one hot line', () => {
  // 20 games at 3, then 10 at 7.4 on average.
  const g = player(1, 'Stick Menace', { hits: [...Array(20).fill(3), ...spread(74, 10)] }, 30)
  const r = buildInsights({ players: g, club: [] })
  assert.equal(r.cold.length, 0)
  const l = r.hot[0]
  assert.ok(l)
  assert.equal(l.group, 'hot')
  assert.equal(l.metricLabel, 'Hits / game')
  assert.equal(l.value, '7.4')
  assert.equal(l.direction, 'up')
  assert.equal(l.tone, 'good')
  assert.equal(l.seasonText, 'season 4.5')
  assert.equal(l.headline, 'Stick Menace is running people over')
})

void test('cold: goals dried up shows a last-10 count', () => {
  // 20 prior games with 14 goals, last 10 with 1: season 0.5 a game.
  const g2 = player(2, 'Henry', { goals: [...spread(14, 20), ...spread(1, 10)] }, 30)
  const l = lines(g2)[0]
  assert.ok(l)
  assert.equal(l.group, 'cold')
  assert.equal(l.metricLabel, 'Goals, last 10')
  assert.equal(l.value, '1')
  assert.equal(l.direction, 'down')
  assert.equal(l.tone, 'bad')
  assert.equal(l.seasonText, 'season 0.5/g')
})

void test('giveaways up is cold with the arrow up', () => {
  const l = lines(one(3, 'Joey', 'giveaways', 10, 40))[0]
  assert.ok(l)
  assert.equal(l.group, 'cold')
  assert.equal(l.direction, 'up')
  assert.equal(l.tone, 'bad')
})

void test('giveaways down is hot, and its bars are over when below the season value', () => {
  const l = lines(one(3, 'Joey', 'giveaways', 40, 10))[0]
  assert.ok(l)
  assert.equal(l.group, 'hot')
  assert.equal(l.direction, 'down')
  assert.equal(l.tone, 'good')
  assert.ok(l.detail.bars.every((b) => b.over))
})

void test('negative plus/minus goes cold: direction down, no ratio on a negative base', () => {
  // Prior 10 games total +6, last 10 total -16: season -0.5, last 10 -1.6.
  const g = player(4, 'Dman', { plusMinus: [...spread(6, 10), ...spread(-16, 10)] }, 20)
  const l = lines(g)[0]
  assert.ok(l)
  assert.equal(l.group, 'cold')
  assert.equal(l.direction, 'down')
  assert.equal(l.tone, 'bad')
  assert.equal(l.value, '-1.6')
  assert.equal(l.seasonText, 'season -0.5')
})

void test('positive plus/minus move is hot', () => {
  const l = lines(player(4, 'Dman', { plusMinus: series(0, 20) }, 20))[0]
  assert.ok(l)
  assert.equal(l.group, 'hot')
  assert.equal(l.value, '+2.0')
})

void test('plus/minus is a fallback: a clear ratio-stat move wins over a bigger plus/minus move', () => {
  // Stick case (live 12-14): hits 4.0 -> 7.4 (+85%) and plus/minus +0.8 -> -1.1. Hits must win.
  const g = player(
    3,
    'Stick',
    { hits: series(120, 74, 40), plusMinus: [...spread(24, 30), ...spread(-11, 10)] },
    40,
  )
  const ls = lines(g)
  assert.equal(ls.length, 1)
  assert.equal(ls[0]?.metricLabel, 'Hits / game')
  assert.equal(ls[0]?.group, 'hot')
})

void test('at most one plus/minus line on the whole list', () => {
  const pmOnly = (id: number, name: string) =>
    player(id, name, { plusMinus: [...spread(10, 10), ...spread(-20, 10)] }, 20)
  const r = buildInsights({ players: [...pmOnly(4, 'A'), ...pmOnly(5, 'B')], club: [] })
  const pm = [...r.hot, ...r.cold].filter((l) => l.key.endsWith(':plusMinus'))
  assert.equal(pm.length, 1)
})

// ── Players: thresholds, each at the line and just under it ─────────────────────────────────

// For a stat with `n = 20` games, the move is (win - prior) / 20 a game.
const FLOOR_CASES: { stat: Stat; pass: [number, number]; fail: [number, number] }[] = [
  { stat: 'goals', pass: [2, 6], fail: [1, 4] },
  { stat: 'assists', pass: [3, 9], fail: [2, 7] },
  { stat: 'shots', pass: [10, 30], fail: [10, 28] },
  { stat: 'hits', pass: [10, 40], fail: [10, 38] },
  { stat: 'takeawaysInt', pass: [10, 30], fail: [10, 28] },
  { stat: 'giveaways', pass: [10, 40], fail: [10, 38] },
  { stat: 'plusMinus', pass: [0, 20], fail: [0, 18] },
]

for (const c of FLOOR_CASES) {
  void test(`floor: ${c.stat} passes at the floor and fails just under it`, () => {
    assert.equal(lines(one(1, 'P', c.stat, c.pass[0], c.pass[1])).length, 1, 'at the floor')
    assert.equal(lines(one(1, 'P', c.stat, c.fail[0], c.fail[1])).length, 0, 'under the floor')
  })
}

void test('floor: points (goals + assists) pass at 0.4 while each part fails its own floor', () => {
  const mk = (gp: number, gw: number, ap: number, aw: number) =>
    player(1, 'P', { goals: series(gp, gw), assists: series(ap, aw) }, 20)
  // goals 0.15 and assists 0.25 are each under their floors; together 0.4.
  const pass = lines(mk(1, 4, 2, 7))
  assert.equal(pass.length, 1)
  assert.equal(pass[0]?.metricLabel, 'Points / game')
  // 0.15 + 0.2 = 0.35 < 0.4.
  assert.equal(lines(mk(1, 4, 2, 6)).length, 0)
})

void test('ratio: exactly 40% passes, just under fails (hits, move far above the floor)', () => {
  assert.equal(lines(one(1, 'P', 'hits', 30, 70)).length, 1)
  assert.equal(lines(one(1, 'P', 'hits', 30, 68)).length, 0)
})

void test('below 40% no line: hits 4.0 to 5.2 (+30%)', () => {
  // 10 prior games at 3.2... season 4.0 needs window 5.2 over 20 games: prior 2.8.
  assert.equal(lines(one(1, 'P', 'hits', 28, 52)).length, 0)
})

void test('below floor no line: goals 0.10 to 0.15 is +50% but only 0.05', () => {
  assert.equal(lines(one(1, 'P', 'goals', 1, 2, 20)).length, 0)
})

void test('exactly 10 games: window and season are the same games, no line', () => {
  assert.equal(lines(player(1, 'P', { hits: [0, 0, 0, 0, 0, 10, 10, 10, 10, 10] }, 10)).length, 0)
})

void test('9 games: under the minimum, no line', () => {
  assert.equal(lines(player(1, 'P', { hits: [0, 0, 0, 0, 20, 20, 20, 20, 20] }, 9)).length, 0)
})

void test('season 0 never passes the ratio test and does not throw', () => {
  assert.equal(lines(one(1, 'D', 'goals', 0, 1)).length, 0)
})

void test('one line per player, the strongest move', () => {
  const g = player(1, 'Two Moves', { hits: series(30, 70), shots: series(30, 50) }, 20)
  const l = lines(g)
  assert.equal(l.length, 1)
  assert.equal(l[0]?.metricLabel, 'Hits / game')
})

void test('caps at 2 hot and 2 cold, strongest first', () => {
  const players = [
    ...one(1, 'A', 'hits', 30, 70),
    ...one(2, 'B', 'hits', 30, 90),
    ...one(3, 'C', 'hits', 30, 80),
    ...one(4, 'D', 'hits', 70, 30),
    ...one(5, 'E', 'hits', 90, 20),
    ...one(6, 'F', 'hits', 80, 25),
  ]
  const r = buildInsights({ players, club: [] })
  assert.equal(r.hot.length, 2)
  assert.equal(r.cold.length, 2)
  assert.deepEqual(
    r.hot.map((l) => l.headline.split(' ')[0]),
    ['B', 'C'],
  )
  assert.deepEqual(
    r.cold.map((l) => l.headline.split(' ')[0]),
    ['E', 'F'],
  )
})

void test('detail bars: 10 games, oldest first, opponent labels, over when above the season', () => {
  const g = player(1, 'Stick', { hits: [...Array(20).fill(3), ...spread(74, 10)] }, 30)
  const l = lines(g)[0]
  assert.ok(l)
  assert.equal(l.detail.bars.length, 10)
  assert.equal(l.detail.bars[0]?.label, 'Opp20')
  assert.equal(l.detail.bars[9]?.label, 'Opp29')
  assert.ok(l.detail.bars.every((b) => b.over === b.value > l.detail.seasonValue))
  assert.ok(l.detail.facts.some((f) => f.label === 'season games' && f.value === '30'))
})

void test('rows given out of order are read oldest first', () => {
  const g = one(1, 'P', 'hits', 30, 70)
  assert.equal(lines([...g].reverse()).length, 1)
})

// ── Club ────────────────────────────────────────────────────────────────────────────────────

void test('club rough stretch: 4 wins in the last 10 against 62% for the season', () => {
  // 50 games: 40 prior with 27 wins, last 10 with 4: season 31 / 50 = 62%.
  const wins = [...spread(27, 40).map((x) => x === 1), ...spread(4, 10).map((x) => x === 1)]
  const g = club(50, (i) => ({ result: wins[i] ? 'WIN' : 'LOSS' }))
  const l = clubLine(g, 'Wins, last 10')
  assert.ok(l)
  assert.equal(l.value, '4')
  assert.equal(l.seasonText, 'season 62%')
  assert.equal(l.tone, 'bad')
  assert.equal(l.direction, 'down')
  assert.equal(l.headline, 'Rough stretch')
  assert.equal(l.detail.bars.length, 10)
  assert.equal(l.detail.bars[0]?.text === 'W' || l.detail.bars[0]?.text === 'L', true)
})

void test('club outshooting, not outscoring: goal share fell, shot share held', () => {
  // Window goals 4-6 (40%), prior 7-3 (70%); shots 30-30 all the time.
  const g = club(50, (i) =>
    i >= 40 ? { scoreFor: 4, scoreAgainst: 6 } : { scoreFor: 7, scoreAgainst: 3 },
  )
  const l = clubLine(g, 'Goal share')
  assert.ok(l)
  assert.equal(l.headline, 'Outshooting, not outscoring')
  assert.equal(l.direction, 'down')
  assert.equal(clubLine(g, 'Shot share'), undefined)
})

void test('club goal share fell and shot share fell too: plain headline', () => {
  const g = club(50, (i) =>
    i >= 40
      ? { scoreFor: 4, scoreAgainst: 6, shotsFor: 20, shotsAgainst: 40 }
      : { scoreFor: 7, scoreAgainst: 3 },
  )
  assert.equal(clubLine(g, 'Goal share')?.headline, 'Goals are drying up')
})

// Window and prior of 10 games each, only one metric moves.
const split = (win: ClubOver, prior: ClubOver) => club(20, (i) => (i >= 10 ? win : prior))

void test('club win %: a 15 point move passes, 14 points does not', () => {
  const wins =
    (n: number) =>
    (i: number): ClubOver => ({ result: i < n ? 'WIN' : 'LOSS' })
  // prior 2 wins in 10 and window 5 wins in 10: season 35%, window 50%, move 15.
  const mk = (priorWins: number, winWins: number) =>
    club(20, (i) => (i >= 10 ? wins(winWins)(i - 10) : wins(priorWins)(i)))
  assert.ok(clubLine(mk(2, 5), 'Wins, last 10'))
  assert.equal(clubLine(mk(3, 5), 'Wins, last 10'), undefined)
})

void test('club goal share and shot share: 5 points passes, just under does not', () => {
  const gs = (a: number, b: number, c: number, d: number) =>
    split({ scoreFor: a, scoreAgainst: b }, { scoreFor: c, scoreAgainst: d })
  assert.ok(clubLine(gs(60, 40, 50, 50), 'Goal share'))
  assert.equal(clubLine(gs(59, 41, 50, 50), 'Goal share'), undefined)
  const ss = (a: number, b: number, c: number, d: number) =>
    split({ shotsFor: a, shotsAgainst: b }, { shotsFor: c, shotsAgainst: d })
  assert.ok(clubLine(ss(60, 40, 50, 50), 'Shot share'))
  assert.equal(clubLine(ss(59, 41, 50, 50), 'Shot share'), undefined)
})

void test('club power play: 8 points passes, 7 does not; needs 10 chances', () => {
  // prior 10 games with 4 chances each (16 goals = 40%), window 10 games with 1 chance each.
  const pp = (winGoals: number, winChancesPerGame: number, priorGoals: number) =>
    club(20, (i) => {
      if (i >= 10) {
        return {
          ppOpportunities: winChancesPerGame,
          ppGoals: i - 10 < winGoals ? 1 : 0,
        }
      }
      return { ppOpportunities: 4, ppGoals: priorGoals > 0 && i < priorGoals ? 2 : 0 }
    })
  // window 5/10 = 50%; prior 16/40 = 40% (8 games x 2 goals), season 21/50 = 42%: move 8.
  assert.ok(clubLine(pp(5, 1, 8), 'Power play'))
  // window 5/10 = 50%; prior 18/40 = 45% (9 x 2), season 23/50 = 46%: move 4, no line.
  assert.equal(clubLine(pp(5, 1, 9), 'Power play'), undefined)
  // a big move with only 9 chances in the window: none.
  const few = club(20, (i) =>
    i >= 10
      ? { ppOpportunities: i === 10 ? 0 : 1, ppGoals: i === 10 ? 0 : 1 }
      : { ppOpportunities: 4, ppGoals: 0 },
  )
  assert.equal(clubLine(few, 'Power play'), undefined)
})

void test('club hits: 20% passes, just under does not', () => {
  assert.ok(clubLine(split({ hitsFor: 12 }, { hitsFor: 8 }), 'Hits / game'))
  assert.equal(clubLine(split({ hitsFor: 11.8 }, { hitsFor: 8.2 }), 'Hits / game'), undefined)
})

void test('club caps at 2 lines, biggest normalized move first', () => {
  // Goal share +30 points (6x), shot share +20 (4x), hits +100% (5x).
  const g = split(
    { scoreFor: 8, scoreAgainst: 2, shotsFor: 40, shotsAgainst: 10, hitsFor: 40 },
    { scoreFor: 2, scoreAgainst: 8, shotsFor: 10, shotsAgainst: 40, hitsFor: 0 },
  )
  const l = clubLines(g)
  assert.equal(l.length, 2)
  assert.ok(l.every((x) => x.group === 'club'))
})

void test('fewer than 10 club games: no club lines', () => {
  assert.equal(clubLines(club(9, (i) => ({ hitsFor: i * 10 }))).length, 0)
})

void test('exactly 10 club games: window is the season, no move', () => {
  assert.equal(clubLines(club(10, (i) => ({ hitsFor: i * 10 }))).length, 0)
})

void test('a game with 0 goals on both sides does not break the shares', () => {
  const g = club(20, () => ({ scoreFor: 0, scoreAgainst: 0, shotsFor: 0, shotsAgainst: 0 }))
  assert.equal(clubLines(g).length, 0)
})

// ── Mode ────────────────────────────────────────────────────────────────────────────────────

void test('insightModeOf maps the page filter', () => {
  assert.equal(insightModeOf(null), '6s')
  assert.equal(insightModeOf('6s'), '6s')
  assert.equal(insightModeOf('finals'), '6s')
  assert.equal(insightModeOf('3s'), '3s')
  assert.equal(insightModeOf('dev'), null)
})

// ── Short text for the rail and the folded bar ───────────────────────────────────────────────

const sample = (over: Partial<InsightLine> & Pick<InsightLine, 'key' | 'group'>): InsightLine => ({
  headline: 'x',
  metricLabel: 'Goal share',
  value: '48.3%',
  direction: 'down',
  tone: 'bad',
  seasonText: 'season 58.4%',
  detail: { summary: '', bars: [], seasonValue: 0, facts: [] },
  ...over,
})

void test('short label drops the window and the per-game suffix', () => {
  assert.equal(shortLabelOf('Wins, last 10'), 'Wins')
  assert.equal(shortLabelOf('Goals, last 10'), 'Goals')
  assert.equal(shortLabelOf('Hits / game'), 'Hits')
  assert.equal(shortLabelOf('Takeaways + INT / game'), 'Takeaways + INT')
  assert.equal(shortLabelOf('Goal share'), 'Goal share')
})

void test('rail tile key is the short label and L10', () => {
  assert.equal(railTileKey('Goal share'), 'Goal share · L10')
  assert.equal(railTileKey('Wins, last 10'), 'Wins · L10')
})

void test('rail metric: value, short unit, season', () => {
  assert.deepEqual(
    railMetric({ metricLabel: 'Goals, last 10', value: '6', seasonText: 'season 0.3/g' }),
    { value: '6', unit: 'G', season: 'season 0.3/g' },
  )
  assert.deepEqual(
    railMetric({ metricLabel: 'Hits / game', value: '7.4', seasonText: 'season 4.0' }),
    { value: '7.4', unit: 'hits/g', season: 'season 4.0' },
  )
  assert.equal(
    railMetric({ metricLabel: 'Plus/minus / game', value: '+1.5', seasonText: 'season +0.2' }).unit,
    '+/-',
  )
  assert.equal(
    railMetric({ metricLabel: 'Takeaways + INT / game', value: '3.1', seasonText: 'season 2.0' })
      .unit,
    'TK+INT/g',
  )
  // An unknown label has no unit, not a wrong one.
  assert.equal(railMetric({ metricLabel: 'Odd', value: '1', seasonText: 's' }).unit, '')
})

void test('chips: the first club line leads, then hot and cold counts', () => {
  const ins: Insights = {
    club: [
      sample({ key: 'a', group: 'club' }),
      sample({ key: 'b', group: 'club', metricLabel: 'Wins, last 10', value: '4' }),
    ],
    hot: [sample({ key: 'h1', group: 'hot' }), sample({ key: 'h2', group: 'hot' })],
    cold: [sample({ key: 'c1', group: 'cold' })],
  }
  assert.deepEqual(insightChips(ins), {
    lead: { label: 'Goal share', value: '48.3%', arrow: '↓', tone: 'bad' },
    hot: 2,
    cold: 1,
  })
})

void test('chips: zero counts stay zero (the bar leaves them out); no club line means no lead', () => {
  const c = insightChips({
    club: [],
    hot: [sample({ key: 'h', group: 'hot', direction: 'up', tone: 'good' })],
    cold: [],
  })
  assert.equal(c?.lead, null)
  assert.equal(c?.hot, 1)
  assert.equal(c?.cold, 0)
})

void test('chips: nothing at all gives null', () => {
  assert.equal(insightChips({ club: [], hot: [], cold: [] }), null)
})
