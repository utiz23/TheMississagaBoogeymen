import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FO_LIMITS,
  goalResultGoodwill,
  type CountedGame,
  type GoalRow,
  type GoalSpec,
} from '@eanhl/db/front-office'
import {
  CHECKIN_DAILY_MAX,
  GOAL_EXPIRE_AFTER_REMIND_MS,
  GOAL_PASS_INTERVAL_MS,
  GOAL_REMIND_MS,
  GOAL_RETRY_MS,
  GOAL_STALE_CLAIM_MS,
  buildNorm,
  checkInsToday,
  chooseGoalSpec,
  createGoalPassStep,
  dueOrder,
  edmontonDay,
  eligibleForCheckIn,
  goalPass,
  hasRecentGames,
  scoreOpenGoalsAt,
  type RosterEntry,
} from './goals-pass.ts'
import {
  CHANNEL,
  DAY,
  GM_USER,
  HOUR,
  SEASON,
  SPEC,
  T0,
  contract,
  games,
  iso,
  player,
  rig,
  scriptedModel,
} from './goals-fixtures.ts'
import { goalAcceptId } from './gateway.ts'

const NOW = new Date(T0)
const CTX = { now: NOW, mode: 'live' as const, gmUserId: GM_USER }

const goalRow = (over: Partial<GoalRow> = {}): GoalRow => ({
  id: 1,
  playerId: 1,
  clubSeasonId: SEASON.id,
  setter: 'ray',
  kind: 'points_pg',
  spec: SPEC,
  status: 'met',
  fromAt: iso(T0 - 30 * DAY),
  result: null,
  threadId: 't',
  proposedAt: iso(T0 - 20 * DAY),
  decidedAt: null,
  checkedAt: null,
  ...over,
})
const entry = (goals: GoalRow[] = [], p = player(1), capHit = 4_000_000): RosterEntry => ({
  player: p,
  capHit,
  goals,
})

// ── who is due ───────────────────────────────────────────────────────────────

void test('due: a member with a login, nothing open, no check-in for 14 days, is eligible', () => {
  assert.equal(eligibleForCheckIn(entry(), CTX), true)
  assert.equal(eligibleForCheckIn(entry([goalRow()]), CTX), true) // last one 20 days ago
})

void test('due: each rule', () => {
  assert.equal(eligibleForCheckIn(entry([], player(1, 'full', { isMember: false })), CTX), false)
  assert.equal(eligibleForCheckIn(entry([], player(1, 'full', { discordId: null })), CTX), false)
  assert.equal(eligibleForCheckIn(entry([], player(1, 'out')), CTX), false)
  assert.equal(eligibleForCheckIn(entry([], player(1, 'easy')), CTX), true)
  // an open goal (proposed or active) blocks a second one
  for (const status of ['proposed', 'active'] as const) {
    assert.equal(eligibleForCheckIn(entry([goalRow({ status })]), CTX), false)
  }
  // 14 days between check-ins (a goal posted 13 days ago blocks, 15 days ago does not)
  const posted = (daysAgo: number) => goalRow({ proposedAt: iso(T0 - daysAgo * DAY) })
  assert.equal(eligibleForCheckIn(entry([posted(13)]), CTX), false)
  assert.equal(eligibleForCheckIn(entry([posted(15)]), CTX), true)
  // three a season
  assert.equal(
    eligibleForCheckIn(
      entry([posted(60), posted(45), posted(30)].map((g, i) => ({ ...g, id: i + 1 }))),
      CTX,
    ),
    false,
  )
  // an expired pitch that never got a thread does not use up the rhythm (after the retry wait)
  const dead = goalRow({ status: 'expired', threadId: null, proposedAt: iso(T0 - 2 * HOUR) })
  assert.equal(eligibleForCheckIn(entry([dead]), CTX), true)
  // ...but it is not retried within the hour
  const fresh = goalRow({
    status: 'expired',
    threadId: null,
    proposedAt: iso(T0 - GOAL_RETRY_MS / 2),
  })
  assert.equal(eligibleForCheckIn(entry([fresh]), CTX), false)
})

void test("due: in a trial only the operator's own player", () => {
  const trial = { ...CTX, mode: 'trial' as const }
  assert.equal(eligibleForCheckIn(entry([], player(1)), trial), false)
  assert.equal(
    eligibleForCheckIn(entry([], player(1, 'full', { discordId: GM_USER })), trial),
    true,
  )
})

void test('recent games: 3 or more counted games in the last 14 days', () => {
  assert.equal(hasRecentGames(games(3, { lastDaysAgo: 1 }), NOW), true)
  assert.equal(hasRecentGames(games(2, { lastDaysAgo: 1 }), NOW), false)
  assert.equal(hasRecentGames(games(10, { lastDaysAgo: 15 }), NOW), false)
  assert.equal(hasRecentGames(games(3, { lastDaysAgo: 11 }), NOW), true)
})

void test('order: the longest wait first, then the lowest id', () => {
  const a = entry([goalRow({ proposedAt: iso(T0 - 20 * DAY) })], player(3))
  const b = entry([], player(2))
  const c = entry([goalRow({ proposedAt: iso(T0 - 30 * DAY) })], player(1))
  const d = entry([], player(4))
  assert.deepEqual(
    dueOrder([a, b, c, d]).map((e) => e.player.id),
    [2, 4, 1, 3],
  )
})

void test('the Edmonton day and the daily count (the containers run UTC)', () => {
  assert.equal(edmontonDay(new Date('2026-12-10T05:30:00Z')), '2026-12-09') // 22:30 MST the day before
  assert.equal(edmontonDay(new Date('2026-12-10T07:30:00Z')), '2026-12-10')
  const e = entry([
    goalRow({ id: 1, proposedAt: iso(T0 - HOUR) }),
    goalRow({ id: 2, proposedAt: iso(T0 - 2 * HOUR), threadId: null }), // never posted: not counted
    goalRow({ id: 3, proposedAt: iso(T0 - 2 * DAY) }),
  ])
  assert.equal(checkInsToday([e], NOW), 1)
})

// ── the norm and the choice ──────────────────────────────────────────────────

void test("norm: his per game numbers, his share of the club's games, the role pim rate", () => {
  const mine = games(6, { goals: 1, assists: 2, pim: 2 })
  const mate = games(10, { goals: 0, assists: 1, pim: 0 }).map((g, i) => ({
    ...g,
    playedAt: iso(T0 - (10 - i) * DAY),
  }))
  const built = buildNorm(
    1,
    new Map([
      [1, mine],
      [2, mate],
    ]),
  )
  assert.ok(built !== null)
  assert.equal(built.role, 'skater')
  assert.equal(built.norm.games, 6)
  assert.equal(built.norm.goalsPerGame, 1)
  assert.equal(built.norm.pointsPerGame, 3)
  assert.equal(built.norm.pimPerGame, 2)
  assert.equal(built.norm.clubPimPerGame, 12 / 16) // both are forwards: 12 pim in 16 games
  assert.ok(built.norm.playedShare > 0 && built.norm.playedShare < 1)
  assert.deepEqual(built.norm.groupShares, { F: 1, D: 0, G: 0 })
  assert.equal(buildNorm(9, new Map([[1, mine]])), null)
})

void test('norm: a goalie has a save percentage and the goalie role', () => {
  const g = games(5, { position: 'G', saves: 27, shotsAgainst: 30 })
  const built = buildNorm(1, new Map([[1, g]]))
  assert.ok(built !== null)
  assert.equal(built.role, 'goalie')
  assert.equal(built.norm.savePct, 0.9)
})

void test('choice: a first goal is a production goal; the next one starts further on and never repeats the last', () => {
  const g = games(8, { goals: 1, assists: 1, pim: 3 })
  const built = buildNorm(1, new Map([[1, g]]))
  assert.ok(built !== null)
  const first = chooseGoalSpec({ ...built, previous: [] })
  assert.equal(first?.kind, 'points_pg')
  assert.equal(first?.target, 2.1)
  const again = chooseGoalSpec({ ...built, previous: [goalRow({ kind: 'points_pg' })] })
  assert.notEqual(again?.kind, 'points_pg')
  // same input, same output
  assert.deepEqual(chooseGoalSpec({ ...built, previous: [] }), first)
  // a goalie: the only fitting kind is save_pct, and it repeats rather than give nothing
  const gk = buildNorm(1, new Map([[1, games(5, { position: 'G', saves: 27, shotsAgainst: 30 })]]))
  assert.ok(gk !== null)
  assert.equal(chooseGoalSpec({ ...gk, previous: [] })?.kind, 'save_pct')
  assert.equal(
    chooseGoalSpec({ ...gk, previous: [goalRow({ kind: 'save_pct' })] })?.kind,
    'save_pct',
  )
})

// ── the pass: a new check-in ─────────────────────────────────────────────────

const pitchGoal = (r: ReturnType<typeof rig>): GoalRow => {
  const g = r.fake.goalsAll.at(-1)
  assert.ok(g !== undefined)
  return g
}

void test('check-in: the goal is claimed, then the starter, the thread and the pitch with Accept are posted', async () => {
  const r = rig()
  const p = player(1)
  r.fake.add(p)
  await goalPass(r.deps, NOW)

  const g = pitchGoal(r)
  assert.equal(r.fake.goalsAll.length, 1)
  assert.equal(g.status, 'proposed')
  assert.equal(g.setter, 'ray')
  assert.equal(g.kind, 'points_pg')
  assert.equal((g.spec as GoalSpec).target, 2.1)
  assert.equal(g.clubSeasonId, SEASON.id)

  const [starter, pitch] = r.fops.sent
  assert.equal(starter?.bot, 'ray')
  assert.equal(starter?.channelId, CHANNEL)
  assert.ok(starter?.msg.content.startsWith(`<@${p.discordId}>`))
  assert.deepEqual(starter?.msg.allowed_mentions, { parse: [], users: [p.discordId] })
  assert.equal(r.fops.threads.length, 1)
  assert.equal(r.fops.threads[0]?.name, 'Season goal: Player A')
  assert.equal(r.fops.threads[0]?.messageId, starter?.id)
  assert.equal(g.threadId, r.fops.threads[0]?.id)
  assert.equal(pitch?.channelId, g.threadId)
  assert.equal(pitch?.bot, 'ray')
  assert.match(pitch?.msg.content ?? '', /2\.1 points a game over the next 8 games/)
  assert.match(pitch?.msg.content ?? '', /Accept/)
  assert.deepEqual(pitch?.msg.components, [
    {
      type: 1,
      components: [{ type: 2, style: 1, label: 'Accept', custom_id: goalAcceptId(g.id) }],
    },
  ])
  assert.deepEqual(pitch?.msg.allowed_mentions, { parse: [] })
  // the site name is the name; the gamertag is nowhere (thread name, starter, pitch)
  const everything = JSON.stringify([r.fops.sent, r.fops.threads])
  assert.ok(!everything.includes(p.gamertag), everything)
})

void test('check-in: a second pass posts nothing more (the goal is open)', async () => {
  const r = rig()
  r.fake.add(player(1))
  await goalPass(r.deps, NOW)
  const sent = r.fops.sent.length
  r.clock.now += 20 * 60_000
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fops.sent.length, sent)
  assert.equal(r.fake.goalsAll.length, 1)
})

void test('check-in: Ray sets the stat goal even on a deal of $10M or more; Hal does not pitch or join', async () => {
  const r = rig()
  r.fake.add(player(1), 10_000_000)
  await goalPass(r.deps, NOW)
  const g = pitchGoal(r)
  assert.equal(g.setter, 'ray')
  assert.equal(r.fops.sent.at(-1)?.bot, 'ray')
  assert.ok(!r.fops.sent.some((s) => s.bot === 'hal'))
  assert.deepEqual(r.fops.joins, [])
})

void test('check-in: Bunk sets a role goal when a fact supports it', async () => {
  const r = rig()
  const mixed = [...games(4, { position: 'F' }), ...games(2, { position: 'D' })].map((g, i) => ({
    ...g,
    playedAt: iso(T0 - (6 - i) * DAY),
  }))
  r.fake.add(player(1), 4_000_000, mixed)
  r.fake.seed({ playerId: 1, status: 'met', proposedAt: iso(T0 - 20 * DAY), kind: 'goals_total' })
  await goalPass(r.deps, NOW)
  const g = pitchGoal(r)
  assert.equal(g.kind, 'position')
  assert.equal(g.setter, 'bunk')
  assert.equal(r.fops.sent.at(-1)?.bot, 'bunk')
})

void test('check-in: nothing when the switch is OFF, and only one read happens', async () => {
  const r = rig()
  r.fake.add(player(1))
  r.fake.settings.goalsOn = false
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 0)
  assert.equal(r.fops.sent.length, 0)
  assert.deepEqual(r.fake.calls, ['getSettings'])
})

void test('check-in: "Leave me out" gets nothing, "Go easy" gets a goal', async () => {
  const r = rig()
  r.fake.add(player(1, 'out'))
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 0)
  assert.equal(r.fops.sent.length, 0)

  const e = rig()
  e.fake.add(player(1, 'easy'))
  await goalPass(e.deps, NOW)
  assert.equal(e.fake.goalsAll.length, 1)
})

void test('check-in: fewer than 3 games in the last 14 days, no goal', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, games(2))
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 0)
  const s = rig()
  s.fake.add(player(1), 4_000_000, games(6, { lastDaysAgo: 16 }))
  await goalPass(s.deps, NOW)
  assert.equal(s.fake.goalsAll.length, 0)
})

void test("check-in: in a trial only the operator's player gets a thread", async () => {
  const r = rig()
  r.deps.config = { ...r.deps.config, mode: 'trial' }
  r.fake.add(player(1))
  r.fake.add(player(2, 'full', { discordId: GM_USER }))
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 1)
  assert.equal(r.fake.goalsAll[0]?.playerId, 2)
})

void test('check-in: one new thread a pass, three a day for the club', async () => {
  const r = rig()
  for (const id of [1, 2, 3, 4, 5]) r.fake.add(player(id))
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 1)
  assert.equal(r.fake.goalsAll[0]?.playerId, 1) // lowest id first
  for (let i = 0; i < 6; i++) {
    r.clock.now += 20 * 60_000
    await goalPass(r.deps, new Date(r.clock.now))
  }
  assert.equal(r.fake.goalsAll.length, CHECKIN_DAILY_MAX)
  assert.equal(r.fops.threads.length, CHECKIN_DAILY_MAX)
})

void test('check-in: a player who just had one is passed over for the next in line', async () => {
  const r = rig()
  r.fake.add(player(1))
  r.fake.add(player(2))
  r.fake.seed({ playerId: 1, status: 'met', proposedAt: iso(T0 - 5 * DAY) })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.at(-1)?.playerId, 2)
})

// ── failures: claim before post, never double ────────────────────────────────

void test('failure: a post that fails releases the claim, posts nothing twice, and waits an hour', async () => {
  const r = rig()
  r.fake.add(player(1))
  r.fops.failing.add('send')
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 1)
  assert.equal(r.fake.goalsAll[0]?.status, 'expired')
  assert.equal(r.fake.goalsAll[0]?.threadId, null)
  assert.equal(r.fops.sent.length, 0)

  r.fops.failing.clear()
  r.clock.now += 20 * 60_000
  await goalPass(r.deps, new Date(r.clock.now)) // inside the hour: no retry
  assert.equal(r.fake.goalsAll.length, 1)
  r.clock.now += GOAL_RETRY_MS
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fake.goalsAll.length, 2)
  assert.equal(r.fake.goalsAll[1]?.status, 'proposed')
  assert.equal(r.fops.threads.length, 1)
})

void test('failure: a thread that cannot start releases the claim; a failed pitch keeps the thread and expires the goal', async () => {
  const a = rig()
  a.fake.add(player(1))
  a.fops.failing.add('thread')
  await goalPass(a.deps, NOW)
  assert.equal(a.fake.goalsAll[0]?.status, 'expired')

  const b = rig()
  b.fake.add(player(1))
  b.fops.failSendAfter = 1 // the starter goes out, the pitch does not
  await goalPass(b.deps, NOW)
  assert.equal(b.fake.goalsAll[0]?.status, 'expired')
  assert.notEqual(b.fake.goalsAll[0]?.threadId, null) // it counts: a thread exists
  assert.equal(b.fops.sent.length, 1)
})

void test('failure: a claim that never got a thread expires after ten minutes, and blocks until then', async () => {
  const r = rig()
  r.fake.add(player(1))
  const g = r.fake.seed({ playerId: 1, threadId: null, proposedAt: iso(T0 - 5 * 60_000) })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'proposed')
  assert.equal(r.fake.goalsAll.length, 1)
  r.clock.now = T0 + GOAL_STALE_CLAIM_MS
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fake.goal(g.id).status, 'expired')
  assert.equal(r.fops.sent.length, 0) // nothing was posted for it, ever
})

void test('failure: a pass whose read fails writes nothing and does not throw', async () => {
  for (const name of [
    'listOpenGoalsForCheck',
    'listApprovedContracts',
    'getClubSeason',
    'getSettings',
  ]) {
    const r = rig()
    r.fake.add(player(1))
    r.fake.seed({ playerId: 1, status: 'active', fromAt: iso(T0 - 25 * DAY), threadId: 'th' })
    r.fake.failing.add(name)
    await goalPass(r.deps, NOW)
    assert.equal(r.fops.sent.length, 0, name)
    assert.equal(
      r.fake.calls.filter((c) => c === 'insertGoal' || c === 'applyGoalChecks').length,
      0,
      name,
    )
    assert.equal(r.fake.goalsAll.length, 1, name)
    assert.equal(r.fake.goalsAll[0]?.status, 'active', name)
  }
})

void test('failure: a log line says what failed, once, and again when it recovers', async () => {
  const r = rig()
  r.deps.state = { last: '' }
  r.fake.add(player(1))
  r.fake.failing.add('listApprovedContracts')
  await goalPass(r.deps, NOW)
  await goalPass(r.deps, NOW)
  assert.equal(r.logs.filter((l) => l.includes('pass failed')).length, 1)
  r.fake.failing.clear()
  await goalPass(r.deps, NOW)
  assert.ok(r.logs.some((l) => l.includes('running again')))
})

// ── money ────────────────────────────────────────────────────────────────────

void test('money: a spend stop pauses new check-ins without an error, logged once', async () => {
  const r = rig()
  r.deps.state = { last: '' }
  r.fake.add(player(1))
  r.fake.monthSpent = 10 // the month cap
  await goalPass(r.deps, NOW)
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 0)
  assert.equal(r.fops.sent.length, 0)
  assert.equal(r.logs.filter((l) => l.includes('paused: spend stop (month_cap)')).length, 1)
  assert.equal(r.model.count(), 0)
})

void test('money: the news limit pauses new check-ins at 80%', async () => {
  const r = rig()
  r.fake.add(player(1))
  r.fake.news = { usd: 79.97, limitUsd: 100 }
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goalsAll.length, 0)
})

void test('pitch: a model line that passes the checks and the review is posted, and the money is booked', async () => {
  const model = scriptedModel(
    {
      line: 'Player A, your target is 2.1 points a game over the next 8 games. Press Accept, or name your own number.',
    },
    { ok: true, problems: [] },
  )
  const r = rig(model)
  r.fake.add(player(1))
  await goalPass(r.deps, NOW)
  assert.equal(
    r.fops.sent.at(-1)?.msg.content,
    'Player A, your target is 2.1 points a game over the next 8 games. Press Accept, or name your own number.',
  )
  const g = pitchGoal(r)
  assert.equal(r.fake.spendRows.length, 2)
  assert.ok(r.fake.spendRows.every((s) => s.kind === 'goal' && s.refId === g.id))
  assert.equal(r.fake.usageRows.length, 2)
})

void test('pitch: a model line with an invented number is replaced by the fixed line', async () => {
  const model = scriptedModel(
    { line: 'Player A, I want 3.7 points a game over the next 8 games. Press Accept.' },
    { line: 'Player A, I want 3.7 points a game over the next 8 games. Press Accept.' },
  )
  const r = rig(model)
  r.fake.add(player(1))
  await goalPass(r.deps, NOW)
  const text = r.fops.sent.at(-1)?.msg.content ?? ''
  assert.ok(!text.includes('3.7'))
  assert.match(text, /2\.1 points a game/)
})

// ── results ──────────────────────────────────────────────────────────────────

const activeGoal = (r: ReturnType<typeof rig>, over: Partial<GoalRow> = {}): GoalRow =>
  r.fake.seed({
    playerId: 1,
    status: 'active',
    fromAt: iso(T0 - 10 * DAY),
    proposedAt: iso(T0 - 11 * DAY),
    threadId: 'thread-goal',
    ...over,
  })

function resultRig(
  press: 'full' | 'easy' | 'out',
  perGame: { goals?: number; assists?: number },
  n = 8,
  goalOver: Partial<GoalRow> = {},
) {
  const r = rig()
  r.fake.add(player(1, press), 4_000_000, games(n, { ...perGame, lastDaysAgo: 1 }))
  const g = activeGoal(r, goalOver)
  return { r, g }
}

void test('result: met, partly, missed each close once, post one line by the setter, and give the good will of design 5.6', async () => {
  const cases: [string, { goals: number; assists: number }, RegExp, number][] = [
    ['met', { goals: 1, assists: 2 }, /You said you would do it/, 1],
    ['partly', { goals: 1, assists: 1 }, /Close, Player A/, 0], // 2.0 of 2.1
    ['missed', { goals: 0, assists: 1 }, /did not get there this time/, -1],
  ]
  for (const [status, perGame, say, delta] of cases) {
    const { r, g } = resultRig('full', perGame)
    await goalPass(r.deps, NOW)
    assert.equal(r.fake.goal(g.id).status, status, status)
    const posts = r.fops.inThread('thread-goal')
    assert.equal(posts.length, 1, status)
    assert.equal(posts[0]?.bot, 'ray')
    assert.match(posts[0]?.msg.content ?? '', say)
    assert.equal(goalResultGoodwill(r.fake.goal(g.id).status as 'met' | 'partly' | 'missed'), delta)
    // a second pass: closed, never posted again
    await goalPass(r.deps, new Date(T0 + 20 * 60_000))
    assert.equal(r.fops.inThread('thread-goal').length, 1, status)
  }
})

void test('result: the evidence is stored on the goal', async () => {
  const { r, g } = resultRig('full', { goals: 1, assists: 2 })
  await goalPass(r.deps, NOW)
  const res = r.fake.goal(g.id).result as { actual: number; games: number; endedBy: string }
  assert.equal(res.actual, 3)
  assert.equal(res.games, 8)
  assert.equal(res.endedBy, 'games')
})

void test('result: the setter of the goal speaks (Bunk for a role goal)', async () => {
  const { r } = resultRig('full', { goals: 1, assists: 2 }, 8, {
    setter: 'bunk',
    kind: 'games_played',
    spec: { ...SPEC, kind: 'games_played', target: 4 },
  })
  await goalPass(r.deps, NOW)
  const post = r.fops.inThread('thread-goal')[0]
  assert.equal(post?.bot, 'bunk')
  assert.match(post?.msg.content ?? '', /Good\. Do it again tomorrow/)
})

void test('result: "Go easy" gets no criticism', async () => {
  const { r, g } = resultRig('easy', { goals: 0, assists: 1 })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'missed')
  const text = r.fops.inThread('thread-goal')[0]?.msg.content ?? ''
  assert.equal(text, 'Not this time. We set another.')
  assert.ok(!/did not get there|not good enough|expected more/i.test(text))
})

void test('result: "Leave me out" voids the goal and posts nothing, with no model call', async () => {
  const { r, g } = resultRig('out', { goals: 1, assists: 2 })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'void')
  assert.equal(r.fake.goal(g.id).result, null)
  assert.equal(r.fops.sent.length, 0)
  assert.equal(r.model.count(), 0)
})

void test('result: a player who turns on "Leave me out" mid-window has his open goals voided, even a pitch he never answered', async () => {
  const r = rig()
  r.fake.add(player(1, 'out'))
  const proposed = r.fake.seed({ playerId: 1 })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(proposed.id).status, 'void')
  assert.equal(r.fops.sent.length, 0)
})

void test('result: too few games is void: the setter says it closed with no result and no penalty, once, with no model call', async () => {
  const { r, g } = resultRig('full', { goals: 3, assists: 3 }, 2, {
    fromAt: iso(T0 - 22 * DAY),
    proposedAt: iso(T0 - 23 * DAY),
  })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'void')
  const posts = r.fops.inThread('thread-goal')
  assert.equal(posts.length, 1)
  assert.match(
    posts[0]?.msg.content ?? '',
    /too few games to count.*closed with no result and no penalty/,
  )
  assert.equal(r.model.count(), 0)
  await goalPass(r.deps, NOW)
  assert.equal(r.fops.inThread('thread-goal').length, 1, 'never twice')
})

void test('result: a window still running stays open and says nothing', async () => {
  const { r, g } = resultRig('full', { goals: 1, assists: 2 }, 4)
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'active')
  assert.equal(r.fops.sent.length, 0)
})

void test('result: a result line is posted only for the goal this call closed', async () => {
  const { r, g } = resultRig('full', { goals: 1, assists: 2 })
  // Another process closed it between the read and the write: the guarded write changes nothing.
  const real = r.fake.store.applyGoalChecks
  r.fake.store.applyGoalChecks = async (u) => {
    r.fake.goal(g.id).status = 'met'
    return real(u)
  }
  await goalPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)
})

void test('result: a spend stop turns the result line into a fixed line, it is never lost', async () => {
  const { r, g } = resultRig('full', { goals: 1, assists: 2 })
  r.fake.monthSpent = 10
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'met')
  assert.match(r.fops.inThread('thread-goal')[0]?.msg.content ?? '', /You said you would do it/)
  assert.equal(r.model.count(), 0)
})

void test('result: a failed write closes nothing and posts nothing', async () => {
  const { r, g } = resultRig('full', { goals: 1, assists: 2 })
  r.fake.failing.add('applyGoalChecks')
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'active')
  assert.equal(r.fops.sent.length, 0)
})

void test('result: a failed post after the close is logged and never retried', async () => {
  const { r, g } = resultRig('full', { goals: 1, assists: 2 })
  r.fops.failing.add('send')
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'met')
  r.fops.failing.clear()
  await goalPass(r.deps, new Date(T0 + 20 * 60_000))
  assert.equal(r.fops.inThread('thread-goal').length, 0)
})

// ── reminder and expiry ──────────────────────────────────────────────────────

void test('reminder: one after 48 hours, then the goal expires 48 hours later with no post and no penalty', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, games(6))
  const g = r.fake.seed({
    playerId: 1,
    proposedAt: iso(T0 - GOAL_REMIND_MS - HOUR),
    threadId: 'th',
  })
  await goalPass(r.deps, NOW)
  const posts = r.fops.inThread('th')
  assert.equal(posts.length, 1)
  assert.equal(posts[0]?.bot, 'ray')
  assert.match(posts[0]?.msg.content ?? '', /Press Accept, or name your own number/)
  assert.equal(r.fake.goal(g.id).status, 'proposed')

  // the same pass again: no second reminder
  r.clock.now += 20 * 60_000
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fops.inThread('th').length, 1)

  r.clock.now = T0 + GOAL_EXPIRE_AFTER_REMIND_MS
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fake.goal(g.id).status, 'expired')
  // one closing line from the setter: the goal is off the table, no penalty
  const after = r.fops.inThread('th')
  assert.equal(after.length, 2)
  assert.equal(after[1]?.bot, 'ray')
  assert.match(after[1]?.msg.content ?? '', /off the table.*costs you nothing/)
  assert.equal(r.model.count(), 0)
  assert.equal(goalResultGoodwill('void'), 0) // an expired pitch is not even a closed result: no good will
  // never twice
  r.clock.now += 20 * 60_000
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fops.inThread('th').length, 2)
})

void test('expiry: Ray closes a pitch that went unanswered, in the site name; old rows set by Hal still close', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, games(6))
  const g = r.fake.seed({
    playerId: 1,
    setter: 'ray',
    proposedAt: iso(T0 - 120 * HOUR),
    threadId: 'th',
    result: { remindedAt: iso(T0 - GOAL_EXPIRE_AFTER_REMIND_MS - HOUR) },
  })
  await goalPass(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'expired')
  assert.equal(r.fops.inThread('th')[0]?.bot, 'ray')
  assert.ok(!JSON.stringify(r.fops.sent).includes(player(1).gamertag))
})

void test('expiry: Hal and Bunk close in their own voice; "Leave me out" gets no line; a failed post is not repeated', async () => {
  const hal = rig()
  hal.fake.add(player(1), 10_000_000, games(6))
  const g = hal.fake.seed({
    playerId: 1,
    setter: 'hal',
    proposedAt: iso(T0 - 120 * HOUR),
    threadId: 'th',
    result: { remindedAt: iso(T0 - GOAL_EXPIRE_AFTER_REMIND_MS - HOUR) },
  })
  await goalPass(hal.deps, NOW)
  assert.equal(hal.fake.goal(g.id).status, 'expired')
  assert.equal(hal.fops.inThread('th')[0]?.bot, 'hal')
  assert.match(hal.fops.inThread('th')[0]?.msg.content ?? '', /off the table.*no penalty/i)

  const bunk = rig()
  bunk.fake.add(player(1), 4_000_000, games(6))
  bunk.fake.seed({
    playerId: 1,
    setter: 'bunk',
    proposedAt: iso(T0 - 120 * HOUR),
    threadId: 'th',
    result: { remindedAt: iso(T0 - GOAL_EXPIRE_AFTER_REMIND_MS - HOUR) },
  })
  await goalPass(bunk.deps, NOW)
  assert.equal(bunk.fops.inThread('th')[0]?.bot, 'bunk')

  const out = rig()
  out.fake.add(player(1, 'out'), 4_000_000, games(6))
  out.fake.seed({
    playerId: 1,
    proposedAt: iso(T0 - 120 * HOUR),
    threadId: 'th',
    result: { remindedAt: iso(T0 - GOAL_EXPIRE_AFTER_REMIND_MS - HOUR) },
  })
  await goalPass(out.deps, NOW)
  assert.equal(out.fops.sent.length, 0)

  const fail = rig()
  fail.fake.add(player(1), 4_000_000, games(6))
  const f = fail.fake.seed({
    playerId: 1,
    proposedAt: iso(T0 - 120 * HOUR),
    threadId: 'th',
    result: { remindedAt: iso(T0 - GOAL_EXPIRE_AFTER_REMIND_MS - HOUR) },
  })
  fail.fops.failing.add('send')
  await goalPass(fail.deps, NOW)
  assert.equal(fail.fake.goal(f.id).status, 'expired', 'claimed before the post')
  fail.fops.failing.clear()
  await goalPass(fail.deps, new Date(fail.clock.now + 20 * 60_000))
  assert.equal(fail.fops.inThread('th').length, 0)
})

void test('reminder: nothing before 48 hours; nothing for "Leave me out"; Hal and Bunk remind in their own voice', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, games(6))
  r.fake.seed({ playerId: 1, proposedAt: iso(T0 - 40 * HOUR), threadId: 'th' })
  await goalPass(r.deps, NOW)
  assert.equal(r.fops.sent.length, 0)

  const out = rig()
  out.fake.add(player(1, 'out'))
  out.fake.seed({ playerId: 1, proposedAt: iso(T0 - 60 * HOUR), threadId: 'th' })
  await goalPass(out.deps, NOW)
  assert.equal(out.fops.sent.length, 0)

  const hal = rig()
  hal.fake.add(player(1), 10_000_000, games(6))
  hal.fake.seed({ playerId: 1, setter: 'hal', proposedAt: iso(T0 - 60 * HOUR), threadId: 'th' })
  await goalPass(hal.deps, NOW)
  assert.equal(hal.fops.inThread('th')[0]?.bot, 'hal')
  assert.match(hal.fops.inThread('th')[0]?.msg.content ?? '', /I am waiting/)
})

void test('reminder: the marker is written before the post (a failed post is not repeated)', async () => {
  const r = rig()
  r.fake.add(player(1))
  const g = r.fake.seed({ playerId: 1, proposedAt: iso(T0 - 60 * HOUR), threadId: 'th' })
  r.fops.failing.add('send')
  await goalPass(r.deps, NOW)
  assert.ok((r.fake.goal(g.id).result as { remindedAt?: string }).remindedAt !== undefined)
  r.fops.failing.clear()
  r.clock.now += 20 * 60_000
  await goalPass(r.deps, new Date(r.clock.now))
  assert.equal(r.fops.inThread('th').length, 0)
})

// ── the deadline hook ────────────────────────────────────────────────────────

void test('deadline scoring: an active goal is scored now, with the games so far', async () => {
  const hit = rig()
  hit.fake.add(player(1), 4_000_000, games(4, { goals: 1, assists: 2 }))
  const g = activeGoal(hit)
  assert.equal(await scoreOpenGoalsAt(hit.deps, NOW), 1)
  assert.equal(hit.fake.goal(g.id).status, 'met')
  assert.equal(hit.fops.inThread('thread-goal').length, 1)

  const miss = rig()
  miss.fake.add(player(1), 4_000_000, games(4, { goals: 0, assists: 1 }))
  const m = activeGoal(miss)
  await scoreOpenGoalsAt(miss.deps, NOW)
  assert.equal(miss.fake.goal(m.id).status, 'missed')
})

void test('deadline scoring: fewer than 3 games is void and the setter says so; a pitch nobody accepted is left alone', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, games(2, { goals: 2, assists: 2 }))
  const g = activeGoal(r)
  const open = r.fake.seed({ playerId: 1, status: 'proposed', threadId: 'p' })
  await scoreOpenGoalsAt(r.deps, NOW)
  assert.equal(r.fake.goal(g.id).status, 'void')
  assert.equal(r.fops.sent.length, 1)
  assert.match(r.fops.inThread('thread-goal')[0]?.msg.content ?? '', /goal is closed/)
  assert.equal(r.fops.inThread('p').length, 0)
  assert.equal(r.fake.goal(open.id).status, 'proposed')
})

void test('deadline scoring: a second call closes nothing; the switch OFF or a failed read does nothing', async () => {
  const r = rig()
  r.fake.add(player(1), 4_000_000, games(4, { goals: 1, assists: 2 }))
  activeGoal(r)
  assert.equal(await scoreOpenGoalsAt(r.deps, NOW), 1)
  assert.equal(await scoreOpenGoalsAt(r.deps, NOW), 0)
  assert.equal(r.fops.sent.length, 1)

  const off = rig()
  off.fake.add(player(1), 4_000_000, games(4))
  const g = activeGoal(off)
  off.fake.settings.goalsOn = false
  assert.equal(await scoreOpenGoalsAt(off.deps, NOW), 0)
  assert.equal(off.fake.goal(g.id).status, 'active')

  const bad = rig()
  bad.fake.add(player(1), 4_000_000, games(4))
  const b = activeGoal(bad)
  bad.fake.failing.add('loadGoalEvidence')
  assert.equal(await scoreOpenGoalsAt(bad.deps, NOW), 0)
  assert.equal(bad.fake.goal(b.id).status, 'active')
})

// ── the service step ─────────────────────────────────────────────────────────

void test('the step needs the goals switch, and does nothing until the Discord side is up', async () => {
  const r = rig()
  r.fake.add(player(1))
  let deps: typeof r.deps | null = null
  const step = createGoalPassStep(
    () => deps,
    () => NOW,
  )
  assert.equal(step.name, 'goals')
  assert.equal(step.needs, 'goalsOn')
  await step.run(r.fake.settings)
  assert.equal(r.fake.goalsAll.length, 0)
  deps = r.deps
  await step.run(r.fake.settings)
  assert.equal(r.fake.goalsAll.length, 1)
})

void test('the contract used for the setter is the current approved deal', () => {
  assert.equal(contract(1, FO_LIMITS.halDealCapHit).capHit, 10_000_000)
})

void test('stats numbers in the game list are not mutated by a pass', async () => {
  const r = rig()
  const g: CountedGame[] = games(6)
  const before = JSON.stringify(g)
  r.fake.add(player(1), 4_000_000, g)
  await goalPass(r.deps, NOW)
  assert.equal(JSON.stringify(g), before)
})

void test('the step runs one pass per 15 minutes, however often the loop polls', async () => {
  const r = rig()
  r.fake.add(player(1))
  let at = T0
  const step = createGoalPassStep(
    () => r.deps,
    () => new Date(at),
  )
  await step.run(r.fake.settings)
  const reads = r.fake.calls.length
  assert.ok(reads > 0)
  at += 15_000
  await step.run(r.fake.settings)
  at += 14 * 60_000
  await step.run(r.fake.settings)
  assert.equal(r.fake.calls.length, reads) // nothing was read: the pass did not run
  at = T0 + GOAL_PASS_INTERVAL_MS
  await step.run(r.fake.settings)
  assert.ok(r.fake.calls.length > reads)
})
