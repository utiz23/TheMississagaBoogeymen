import test from 'node:test'
import assert from 'node:assert/strict'
import {
  emptyPlayerExtras,
  parseNewsFactsResponse,
  type NewsFacts,
  type NewsGameFacts,
  type NewsPlayerLine,
} from '@eanhl/db/news'
import { MAX_TOP_FACTS, rankFacts, runningKey, scoreText } from './rank-facts.ts'

const line = (
  over: Partial<NewsPlayerLine> & Pick<NewsPlayerLine, 'playerId' | 'name'>,
): NewsPlayerLine => {
  const goals = over.goals ?? 0
  const assists = over.assists ?? 0
  return {
    position: 'F',
    isGoalie: false,
    shots: 3,
    hits: 1,
    pim: 0,
    saves: null,
    goalsAgainst: null,
    savePct: null,
    star: null,
    ...emptyPlayerExtras(),
    ...over,
    goals,
    assists,
    points: goals + assists,
  }
}

const normFor = (
  goals: number,
  labels: Partial<
    Record<
      'goals' | 'assists' | 'points' | 'shots' | 'hits',
      'typical' | 'big for him' | 'quiet for him'
    >
  >,
) => ({
  games: 20,
  perGame: { goals, assists: 0.6, points: goals + 0.6, shots: 3.1, hits: 1.5 },
  last10: { goals, assists: 0.6, points: goals + 0.6 },
  labels: {
    goals: 'typical',
    assists: 'typical',
    points: 'typical',
    shots: 'typical',
    hits: 'typical',
    ...labels,
  } as const,
})

const game = (over: Partial<NewsGameFacts> = {}): NewsGameFacts => ({
  matchId: 501,
  night: '2026-05-08',
  playedAt: '2026-05-09T02:00:00.000Z',
  gameTitleName: 'NHL 26',
  gameMode: '6s',
  result: 'WIN',
  overtime: false,
  scoreFor: 4,
  scoreAgainst: 2,
  opponentName: 'Shake N Bake',
  team: {
    shotsFor: 25,
    shotsAgainst: 18,
    hitsFor: 12,
    hitsAgainst: 15,
    ppGoals: 1,
    ppOpportunities: 3,
    passPct: 75.5,
    timeOnAttackSeconds: 600,
  },
  endedEarly: false,
  labels: null,
  patterns: [],
  periods: null,
  players: [],
  aiGoalieInNet: false,
  aiGoalie: null,
  guestCount: 0,
  context: {
    result: 'normal',
    streakBefore: { kind: 'W', count: 1 },
    streakAfter: { kind: 'W', count: 2 },
    last10: { wins: 6, losses: 3, otl: 1 },
    margin: 'comfortable',
    surprise: 'expected',
    night: [],
  },
  teamNotes: [],
  headToHead: null,
  newRecords: [],
  chemistry: [],
  unnamedTeammates: 0,
  unnamedGoals: 0,
  unnamedAssists: 0,
  goals: null,
  clockMeaning: null,
  ...over,
})

const sheet = (games: NewsGameFacts[], over: Partial<NewsFacts> = {}): NewsFacts => ({
  kind: 'game',
  key: '2026-05-08',
  gameTitleName: 'NHL 26',
  games,
  nightTotals: {
    goalsFor: 0,
    goalsAgainst: 0,
    shotsFor: 0,
    shotsAgainst: 0,
    wins: 0,
    losses: 0,
    otl: 0,
  },
  record: { wins: 10, losses: 5, otl: 1 },
  streak: { kind: 'W', count: 2 },
  unlocks: [],
  milestones: [],
  recentNights: [],
  people: [],
  history: [],
  weekPlayers: [],
  aiGoalieWeek: [],
  lore: [],
  norms: { '3s': null, '6s': null },
  records: [],
  threads: [],
  stances: [],
  scorecards: [],
  topFacts: [],
  ...over,
})

void test('scoreText: winner first, overtime named', () => {
  assert.equal(scoreText(game()), '4-2 win over Shake N Bake')
  assert.equal(
    scoreText(game({ result: 'LOSS', scoreFor: 2, scoreAgainst: 6 })),
    '6-2 loss to Shake N Bake',
  )
  assert.equal(
    scoreText(game({ result: 'OTL', overtime: true, scoreFor: 3, scoreAgainst: 4 })),
    '4-3 overtime loss to Shake N Bake',
  )
})

void test('rankFacts: an 11-2 blowout ranks first, ahead of a big night for a player', () => {
  const g = game({
    scoreFor: 11,
    scoreAgainst: 2,
    context: { ...game().context!, margin: 'blowout' },
    teamNotes: ['biggest 6s win of the season: 11-2', 'most goals in a 6s game this season: 11'],
    players: [
      line({
        playerId: 2,
        name: 'Raz',
        goals: 2,
        assists: 1,
        norm: normFor(0.5, { goals: 'big for him' }),
      }),
    ],
  })
  const top = rankFacts(sheet([g]))
  assert.deepEqual(
    top.slice(0, 3).map((f) => [f.text, f.weight]),
    [
      ['Blowout: 11-2 win over Shake N Bake', 67],
      ['Team: biggest 6s win of the season: 11-2', 50],
      ['Raz: 2 goals vs Shake N Bake — big for him (6s avg as F 0.5 over 20 games)', 40],
    ],
  )
  assert.equal(top[2]!.subject, 'Raz')
  assert.equal(top[0]!.subject, null)
})

void test('rankFacts: a new club record ranks first, with the old record from the sheet', () => {
  const g = game({
    context: {
      ...game().context!,
      result: 'blip',
      streakBefore: { kind: 'W', count: 7 },
      streakAfter: { kind: 'L', count: 1 },
    },
    result: 'LOSS',
    scoreFor: 3,
    scoreAgainst: 5,
    newRecords: [{ stat: 'goals', name: 'Raz', value: 62 }],
    players: [
      line({ playerId: 2, name: 'Raz', goals: 3, firsts: ['first hat trick of the season'] }),
    ],
  })
  const top = rankFacts(
    sheet([g], {
      records: [
        {
          stat: 'goals',
          holder: 'Old Sniper',
          holderPressLevel: 'full',
          value: 61,
          title: 'NHL 24',
        },
      ],
    }),
  )
  assert.deepEqual(top[0], {
    id: 'g501:record:goals:Raz',
    text: 'New club record: Raz, 62 goals this season (the record was 61 by Old Sniper, NHL 24)',
    weight: 100,
    subject: 'Raz',
  })
  assert.equal(
    top[1]!.text,
    'Result: blip — 5-3 loss to Shake N Bake, the first loss after 7 straight wins',
  )
  // A player without a norm: a hat trick is a fact on its own.
  assert.ok(
    top.some((f) => f.text === 'Raz: hat trick (3 goals) vs Shake N Bake' && f.weight === 45),
  )
})

void test('rankFacts: player labels, bests, streaks, debuts, threads, chemistry; nothing typical; sorted by weight', () => {
  const p = line({
    playerId: 3,
    name: 'Erb',
    assists: 2,
    shots: 0,
    norm: normFor(0.4, { assists: 'big for him', shots: 'quiet for him' }),
    bests: ['career high assists'],
    streaks: [{ kind: 'noGoal', games: 9, status: 'extended' }],
    approaching: [{ stat: 'assists', value: 50, remaining: 1 }],
    debut: 'title',
    returnAfterDays: 41,
  })
  const g = game({
    players: [p],
    chemistry: [{ pair: ['Erb', 'Raz'], games: 16, wins: 12, losses: 3, otl: 1 }],
    patterns: ['the Boogeymen were out-hit as usual'],
  })
  const facts = rankFacts(
    sheet([g], {
      threads: [
        {
          key: 'player-slump:3@2026-04-20',
          kind: 'player-slump',
          subject: 'Erb',
          since: '2026-04-20',
          status: 'open',
          summary: 'Erb: no goal in 9 games',
        },
      ],
      milestones: [{ playerId: 3, name: 'Erb', stat: 'points', value: 100 }],
    }),
  )
  const texts = facts.map((f) => f.text)
  for (const t of [
    'Erb: reached 100 points this title',
    'Erb: career high assists (2) vs Shake N Bake',
    'Erb: 2 assists vs Shake N Bake — big for him (6s avg as F 0.6 over 20 games)',
    'Erb: back after 41 days',
    'Thread (open): Erb: no goal in 9 games',
    'Erb: no goal in 9 games',
    'Erb: 1 assist from 50 this title',
    'Erb: first game of NHL 26',
    'Erb and Raz together: 12-3-1 in 16 games',
    'Erb: 0 shots vs Shake N Bake — quiet for him (6s avg as F 3.1 over 20 games)',
    'Pattern: the Boogeymen were out-hit as usual',
  ]) {
    assert.ok(texts.includes(t), t)
  }
  assert.equal(texts[0], 'Erb: reached 100 points this title')
  assert.ok(facts.every((f, i) => i === 0 || facts[i - 1]!.weight >= f.weight))
  assert.ok(!texts.some((t) => t.includes('typical')))
})

void test('rankFacts: texts use only numbers on the sheet; the ranked sheet passes the contract', () => {
  const g = game({
    scoreFor: 6,
    scoreAgainst: 0,
    context: {
      ...game().context!,
      result: 'turnaround',
      streakBefore: { kind: 'L', count: 4 },
      surprise: 'upset',
      night: ['swept the night'],
    },
    headToHead: {
      wins: 1,
      losses: 2,
      otl: 0,
      lastMeeting: { result: 'LOSS', scoreFor: 1, scoreAgainst: 5, night: '2026-04-30' },
    },
    aiGoalie: {
      name: 'Matteo Lehmann',
      saves: 20,
      shotsAgainst: 20,
      goalsAgainst: 0,
      savePct: 100,
      label: 'steal',
    },
  })
  const f = sheet([g])
  const ranked = { ...f, topFacts: rankFacts(f) }
  const texts = ranked.topFacts.map((x) => x.text)
  assert.ok(
    texts.includes('Result: turnaround — 6-0 win over Shake N Bake, a win after 4 straight losses'),
  )
  assert.ok(texts.includes('Shutout: 6-0 win over Shake N Bake'))
  assert.ok(
    texts.includes(
      'Rematch with Shake N Bake: 1-2-0 before this game; last meeting a 5-1 loss on 2026-04-30',
    ),
  )
  assert.ok(texts.includes('Matteo Lehmann (AI goalie): 20 saves on 20 shots, 100% — a steal'))
  assert.ok(texts.includes('Night: swept the night'))
  const parsed = parseNewsFactsResponse({ facts: ranked, forbiddenNames: [] })
  assert.deepEqual(parsed.facts.topFacts, ranked.topFacts)
})

void test('rankFacts: on a night sheet a running fact keeps only its latest state; at most 25 facts; readable team stat names (C2 fix B)', () => {
  const streak = (matchId: number, games: number) =>
    game({
      matchId,
      players: [
        line({
          playerId: 3,
          name: 'Erb',
          assists: 1,
          streaks: [{ kind: 'points', games, status: 'extended' }],
        }),
      ],
      context: { ...game().context!, night: [`${games === 19 ? '4th' : '3rd'} win of the night`] },
    })
  const night = rankFacts(
    sheet([streak(1, 16), streak(2, 17), streak(3, 18), streak(4, 19)], { kind: 'night' }),
  )
  const texts = night.map((f) => f.text)
  assert.deepEqual(
    texts.filter((t) => t.includes('straight games')),
    ['Erb: points in 19 straight games'],
  )
  assert.deepEqual(
    texts.filter((t) => t.startsWith('Night:')),
    ['Night: 4th win of the night'],
  )
  assert.equal(runningKey('g7:p3:streak:points:ended'), 'p3:streak:points')
  assert.equal(runningKey('g7:p3:big:goals'), null)
  // Per-game events stay: two big nights by one player both count.
  const big = (matchId: number, goals: number) =>
    game({
      matchId,
      players: [
        line({ playerId: 2, name: 'Raz', goals, norm: normFor(0.5, { goals: 'big for him' }) }),
      ],
    })
  assert.equal(
    rankFacts(sheet([big(1, 2), big(2, 3)], { kind: 'night' })).filter((f) => f.subject === 'Raz')
      .length,
    2,
  )
  // The cap.
  const many = Array.from({ length: 30 }, (_, i) =>
    game({ matchId: 100 + i, teamNotes: [`note ${String(i)}`] }),
  )
  assert.equal(rankFacts(sheet(many, { kind: 'week' })).length, MAX_TOP_FACTS)
  // Team stat names.
  const labelled = game({
    labels: {
      hitsFor: 'unusually high',
      hitsAgainst: null,
      shotsFor: 'typical',
      shotsAgainst: null,
      timeOnAttack: 'unusually low',
      passPct: 'unusually high',
    },
  })
  const t = rankFacts(sheet([labelled])).map((f) => f.text)
  assert.ok(t.includes('Team hits 12: unusually high'))
  assert.ok(t.includes('Team time on attack 600 s: unusually low'))
  assert.ok(t.includes('Team pass completion 75.5%: unusually high'))
})

void test('rankFacts: negative facts about a Go easy member weigh half; positive ones do not change (C2 fix M12)', () => {
  const p = line({
    playerId: 3,
    name: 'Erb',
    assists: 2,
    streaks: [{ kind: 'noGoal', games: 12, status: 'extended' }],
    form: 'cooling off',
    firsts: ['first assist of the season'],
  })
  const weights = (level: 'full' | 'easy') => {
    const f = rankFacts(
      sheet([game({ players: [p] })], {
        people: [{ playerId: 3, name: 'Erb', pressLevel: level }],
      }),
    )
    return Object.fromEntries(f.map((x) => [x.id.replace(/^g\d+:p\d+:/, ''), x.weight]))
  }
  const full = weights('full')
  const easy = weights('easy')
  assert.equal(full['streak:noGoal:extended'], 22)
  assert.equal(easy['streak:noGoal:extended'], 11)
  assert.equal(full['form'], 12)
  assert.equal(easy['form'], 6)
  assert.equal(easy['first assist of the season'], full['first assist of the season'])
})

void test('rankFacts: a hat trick or 5 points is a fact even when typical for a high scorer (backfill 2026-10-26)', () => {
  const g = game({
    players: [
      line({ playerId: 3, name: 'Orlov', goals: 3, norm: normFor(1.6, { goals: 'typical' }) }),
      line({ playerId: 4, name: 'Silky', goals: 1, assists: 4, norm: normFor(2, {}) }),
    ],
  })
  const top = rankFacts(sheet([g]))
  assert.ok(top.some((f) => f.text.startsWith('Orlov: hat trick (3 goals)') && f.weight === 45))
  assert.ok(top.some((f) => f.text.startsWith('Silky: 5 points') && f.weight === 45))
})

void test('rankFacts: a single-game club record leads ahead of a long point streak; it replaces the same-stat high; no "record" word', () => {
  const g = game({
    opponentName: 'Toxic Walrus',
    players: [
      line({
        playerId: 3,
        name: 'Menace',
        assists: 1,
        pim: 52,
        hits: 4,
        bests: ['career high hits'],
        streaks: [{ kind: 'points', games: 14, status: 'extended' }],
        standouts: [
          {
            kind: 'club record',
            stat: 'pim',
            value: 52,
            old: 25,
            oldHolder: 'Scoot',
            oldNight: '2026-01-04',
            scope:
              'most penalty minutes in one 6s game by a club member since the site began tracking 6s games (NHL 26, January 2026)',
          },
          {
            kind: 'club record tied',
            stat: 'hits',
            value: 4,
            old: 4,
            oldHolder: 'Menace',
            oldNight: '2026-02-01',
            scope:
              'most hits in one 6s game by a club member since the site began tracking 6s games (NHL 26, January 2026)',
          },
          {
            kind: 'personal best',
            stat: 'penaltiesDrawn',
            value: 5,
            old: 4,
            oldHolder: null,
            oldNight: '2026-05-26',
            scope:
              "the player's most penalties drawn in one 6s game since the site began tracking 6s games (NHL 26, January 2026)",
          },
        ],
      }),
    ],
  })
  const f = sheet([g], { people: [{ playerId: 3, name: 'Menace', pressLevel: 'full' }] })
  const top = rankFacts(f)
  assert.deepEqual(top[0], {
    id: 'g501:p3:standout:pim',
    text: 'Menace: 52 penalty minutes vs Toxic Walrus — the most penalty minutes in one 6s game by a club member since the site began tracking 6s games (NHL 26, January 2026); the old mark was 25 on 2026-01-04',
    weight: 90,
    subject: 'Menace',
  })
  assert.deepEqual(
    top.slice(1, 3).map((x) => [x.id, x.weight]),
    [
      ['g501:p3:standout:hits', 65],
      ['g501:p3:streak:points:extended', 57],
    ],
  )
  // The holder is named only when he is a person on the sheet.
  assert.match(top[1]!.text, /ties the most hits .*; the old mark was 4 by Menace on 2026-02-01$/)
  assert.ok(
    top.some(
      (x) =>
        x.id === 'g501:p3:standout:penaltiesDrawn' &&
        x.weight === 45 &&
        x.text.endsWith('; the old best was 4 on 2026-05-26'),
    ),
  )
  // The career high of the same stat is not a second fact.
  assert.ok(!top.some((x) => x.id.endsWith('career high hits')))
  assert.ok(!top.some((x) => /record/i.test(x.text)))
  const parsed = parseNewsFactsResponse({ facts: { ...f, topFacts: top }, forbiddenNames: [] })
  assert.deepEqual(parsed.facts.topFacts, top)
})
