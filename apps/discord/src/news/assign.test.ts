import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FALLBACK,
  GAME_PREFERENCE,
  GAME_STORY_PREFERENCE,
  NIGHT_PREFERENCE,
  PAIR_WEIGHT_RECENT,
  PAIR_WEIGHT_RELATIONSHIP,
  assignFeature,
  assignGameArticles,
  assignGamePosts,
  assignNightRecap,
  assignRecap,
  RETIRED_REPORTERS,
  isAllowed,
  nextFeatureKind,
  withRetired,
  pairWeight,
  pointKeys,
  predictionToJudge,
  samePointFacts,
  type Activity,
  type ActivityKind,
} from './assign.ts'
import { oct12Facts } from './test-fixtures.ts'
import {
  FEATURE_REPORTER,
  REPORTER_IDS,
  type FeatureKind,
  type NewsFacts,
  type NewsTake,
  type ReporterId,
} from '@eanhl/db/news'
import type { GameSituation } from './situation.ts'

const NOW = new Date('2026-10-13T04:00:00.000Z')
const NIGHT = '2026-10-12'
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000)
const act = (
  reporter: ReporterId,
  kind: ActivityKind,
  createdAt: Date,
  night: string | null = null,
): Activity[number] => ({ reporter, kind, night, createdAt })

// ── Frequency limits ────────────────────────────────────────────────────────

void test('Rink: 10 days ago is not allowed, 15 days ago is', () => {
  assert.equal(isAllowed('rink', NOW, NIGHT, [act('rink', 'night', daysAgo(10))]), false)
  assert.equal(isAllowed('rink', NOW, NIGHT, [act('rink', 'night', daysAgo(15))]), true)
  assert.equal(isAllowed('rink', NOW, NIGHT, []), true)
})

void test('Mercer: one per night, three per 7 days', () => {
  const other = '2026-10-10'
  assert.equal(
    isAllowed('mercer', NOW, NIGHT, [act('mercer', 'recap', daysAgo(0.1), NIGHT)]),
    false,
  )
  const three: Activity = [1, 2, 3].map((d) => act('mercer', 'recap', daysAgo(d), `x${String(d)}`))
  assert.equal(isAllowed('mercer', NOW, other, three), false)
  assert.equal(isAllowed('mercer', NOW, other, three.slice(1)), true)
  const old: Activity = [8, 9, 10].map((d) => act('mercer', 'recap', daysAgo(d), `y${String(d)}`))
  assert.equal(isAllowed('mercer', NOW, other, old), true)
  assert.equal(isAllowed('barlow', NOW, NIGHT, three), true)
})

// ── Game posts: the recap, then the buzz's extra posts (C3a.8) ──────────────

void test('clean record: the first fitting reporter writes the recap', () => {
  assert.equal(assignRecap('blowout_loss', NOW, NIGHT, []), 'mercer')
  assert.equal(assignRecap('ot_loss', NOW, NIGHT, []), 'mercer')
  assert.equal(assignRecap('routine_win', NOW, NIGHT, []), 'barlow')
  assert.equal(assignRecap('quiet_win', NOW, NIGHT, []), 'quill')
  assert.equal(assignRecap('loss', NOW, NIGHT, []), 'barlow')
  assert.equal(assignRecap('goalie_steal', NOW, NIGHT, []), 'voss')
})

void test('recap queue: the fitting reporter whose LAST recap is oldest writes (never = oldest)', () => {
  // loss fits barlow, mercer, quill, pettibone.
  const activity: Activity = [
    act('barlow', 'recap', daysAgo(1), '2026-10-11'),
    act('mercer', 'recap', daysAgo(3), '2026-10-09'),
    act('quill', 'recap', daysAgo(2), '2026-10-10'),
    act('pettibone', 'recap', daysAgo(0.5), '2026-10-12'),
  ]
  assert.equal(assignRecap('loss', NOW, NIGHT, activity), 'mercer')
  // Pettibone has never written a recap: he is the oldest.
  assert.equal(assignRecap('loss', NOW, NIGHT, activity.slice(0, 3)), 'pettibone')
  // A reaction or a night recap does not count in the recap queue.
  const other: Activity = [
    act('barlow', 'reaction', daysAgo(0.1), NIGHT),
    act('barlow', 'night', daysAgo(0.2), '2026-10-11'),
  ]
  assert.equal(assignRecap('routine_win', NOW, NIGHT, other), 'barlow')
})

void test('recap: Mercer limits apply; Rink is never on a game list unless the game is historic', () => {
  const activity: Activity = [
    act('mercer', 'reaction', daysAgo(0.05), NIGHT),
    act('quill', 'recap', daysAgo(1), '2026-10-11'),
    act('voss', 'recap', daysAgo(2), '2026-10-10'),
    act('pettibone', 'recap', daysAgo(3), '2026-10-09'),
  ]
  assert.equal(assignRecap('blowout_loss', NOW, NIGHT, activity), 'pettibone')
  // Historic waives the limits: Mercer's oldest recap wins again.
  assert.equal(assignRecap('blowout_loss', NOW, NIGHT, activity, true), 'mercer')
  // ot_win lists Rink; with everyone else's recap recent he still never gets a normal game ...
  const recent: Activity = ['vale', 'barlow', 'bergstrom'].map((r) =>
    act(r as ReporterId, 'recap', daysAgo(0.5), '2026-10-12'),
  )
  assert.notEqual(assignRecap('ot_win', NOW, NIGHT, recent), 'rink')
  // ... but he does on a historic one (his limit waived too).
  const rinkRecent = [...recent, act('rink', 'night', daysAgo(3), '2026-10-09')]
  assert.equal(assignRecap('ot_win', NOW, NIGHT, rinkRecent, true), 'rink')
})

function gameSetup(topFacts = 12) {
  const facts = oct12Facts('game')
  facts.topFacts = Array.from({ length: topFacts }, (_, i) => ({
    id: `f${String(i)}`,
    text: `Fact ${String(i)}`,
    weight: 100 - i,
    subject: null,
  }))
  return { facts, game: facts.games[0]! }
}

const posts = (
  level: 'quiet' | 'normal' | 'big' | 'huge' | 'historic',
  count: number,
  over: Partial<Parameters<typeof assignGamePosts>[0]> = {},
) => {
  const { facts, game } = gameSetup()
  return assignGamePosts({
    game,
    facts,
    situation: 'loss',
    plan: { level, posts: count },
    now: NOW,
    night: NIGHT,
    activity: [],
    ...over,
  })
}

void test('assignGamePosts: the buzz count, distinct reporters, distinct angles and top facts', () => {
  assert.deepEqual(
    posts('quiet', 1).map((p) => [p.reporter, p.angle, p.factId]),
    [['barlow', 'recap', 'f0']],
  )
  for (let id = 1; id < 40; id++) {
    const { facts, game } = gameSetup()
    const big = assignGamePosts({
      game: { ...game, matchId: id },
      facts,
      situation: 'loss',
      plan: { level: 'huge', posts: 8 },
      now: NOW,
      night: NIGHT,
      activity: [],
    })
    // Eight reporters are on the desk without Rink; June Halberd is retired: seven can post.
    assert.equal(big.length, 7)
    assert.equal(new Set(big.map((p) => p.reporter)).size, 7)
    assert.equal(big[0]!.angle, 'recap')
    assert.equal(new Set(big.map((p) => p.angle)).size, 7, 'no two posts share an angle')
    const factIds = big.flatMap((p) => (p.factId === null ? [] : [p.factId]))
    assert.equal(new Set(factIds).size, factIds.length, 'no two posts share a top fact')
    assert.ok(!big.some((p) => p.reporter === 'rink'), 'Rink only on historic games')
    big.forEach((p, i) => {
      const reply = p.angle === 'reply' || p.angle === 'counterpoint'
      assert.equal(p.replyTo !== null, reply)
      if (p.replyTo !== null) assert.ok(p.replyTo < i)
    })
    // Seeded: the same game gives the same posts.
    assert.deepEqual(
      assignGamePosts({
        game: { ...game, matchId: id },
        facts,
        situation: 'loss',
        plan: { level: 'huge', posts: 8 },
        now: NOW,
        night: NIGHT,
        activity: [],
      }),
      big,
    )
  }
})

void test('assignGamePosts: a historic game gets every active reporter, Mercer and Rink limits waived', () => {
  const activity: Activity = [
    act('mercer', 'recap', daysAgo(0.1), NIGHT),
    act('rink', 'night', daysAgo(2), '2026-10-10'),
  ]
  const all = posts('historic', 9, { activity })
  // All eight active reporters post; retired June Halberd does not.
  assert.deepEqual(
    [...all.map((p) => p.reporter)].sort(),
    REPORTER_IDS.filter((r) => r !== 'halberd').sort(),
  )
  // A non-historic game with Mercer's item tonight leaves him out, and never has Rink.
  const big = posts('huge', 8, { activity })
  assert.ok(!big.some((p) => p.reporter === 'mercer' || p.reporter === 'rink'))
  assert.equal(big.length, 6) // only six reporters are allowed
  // A benched reporter never writes.
  assert.ok(!posts('huge', 8, { disabled: ['vale'] }).some((p) => p.reporter === 'vale'))
})

void test('assignGamePosts: a due take gives its critic the take angle; at most one take per game', () => {
  const take: NewsTake = {
    id: 7,
    reporter: 'mercer',
    critics: REPORTER_IDS.filter((r) => r !== 'mercer'),
    defender: null,
    playerId: 1,
    player: 'Skater A',
    take: 'Invented take for a test.',
    spread: 'some',
    dataAngle: 'shots per game',
    intensity: 0,
    mild: false,
  }
  const p = posts('big', 4, { takes: [take] })
  const withTake = p.filter((x) => x.takeId !== null)
  assert.equal(withTake.length, 1)
  assert.equal(withTake[0]!.angle, 'take')
  assert.equal(withTake[0]!.takeId, 7)
  assert.equal(withTake[0]!.factId, null)
  // The recap never carries a take.
  assert.equal(p[0]!.takeId, null)
})

void test('pair weights: a likely pair 3x, a recent pair 0.2x, others 1', () => {
  const none = new Set<string>()
  assert.equal(pairWeight('barlow', 'mercer', none), PAIR_WEIGHT_RELATIONSHIP)
  // Cast v2: the principal rivalries are likely pairs; a written line alone is not.
  assert.equal(pairWeight('mercer', 'quill', none), PAIR_WEIGHT_RELATIONSHIP)
  assert.equal(pairWeight('quill', 'mercer', none), PAIR_WEIGHT_RELATIONSHIP)
  assert.equal(pairWeight('mercer', 'voss', none), PAIR_WEIGHT_RELATIONSHIP)
  assert.equal(pairWeight('voss', 'vale', none), 1)
  assert.equal(pairWeight('vale', 'barlow', none), 1)
  assert.equal(pairWeight('halberd', 'vale', none), 1)
  assert.equal(pairWeight('barlow', 'mercer', new Set(['barlow>mercer'])), 3 * PAIR_WEIGHT_RECENT)
  assert.equal(PAIR_WEIGHT_RELATIONSHIP, 3)
  assert.equal(PAIR_WEIGHT_RECENT, 0.2)
})

void test('replies: relationship pairs answer more often; a recent pair less (seeded draw)', () => {
  const { facts, game } = gameSetup()
  const count = (activity: Activity) => {
    let pairs = 0
    for (let id = 1; id < 400; id++) {
      const p = assignGamePosts({
        game: { ...game, matchId: id },
        facts,
        situation: 'ot_loss', // recap: Mercer
        plan: { level: 'normal', posts: 2 },
        now: NOW,
        night: '2026-10-20',
        activity,
      })
      if (p[1]!.replyTo === 0 && p[1]!.reporter === 'barlow') pairs++
    }
    return pairs
  }
  const fresh = count([])
  const recent = count(
    Array.from({ length: 3 }, (_, i) => ({
      reporter: 'barlow' as const,
      night: '2026-10-11',
      createdAt: daysAgo(1 + i),
      kind: 'reaction' as const,
      replyTo: 'mercer' as const,
    })),
  )
  assert.ok(fresh > 0)
  assert.ok(recent <= fresh, `${String(recent)} <= ${String(fresh)}`)
})

void test('assignGameArticles: distinct writers; a game story, Voss spotlights, a columnist column', () => {
  const a = assignGameArticles({
    kinds: ['game', 'spotlight', 'column'],
    situation: 'routine_win',
    historic: true,
    now: NOW,
    night: NIGHT,
    activity: [],
  })
  assert.deepEqual(
    a.map((x) => x.kind),
    ['game', 'spotlight', 'column'],
  )
  assert.equal(a[0]!.reporter, 'barlow')
  assert.equal(a[1]!.reporter, 'voss')
  assert.equal(a[2]!.reporter, 'bergstrom')
  // The game queue: Barlow's recent game story sends the next one to Vale (first of the others).
  const next = assignGameArticles({
    kinds: ['game'],
    situation: 'routine_win',
    historic: false,
    now: NOW,
    night: NIGHT,
    activity: [act('barlow', 'game', daysAgo(1), '2026-10-11')],
  })
  assert.equal(next[0]!.reporter, 'vale')
  // Disabled reporters are skipped.
  assert.notEqual(
    assignGameArticles({
      kinds: ['spotlight'],
      situation: 'loss',
      historic: false,
      now: NOW,
      night: NIGHT,
      activity: [],
      disabled: ['voss'],
    })[0]!.reporter,
    'voss',
  )
})

// ── Night recaps ────────────────────────────────────────────────────────────

function nightFacts(wins: number, losses: number, otl: number, games: number): NewsFacts {
  const f = oct12Facts('night')
  const g = f.games[0]!
  return {
    ...f,
    games: Array.from({ length: games }, () => g),
    nightTotals: { ...f.nightTotals, wins, losses, otl },
  }
}

void test('night recap by situation on a clean record', () => {
  assert.equal(assignNightRecap(nightFacts(3, 0, 0, 3), NOW, []), 'vale')
  assert.equal(assignNightRecap(nightFacts(2, 1, 0, 3), NOW, []), 'barlow')
  assert.equal(assignNightRecap(nightFacts(1, 1, 0, 2), NOW, []), 'quill')
  assert.equal(assignNightRecap(nightFacts(1, 2, 0, 3), NOW, []), 'quill')
  assert.equal(assignNightRecap(nightFacts(0, 3, 0, 3), NOW, []), 'mercer')
  assert.equal(assignNightRecap(nightFacts(1, 0, 0, 1), NOW, []), 'barlow')
})

void test('night recap: never the writer of the previous night recap', () => {
  // even fits quill, mercer. Quill wrote the last one; Mercer's is older, so Mercer writes.
  const activity: Activity = [
    act('mercer', 'night', daysAgo(5), '2026-10-07'),
    act('quill', 'night', daysAgo(1), '2026-10-11'),
  ]
  assert.equal(assignNightRecap(nightFacts(1, 1, 0, 2), NOW, activity), 'mercer')
  // sweep fits vale, barlow, bergstrom; Barlow wrote the last one, Vale's is the oldest.
  const sweep: Activity = [
    act('vale', 'night', daysAgo(3), '2026-10-09'),
    act('bergstrom', 'night', daysAgo(2), '2026-10-10'),
    act('barlow', 'night', daysAgo(1), '2026-10-11'),
  ]
  assert.equal(assignNightRecap(nightFacts(3, 0, 0, 3), NOW, sweep), 'vale')
})

void test('night recap: Rink on a long sweep or winless night, only if allowed', () => {
  assert.equal(assignNightRecap(nightFacts(4, 0, 0, 4), NOW, []), 'rink')
  assert.equal(assignNightRecap(nightFacts(0, 4, 0, 4), NOW, []), 'rink')
  const recent: Activity = [act('rink', 'night', daysAgo(5), '2026-10-07')]
  assert.equal(assignNightRecap(nightFacts(4, 0, 0, 4), NOW, recent), 'vale')
  assert.equal(assignNightRecap(nightFacts(0, 4, 0, 4), NOW, recent), 'mercer')
})

void test('night recap: Mercer already wrote tonight ⇒ the next fitting reporter', () => {
  const activity: Activity = [act('mercer', 'recap', daysAgo(0.05), NIGHT)]
  assert.equal(assignNightRecap(nightFacts(0, 3, 0, 3), NOW, activity), 'barlow')
})

// ── A simulated season ──────────────────────────────────────────────────────

const SITUATIONS: readonly GameSituation[] = [
  'routine_win',
  'loss',
  'quiet_win',
  'blowout_loss',
  'ot_win',
  'routine_win',
  'goalie_steal',
  'ot_loss',
  'loss',
]

/** 30 nights, one every day; 1-4 games each; deterministic. */
function simulate(): { recaps: ReporterId[]; nights: ReporterId[]; activity: Activity } {
  const activity: Activity = []
  const recaps: ReporterId[] = []
  const nights: ReporterId[] = []
  const start = Date.parse('2026-09-01T02:00:00.000Z')
  let k = 0
  for (let n = 0; n < 30; n++) {
    const night = new Date(start + n * 86_400_000).toISOString().slice(0, 10)
    const games = 1 + (n % 4)
    let wins = 0
    for (let g = 0; g < games; g++) {
      const s = SITUATIONS[k++ % SITUATIONS.length]!
      if (s.endsWith('win') || s === 'goalie_steal') wins++
      const at = new Date(start + n * 86_400_000 + g * 3_600_000)
      const { facts, game } = gameSetup()
      const a = assignGamePosts({
        game: { ...game, matchId: k },
        facts,
        situation: s,
        plan: { level: 'normal', posts: 1 + (k % 3) },
        now: at,
        night,
        activity,
      })
      recaps.push(a[0]!.reporter)
      a.forEach((p, i) =>
        activity.push({
          reporter: p.reporter,
          kind: i === 0 ? 'recap' : 'reaction',
          night,
          createdAt: new Date(at.getTime() + 1000 * i),
          replyTo: p.replyTo === null ? null : a[p.replyTo]!.reporter,
        }),
      )
    }
    const at = new Date(start + n * 86_400_000 + games * 3_600_000 + 5_400_000)
    // The sheet's key is this simulated night, so the one-a-night limit of Mercer sees today's items.
    const r = assignNightRecap(
      { ...nightFacts(wins, games - wins, 0, games), key: night },
      at,
      activity,
    )
    nights.push(r)
    activity.push({ reporter: r, kind: 'night', night, createdAt: at })
  }
  return { recaps, nights, activity }
}

void test('simulated month: no two night recaps in a row by one reporter; Halberd never writes; limits hold', () => {
  const { recaps, nights, activity } = simulate()
  for (let i = 1; i < nights.length; i++) {
    assert.notEqual(nights[i], nights[i - 1], `night recaps ${String(i - 1)} and ${String(i)}`)
  }
  assert.ok(!recaps.includes('halberd'), 'Halberd writes no game recaps')
  assert.ok(!nights.includes('halberd'), 'Halberd writes no night recaps')
  assert.ok(!activity.some((a) => a.reporter === 'halberd'), 'Halberd is in no item')
  assert.ok(recaps.includes('pettibone'), 'Pettibone writes game recaps')
  assert.ok(nights.includes('bergstrom') || recaps.includes('bergstrom'), 'Bergstrom gets turns')
  // No reporter has more than half the recaps.
  const counts = new Map<ReporterId, number>()
  for (const r of recaps) counts.set(r, (counts.get(r) ?? 0) + 1)
  for (const [r, c] of counts) assert.ok(c <= recaps.length / 2, `${r}: ${String(c)} recaps`)
  // Mercer: one item a night, three in any 7 days. Rink: one in 14 days.
  const mercer = activity.filter((a) => a.reporter === 'mercer')
  for (const a of mercer) {
    assert.equal(mercer.filter((b) => b.night === a.night).length, 1)
    const week = mercer.filter(
      (b) =>
        b.createdAt <= a.createdAt &&
        b.createdAt.getTime() > a.createdAt.getTime() - 7 * 86_400_000,
    )
    assert.ok(week.length <= 3)
  }
  const rink = activity.filter((a) => a.reporter === 'rink').map((a) => a.createdAt.getTime())
  for (let i = 1; i < rink.length; i++) assert.ok(rink[i]! - rink[i - 1]! >= 14 * 86_400_000)
  // Deterministic.
  assert.deepEqual(simulate().nights, nights)
  assert.deepEqual(simulate().recaps, recaps)
})

// ── Weekly feature kinds ────────────────────────────────────────────────────

void test('feature kind: trend → spotlight → notes → bigpicture → rink (if allowed) → trend', () => {
  assert.equal(nextFeatureKind(null, true), 'trend')
  assert.equal(nextFeatureKind('trend', true), 'spotlight')
  assert.equal(nextFeatureKind('spotlight', true), 'notes')
  assert.equal(nextFeatureKind('notes', true), 'bigpicture')
  assert.equal(nextFeatureKind('bigpicture', true), 'rink')
  assert.equal(nextFeatureKind('bigpicture', false), 'trend')
  assert.equal(nextFeatureKind('rink', true), 'trend')
  // Ten weeks in a row with Rink always allowed: rink every 5th feature.
  const seq: FeatureKind[] = []
  let last: FeatureKind | null = null
  for (let i = 0; i < 10; i++) {
    last = nextFeatureKind(last, true)
    seq.push(last)
  }
  assert.deepEqual(seq, [
    'trend',
    'spotlight',
    'notes',
    'bigpicture',
    'rink',
    'trend',
    'spotlight',
    'notes',
    'bigpicture',
    'rink',
  ])
})

void test('assignFeature: the kind decides the reporter; Rink only when his 14-day limit allows', () => {
  assert.deepEqual(assignFeature(null, NOW, []), { kind: 'trend', reporter: 'quill' })
  assert.deepEqual(assignFeature('trend', NOW, []), { kind: 'spotlight', reporter: 'voss' })
  assert.deepEqual(assignFeature('spotlight', NOW, []), { kind: 'notes', reporter: 'pettibone' })
  assert.deepEqual(assignFeature('notes', NOW, []), { kind: 'bigpicture', reporter: 'bergstrom' })
  assert.deepEqual(assignFeature('bigpicture', NOW, []), { kind: 'rink', reporter: 'rink' })
  const rinkRecent: Activity = [act('rink', 'night', daysAgo(10), '2026-10-03')]
  assert.deepEqual(assignFeature('bigpicture', NOW, rinkRecent), {
    kind: 'trend',
    reporter: 'quill',
  })
  for (const k of ['trend', 'spotlight', 'notes', 'bigpicture', 'rink'] as const) {
    const next = assignFeature(k, NOW, [])
    assert.equal(next.reporter, FEATURE_REPORTER[next.kind])
  }
})

void test('predictionToJudge: only the prediction of the week right before (spec §12.6)', () => {
  const last = { prediction: 'Someone finally beats the goalie.', weekStart: '2026-10-12' }
  assert.equal(predictionToJudge('2026-10-19', last), last.prediction)
  // A gap week: the prediction was about a week with no games, so nothing to judge.
  assert.equal(predictionToJudge('2026-10-26', last), null)
  assert.equal(predictionToJudge('2026-10-19', { ...last, prediction: null }), null)
  assert.equal(predictionToJudge('2026-10-19', null), null)
  // Across the end of the year and a DST change.
  assert.equal(
    predictionToJudge('2027-01-04', { ...last, weekStart: '2026-12-28' }),
    last.prediction,
  )
  assert.equal(
    predictionToJudge('2026-11-02', { ...last, weekStart: '2026-10-26' }),
    last.prediction,
  )
})

// ── The per-reporter switch (C3b.3) ─────────────────────────────────────────

void test('C3b.3: a benched reporter never writes the recap, a night recap, a feature or a game article', () => {
  // routine_win's recap is Barlow; benched, the next fitting reporter writes.
  assert.equal(assignRecap('routine_win', NOW, NIGHT, [], false, ['barlow']), 'quill')
  // The recap of a post list never goes to a benched reporter, for any seed.
  for (let id = 1; id < 30; id++) {
    const { facts, game } = gameSetup()
    const list = assignGamePosts({
      game: { ...game, matchId: id },
      facts,
      situation: 'routine_win',
      plan: { level: 'big', posts: 4 },
      now: NOW,
      night: NIGHT,
      activity: [],
      disabled: ['barlow', 'vale'],
    })
    assert.ok(list.every((p) => p.reporter !== 'barlow' && p.reporter !== 'vale'))
  }
  // Night recap: a sweep fits vale first; benched, the queue moves on.
  assert.equal(assignNightRecap(nightFacts(3, 0, 0, 3), NOW, [], ['vale']), 'barlow')
  // Rink's own night is not his when he is benched.
  assert.equal(assignNightRecap(nightFacts(4, 0, 0, 4), NOW, [], ['rink']), 'vale')
  // Only one reporter left, and he wrote the previous night: he writes again.
  const only = REPORTER_IDS.filter((r) => r !== 'quill')
  assert.equal(
    assignNightRecap(
      nightFacts(1, 1, 0, 2),
      NOW,
      [act('quill', 'night', daysAgo(1), '2026-10-11')],
      only,
    ),
    'quill',
  )
  // Weekly features: a benched writer's kind is skipped, the rotation moves on.
  assert.deepEqual(assignFeature(null, NOW, [], ['quill']), { kind: 'spotlight', reporter: 'voss' })
  assert.deepEqual(assignFeature('trend', NOW, [], ['voss', 'pettibone']), {
    kind: 'bigpicture',
    reporter: 'bergstrom',
  })
  // After bigpicture Rink's column is skipped when he is benched.
  assert.deepEqual(assignFeature('bigpicture', NOW, [], ['rink']), {
    kind: 'trend',
    reporter: 'quill',
  })
  // All four feature writers benched: nothing to assign.
  assert.throws(
    () => assignFeature(null, NOW, [], ['quill', 'voss', 'pettibone', 'bergstrom', 'rink']),
    /no feature writer/,
  )
})

void test('C3a fix I4: only critics voice a take; the defender replies to the critic, never voicing it', () => {
  const take: NewsTake = {
    id: 7,
    reporter: 'mercer',
    critics: ['pettibone'],
    defender: 'quill',
    playerId: 1,
    player: 'Skater A',
    take: 'Invented take for a test.',
    spread: 'some',
    dataAngle: 'shots per game',
    intensity: 0,
    mild: false,
  }
  let pushed = 0
  for (let id = 1; id < 80; id++) {
    const { facts, game } = gameSetup()
    const p = assignGamePosts({
      game: { ...game, matchId: id },
      facts,
      situation: 'loss',
      plan: { level: 'huge', posts: 8 },
      now: NOW,
      night: NIGHT,
      activity: [],
      takes: [take],
    })
    p.forEach((x, i) => {
      if (x.takeId !== null) assert.ok(['mercer', 'pettibone'].includes(x.reporter), x.reporter)
      if (x.reporter === 'quill') assert.equal(x.takeId, null, 'the defender never voices it')
      if (x.pushesBack !== undefined) {
        pushed++
        assert.equal(x.reporter, 'quill')
        assert.equal(x.pushesBack, 7)
        assert.ok(x.replyTo !== null && x.replyTo < i)
        assert.equal(p[x.replyTo]!.takeId, 7)
        assert.ok(x.angle === 'reply' || x.angle === 'counterpoint')
      }
    })
  }
  assert.ok(pushed > 0, 'some games have the defender answer')
})

// ── June Halberd is retired: never picked, with or without a switch row ─────

const ALL_SITUATIONS = Object.keys(GAME_PREFERENCE) as GameSituation[]
const ALL_NIGHTS = Object.keys(NIGHT_PREFERENCE) as (keyof typeof NIGHT_PREFERENCE)[]

void test('retired: June Halberd is on no list and not in the fallback', () => {
  assert.deepEqual(RETIRED_REPORTERS, ['halberd'])
  for (const s of ALL_SITUATIONS) {
    assert.ok(!GAME_PREFERENCE[s].includes('halberd'), `GAME_PREFERENCE ${s}`)
    assert.ok(!GAME_STORY_PREFERENCE[s].includes('halberd'), `GAME_STORY_PREFERENCE ${s}`)
  }
  for (const n of ALL_NIGHTS) assert.ok(!NIGHT_PREFERENCE[n].includes('halberd'), `NIGHT ${n}`)
  assert.ok(!FALLBACK.includes('halberd'))
})

void test('retired: the operator-approved lists, word for word', () => {
  assert.deepEqual(FALLBACK, ['barlow', 'quill', 'bergstrom'])
  assert.deepEqual(GAME_STORY_PREFERENCE, {
    ot_win: ['vale', 'barlow', 'bergstrom'],
    ot_loss: ['barlow', 'quill', 'mercer'],
    blowout_loss: ['barlow', 'quill', 'mercer'],
    goalie_steal: ['barlow', 'voss', 'bergstrom'],
    quiet_win: ['barlow', 'quill', 'bergstrom'],
    routine_win: ['barlow', 'vale', 'bergstrom'],
    loss: ['barlow', 'quill', 'mercer'],
  })
  assert.deepEqual(GAME_PREFERENCE.quiet_win, ['quill', 'barlow', 'vale'])
  assert.deepEqual(GAME_PREFERENCE.routine_win, ['barlow', 'quill', 'vale'])
  assert.deepEqual(NIGHT_PREFERENCE.winning, ['barlow', 'bergstrom', 'voss'])
  assert.deepEqual(NIGHT_PREFERENCE.even, ['quill', 'mercer'])
  assert.deepEqual(NIGHT_PREFERENCE.single, ['barlow', 'quill', 'voss'])
})

void test('retired: no recap, post list, article, night recap or feature goes to June, switch row missing', () => {
  // `disabled` is empty: the switch row for June does not exist.
  const histories: Activity[] = [
    [],
    [
      act('barlow', 'recap', daysAgo(1), '2026-10-11'),
      act('quill', 'recap', daysAgo(2), '2026-10-10'),
    ],
  ]
  for (const activity of histories) {
    for (const s of ALL_SITUATIONS) {
      for (const historic of [false, true]) {
        assert.notEqual(assignRecap(s, NOW, NIGHT, activity, historic), 'halberd', `recap ${s}`)
        for (const kinds of [
          ['game'],
          ['spotlight'],
          ['column'],
          ['game', 'spotlight', 'column'],
        ] as const) {
          const w = assignGameArticles({
            kinds,
            situation: s,
            historic,
            now: NOW,
            night: NIGHT,
            activity,
          })
          assert.ok(
            w.every((x) => x.reporter !== 'halberd'),
            `articles ${s}`,
          )
        }
      }
      for (let id = 1; id < 60; id++) {
        const { facts, game } = gameSetup()
        for (const level of ['normal', 'big', 'huge', 'historic'] as const) {
          const list = assignGamePosts({
            game: { ...game, matchId: id },
            facts,
            situation: s,
            plan: { level, posts: 9 },
            now: NOW,
            night: NIGHT,
            activity,
          })
          assert.ok(
            list.every((p) => p.reporter !== 'halberd'),
            `posts ${s} ${level}`,
          )
        }
      }
    }
    for (const [w, l, o, g] of [
      [3, 0, 0, 3],
      [2, 1, 0, 3],
      [1, 1, 0, 2],
      [1, 2, 0, 3],
      [0, 3, 0, 3],
      [1, 0, 0, 1],
      [4, 0, 0, 4],
      [0, 4, 0, 4],
    ] as const) {
      assert.notEqual(assignNightRecap(nightFacts(w, l, o, g), NOW, activity), 'halberd')
    }
    let from: FeatureKind | null = null
    for (let i = 0; i < 10; i++) {
      const f = assignFeature(from, NOW, activity)
      assert.notEqual(f.reporter, 'halberd')
      from = f.kind
    }
  }
})

void test('retired: when every other reporter is switched off, June is not the fallback', () => {
  const others = REPORTER_IDS.filter((r) => r !== 'halberd')
  for (const s of ALL_SITUATIONS) {
    assert.throws(() => assignRecap(s, NOW, NIGHT, [], true, others), /no reporter available/)
  }
  assert.throws(
    () => assignNightRecap(nightFacts(1, 1, 0, 2), NOW, [], others),
    /no reporter available/,
  )
})

void test('retired: withRetired adds June once to a switched-off list', () => {
  assert.deepEqual(withRetired([]), ['halberd'])
  assert.deepEqual(withRetired(['vale', 'halberd']), ['vale', 'halberd'])
})

// ── One point per post (task 2026-12-24 angle rule) ─────────────────────────
// The top-fact shapes of two real games of the cast v2 dry run (12-24), names replaced. Several
// ids hold one point: 3 facts on one player's ended streak (game A), 3 "pay vs play" facts on two
// players (game B). Before the fix each id went to a different post, so 2-3 posts made one point.

type Shape = [id: string, weight: number, subject: string | null]
const shapeFacts = (shape: readonly Shape[]): NewsFacts['topFacts'] =>
  shape.map(([id, weight, subject]) => ({ id, text: `Fact ${id}`, weight, subject }))

/** Game A (a 2-3 loss): the top-paid forward's 13-game point streak ended. */
const SHAPE_STREAK_ENDED: readonly Shape[] = [
  ['g9001:p2:pay:quiet', 55, 'Skater B'],
  ['thread:player-hot:2@2026-12-18', 45, 'Skater B'],
  ['g9001:p2:streak:points:ended', 23, 'Skater B'],
  ['g9001:rematch', 15, 'Opponent X'],
  ['g9001:p2:streak:goals:ended', 11, 'Skater B'],
  ['g9001:label:hitsAgainst', 8, null],
  ['g9001:label:timeOnAttack', 8, null],
  ['g9001:chemistry:Skater B+Skater C', 8, null],
  ['g9001:chemistry:Skater A+Skater C', 8, null],
  ['g9001:chemistry:Skater A+Skater B', 8, null],
  ['g9001:p1:quiet:points', 8, 'Skater A'],
  ['g9001:p1:big:hits', 8, 'Skater A'],
  ['g9001:p2:quiet:points', 8, 'Skater B'],
  ['g9001:p1:quiet:shots', 4, 'Skater A'],
  ['g9001:pattern:the Boogeymen out-shot the opponent as usual', 2, null],
  ['g9001:pattern:the Boogeymen had more time on attack as usual', 2, null],
]

/** Game B (a 5-6 overtime loss): two top-paid forwards with 4 points each, the AI goalie at 73.9%. */
const SHAPE_PAY_DELIVERED: readonly Shape[] = [
  ['g9002:p2:hat-trick', 45, 'Skater B'],
  ['g9002:p2:pay:big', 40, 'Skater B'],
  ['g9002:p3:pay:big', 40, 'Skater C'],
  ['g9002:contracts:best-value', 40, 'Skater C'],
  ['g9002:p2:big:points', 36, 'Skater B'],
  ['g9002:ai-goalie', 25, 'AI Goalie W'],
  ['g9002:night:2nd loss of the night', 10, null],
  ['g9002:label:hitsAgainst', 8, null],
  ['g9002:label:shotsFor', 8, null],
  ['g9002:label:shotsAgainst', 8, null],
  ['g9002:label:timeOnAttack', 8, null],
  ['g9002:chemistry:Skater B+Skater C', 8, null],
  ['g9002:chemistry:Skater A+Skater C', 8, null],
  ['g9002:chemistry:Skater A+Skater B', 8, null],
  ['g9002:p2:big:shots', 8, 'Skater B'],
  ['g9002:p3:big:shots', 8, 'Skater C'],
  ['g9002:p1:quiet:points', 8, 'Skater A'],
  ['g9002:pattern:the Boogeymen out-shot the opponent as usual', 2, null],
  ['g9002:pattern:the Boogeymen had more time on attack as usual', 2, null],
]

/** What a fact is about, judged from the fact itself (not from `pointKeys`). */
const isPay = (id: string) => /:pay:|:contracts:|contract-year/.test(id)
const isChemistry = (id: string) => id.includes(':chemistry:')
const statOf = (id: string): string | null => {
  const m = /:label:(shots|hits|timeOnAttack)/.exec(id)
  if (m !== null) return m[1]!
  if (/:pattern:.*out-shot/.test(id)) return 'shots'
  if (/:pattern:.*time on attack/.test(id)) return 'timeOnAttack'
  return null
}

void test('one point per post: no two posts of a real game shape share a subject or a point', () => {
  for (const [name, shape] of [
    ['streak ended', SHAPE_STREAK_ENDED],
    ['pay delivered', SHAPE_PAY_DELIVERED],
  ] as const) {
    for (let id = 1; id < 60; id++) {
      const { facts, game } = gameSetup()
      facts.topFacts = shapeFacts(shape)
      const all = assignGamePosts({
        game: { ...game, matchId: id },
        facts,
        situation: 'loss',
        plan: { level: 'historic', posts: 8 },
        now: NOW,
        night: NIGHT,
        activity: [],
      })
      assert.equal(all.length, 8, name)
      const used = all.flatMap((p) =>
        p.factId === null ? [] : [facts.topFacts.find((f) => f.id === p.factId)!],
      )
      const subjects = used.flatMap((f) => (f.subject === null ? [] : [f.subject]))
      assert.equal(
        new Set(subjects).size,
        subjects.length,
        `${name} ${String(id)}: a subject twice`,
      )
      assert.ok(used.filter((f) => isPay(f.id)).length <= 1, `${name}: two pay-vs-play posts`)
      assert.ok(used.filter((f) => isChemistry(f.id)).length <= 1, `${name}: two pair records`)
      const stats = used.flatMap((f) => (statOf(f.id) === null ? [] : [statOf(f.id)!]))
      assert.equal(new Set(stats).size, stats.length, `${name}: one team stat twice`)
      // The recap still builds on the top fact. Game A has 7 distinct points for 8 posts: the last
      // post finds its own point on the sheet (null), never a second fact on a used point.
      assert.equal(all[0]!.factId, shape[0]![0])
      assert.ok(used.length >= 7, `${name}: ${String(used.length)} posts with a fact`)
    }
  }
})

void test('one point per post: the facts left on one point go with the post that owns it', () => {
  const { facts, game } = gameSetup()
  facts.topFacts = shapeFacts(SHAPE_STREAK_ENDED)
  const all = assignGamePosts({
    game,
    facts,
    situation: 'loss',
    plan: { level: 'historic', posts: 8 },
    now: NOW,
    night: NIGHT,
    activity: [],
  })
  const owned = samePointFacts(facts, all)
  // The recap holds Skater B's quiet night: the ended streaks are its point, nobody else's.
  assert.deepEqual(owned[0], [
    'thread:player-hot:2@2026-12-18',
    'g9001:p2:streak:points:ended',
    'g9001:p2:streak:goals:ended',
    'g9001:p2:quiet:points',
  ])
  const flat = owned.flat()
  assert.equal(new Set(flat).size, flat.length, 'a fact belongs to one post only')
  for (const p of all) assert.ok(p.factId === null || !flat.includes(p.factId))
})

void test('pointKeys: one player, one pay story, one pair record, one team stat, one result', () => {
  const k = (id: string, subject: string | null = null) =>
    pointKeys({ id, text: '', weight: 1, subject })
  assert.deepEqual(k('g1:p2:pay:big', 'Skater B'), ['who:Skater B', 'contracts'])
  assert.deepEqual(k('g1:contracts:best-value', 'Skater C'), ['who:Skater C', 'contracts'])
  assert.deepEqual(k('g1:chemistry:Skater A+Skater B'), ['chemistry'])
  assert.deepEqual(k('g1:label:shotsAgainst'), ['stat:shots'])
  assert.deepEqual(k('g1:pattern:the Boogeymen out-shot the opponent as usual'), ['stat:shots'])
  assert.deepEqual(k('g1:blowout'), ['result'])
  assert.deepEqual(k('g1:shutout'), ['result'])
  assert.deepEqual(k('g1:team:biggest 6s win of the season: 11-0'), ['result'])
  assert.deepEqual(k('g1:team:most goals in a 6s game this season: 11'), ['result'])
  assert.deepEqual(k('g1:team:longest win streak of the season: 5'), ['streak'])
  assert.deepEqual(k('thread:winning-streak@2026-12-18'), ['streak'])
  assert.deepEqual(k('g1:team:100th win of the title'), ['fact:g1:team:100th win of the title'])
  // A fact the rules do not know is its own point.
  assert.deepEqual(k('f3'), ['fact:f3'])
})
