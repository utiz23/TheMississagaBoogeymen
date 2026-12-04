import test from 'node:test'
import assert from 'node:assert/strict'
import type { GoalSpec } from '@eanhl/db/front-office'
import type { MessageInput } from '../press/gateway.ts'
import { goalAcceptId } from './gateway.ts'
import {
  GOAL_CLOSED_TEXT,
  GOAL_NOT_YOURS_TEXT,
  actualForFact,
  createGoalInteractions,
  goalFact,
  goalThreadName,
  parseCounter,
} from './goals-flow.ts'
import { DAY, SPEC, T0, iso, player, rig, scriptedModel, games } from './goals-fixtures.ts'

const THREAD = 'thread-seed'

function setup(pressLevel: 'full' | 'easy' | 'out' = 'full') {
  const r = rig()
  const p = player(1, pressLevel)
  r.fake.add(p)
  const goal = r.fake.seed({ playerId: 1 })
  const flow = createGoalInteractions(r.deps)
  const msg = (text: string, userId = p.discordId ?? '', over: Partial<MessageInput> = {}) =>
    ({
      channelId: THREAD,
      guildId: '111111111111111111',
      userId,
      userIsBot: false,
      isPlain: true,
      inThread: true,
      text,
      messageId: 'm1',
      ...over,
    }) satisfies MessageInput
  return { r, p, goal, flow, msg }
}

// ── pure helpers ─────────────────────────────────────────────────────────────

void test('goalFact copies the spec and the thread name holds the gamertag', () => {
  const f = goalFact({ ...SPEC, group: 'D' }, 2.5)
  assert.deepEqual(f, {
    kind: 'points_pg',
    target: 2.1,
    games: 8,
    days: 21,
    group: 'D',
    actual: 2.5,
  })
  assert.equal(goalFact(SPEC).actual, undefined)
  assert.equal(goalThreadName('Player A'), 'Season goal: Player A')
  assert.ok(goalThreadName('x'.repeat(300)).length <= 100)
})

void test('actualForFact: rates to 3 places, per game to 2, a position goal counts games', () => {
  const base = {
    target: 1,
    games: 8,
    goals: 0,
    assists: 0,
    points: 0,
    pim: 0,
    saves: 0,
    shotsAgainst: 0,
    groupGames: { F: 0, D: 0, G: 0 },
    endedBy: 'games' as const,
  }
  assert.equal(actualForFact({ ...base, kind: 'save_pct', games: 8, actual: 0.91234 }, 8), 0.912)
  assert.equal(actualForFact({ ...base, kind: 'points_pg', actual: 1.8571 }, 8), 1.86)
  assert.equal(actualForFact({ ...base, kind: 'position', actual: 0.625 }, 8), 5)
  assert.equal(actualForFact({ ...base, kind: 'pim_max', actual: 7 }, 8), 7)
  assert.equal(actualForFact({ ...base, kind: 'goals_total', actual: null }, 8), null)
})

void test('parseCounter: one number only, read by the kind of goal', () => {
  const spec = (kind: GoalSpec['kind'], target = 5, group?: GoalSpec['group']): GoalSpec => ({
    ...SPEC,
    kind,
    target,
    ...(group === undefined ? {} : { group }),
  })
  assert.equal(parseCounter('how about 2.4 a game', spec('points_pg')), 2.4)
  assert.equal(parseCounter('2,4', spec('points_pg')), 2.4)
  assert.equal(parseCounter('make it 7 goals', spec('goals_total')), 7)
  assert.equal(parseCounter('7.5 goals', spec('goals_total')), null)
  assert.equal(parseCounter('I want .925', spec('save_pct', 0.9)), 0.925)
  assert.equal(parseCounter('92%', spec('save_pct', 0.9)), 0.92)
  assert.equal(parseCounter('925', spec('save_pct', 0.9)), 0.925)
  assert.equal(parseCounter('0.95', spec('save_pct', 0.9)), 0.95)
  assert.equal(parseCounter('5 of 8', spec('position', 0.75, 'D')), null) // two numbers
  assert.equal(parseCounter('5', spec('position', 0.75, 'D')), 5 / 8)
  assert.equal(parseCounter('9', spec('position', 0.75, 'D')), null) // more than the window
  assert.equal(parseCounter('0', spec('position', 0.75, 'D')), null)
  assert.equal(parseCounter('6', spec('games_played', 6)), 6)
  assert.equal(parseCounter('9', spec('games_played', 6)), null)
  assert.equal(parseCounter('4 pim', spec('pim_max', 10)), 4)
  assert.equal(parseCounter('0', spec('pim_max', 10)), 0)
  // none or many numbers: not a counter
  assert.equal(parseCounter('sounds good', spec('points_pg')), null)
  assert.equal(parseCounter('1.8 or 2.0', spec('points_pg')), null)
  // the same number twice is still one number
  assert.equal(parseCounter('2.4, yes 2.4', spec('points_pg')), 2.4)
  assert.equal(parseCounter('-3', spec('goals_total')), null)
  assert.equal(parseCounter('1e9', spec('goals_total')), null)
  assert.equal(parseCounter('x'.repeat(5000) + ' 4', spec('goals_total')), null)
})

// ── the Accept button ────────────────────────────────────────────────────────

void test('Accept: the player takes the goal; it turns active and its window opens now', async () => {
  const { r, p, goal, flow } = setup()
  const reply = await flow.onAccept({ userId: p.discordId ?? '', goalId: goal.id })
  const g = r.fake.goal(goal.id)
  assert.equal(g.status, 'active')
  assert.equal(g.fromAt, iso(T0))
  assert.equal(g.decidedAt, iso(T0))
  assert.deepEqual(g.spec, SPEC) // target unchanged
  assert.match(reply.text, /2\.1 points a game over the next 8 games/)
  assert.equal(r.model.count(), 0) // no model call for an Accept
})

void test('Accept: a second press, or a second tab, changes nothing', async () => {
  const { r, p, goal, flow } = setup()
  await flow.onAccept({ userId: p.discordId ?? '', goalId: goal.id })
  r.clock.now += 3 * DAY
  const again = await flow.onAccept({ userId: p.discordId ?? '', goalId: goal.id })
  assert.equal(r.fake.goal(goal.id).fromAt, iso(T0)) // not moved
  assert.equal(again.text, GOAL_CLOSED_TEXT)
})

void test('Accept: two presses at once make one activation', async () => {
  const { r, p, goal, flow } = setup()
  const [a, b] = await Promise.all([
    flow.onAccept({ userId: p.discordId ?? '', goalId: goal.id }),
    flow.onAccept({ userId: p.discordId ?? '', goalId: goal.id }),
  ])
  assert.equal(r.fake.calls.filter((c) => c === 'updateGoal').length, 1)
  assert.notEqual(a.text, b.text)
})

void test("Accept: only the goal's own player; a teammate, a guest and a closed goal get a plain refusal", async () => {
  const { r, goal, flow } = setup()
  r.fake.add(player(2))
  const mate = await flow.onAccept({ userId: player(2).discordId ?? '', goalId: goal.id })
  assert.equal(mate.text, GOAL_NOT_YOURS_TEXT)
  const guest = await flow.onAccept({ userId: '123', goalId: goal.id })
  assert.equal(guest.text, GOAL_NOT_YOURS_TEXT)
  assert.equal(r.fake.goal(goal.id).status, 'proposed')
  const closed = r.fake.seed({ playerId: 1, status: 'met' })
  const p1 = player(1).discordId ?? ''
  assert.equal((await flow.onAccept({ userId: p1, goalId: closed.id })).text, GOAL_CLOSED_TEXT)
  assert.equal((await flow.onAccept({ userId: p1, goalId: 9999 })).text, GOAL_CLOSED_TEXT)
})

void test('Accept: "Leave me out" or the switch OFF never activates a goal', async () => {
  const out = setup('out')
  const a = await out.flow.onAccept({ userId: out.p.discordId ?? '', goalId: out.goal.id })
  assert.equal(out.r.fake.goal(out.goal.id).status, 'proposed')
  assert.equal(a.text, GOAL_CLOSED_TEXT)

  const off = setup()
  off.r.fake.settings.goalsOn = false
  const b = await off.flow.onAccept({ userId: off.p.discordId ?? '', goalId: off.goal.id })
  assert.equal(off.r.fake.goal(off.goal.id).status, 'proposed')
  assert.equal(b.text, GOAL_CLOSED_TEXT)
})

void test('Accept: a failed read does nothing (fail closed)', async () => {
  const { r, p, goal, flow } = setup()
  r.fake.failing.add('listOpenGoals')
  await assert.rejects(flow.onAccept({ userId: p.discordId ?? '', goalId: goal.id }))
  assert.equal(r.fake.goal(goal.id).status, 'proposed')
})

// ── typed counters ───────────────────────────────────────────────────────────

void test('a message in a thread that is not a goal thread is not ours', async () => {
  const { flow, msg } = setup()
  assert.equal(await flow.onMessage(msg('hi', undefined, { channelId: 'other-thread' })), false)
})

void test('counter within range: the goal takes his number and starts; one confirm line, no model call', async () => {
  const { r, p, goal, flow, msg } = setup()
  assert.equal(await flow.onMessage(msg('make it 2.4', p.discordId ?? '')), true)
  const g = r.fake.goal(goal.id)
  assert.equal(g.status, 'active')
  assert.equal((g.spec as GoalSpec).target, 2.4)
  assert.equal(g.fromAt, iso(T0))
  const posts = r.fops.inThread(THREAD)
  assert.equal(posts.length, 1)
  assert.equal(posts[0]?.bot, 'ray') // the setter speaks
  assert.match(posts[0]?.msg.content ?? '', /2\.4 points a game over the next 8 games/)
  assert.deepEqual(posts[0]?.msg.allowed_mentions, { parse: [] })
  assert.equal(r.model.count(), 0)
})

void test('counter: the setter of the goal answers (Bunk for a role goal, Hal for a big deal)', async () => {
  const { r, p, flow, msg } = setup()
  const role = r.fake.seed({
    playerId: 1,
    setter: 'bunk',
    kind: 'pim_max',
    spec: { ...SPEC, kind: 'pim_max', target: 10 },
    threadId: 'thread-bunk',
  })
  await flow.onMessage(msg('8', p.discordId ?? '', { channelId: 'thread-bunk' }))
  assert.equal(r.fake.goal(role.id).status, 'active')
  assert.equal(r.fops.inThread('thread-bunk')[0]?.bot, 'bunk')
})

void test('counter too soft: Ray says no, the goal stays as proposed, at most three answers', async () => {
  const { r, p, goal, flow, msg } = setup()
  for (let i = 0; i < 5; i++) await flow.onMessage(msg('1.0', p.discordId ?? ''))
  const g = r.fake.goal(goal.id)
  assert.equal(g.status, 'proposed')
  assert.equal((g.spec as GoalSpec).target, 2.1)
  const posts = r.fops.inThread(THREAD)
  assert.equal(posts.length, 3)
  assert.ok(posts.every((s) => s.bot === 'ray' && s.msg.content.includes('too soft')))
  assert.equal(r.model.count(), 0) // a template line: no model call
})

void test('counter too soft: Ray shows typing in the goal thread while the line is written (FIX-G)', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  const { r, p, flow, msg } = setup()
  await flow.onMessage(msg('1.0', p.discordId ?? ''))
  assert.deepEqual(r.fops.typings, [{ bot: 'ray', channelId: THREAD }])
  // a counter that is taken (no model line) shows none
  await flow.onMessage(msg('3.5', p.discordId ?? ''))
  assert.equal(r.fops.typings.length, 1)
})

void test('counter too hard is accepted as the player named it', async () => {
  const { r, p, goal, flow, msg } = setup()
  await flow.onMessage(msg('3.5', p.discordId ?? '')) // 1.67x of 2.1
  const g = r.fake.goal(goal.id)
  assert.equal(g.status, 'active')
  assert.equal((g.spec as GoalSpec).target, 3.5)
})

void test('a message that is not a clean counter changes nothing and posts nothing', async () => {
  const { r, p, goal, flow, msg } = setup()
  for (const t of ['sounds good', '1.8 or 2.0', 'I want ten goals please', '-2', '1e9']) {
    assert.equal(await flow.onMessage(msg(t, p.discordId ?? '')), true)
  }
  assert.equal(r.fake.goal(goal.id).status, 'proposed')
  assert.equal(r.fops.sent.length, 0)
  assert.equal(r.fake.calls.filter((c) => c === 'updateGoal').length, 0)
})

void test('a teammate, a guest or a bot typing in the goal thread changes nothing', async () => {
  const { r, goal, flow, msg } = setup()
  r.fake.add(player(2))
  assert.equal(await flow.onMessage(msg('2.5', player(2).discordId ?? '')), true)
  assert.equal(await flow.onMessage(msg('2.5', '123')), true)
  assert.equal(r.fake.goal(goal.id).status, 'proposed')
  assert.equal(r.fops.sent.length, 0)
})

void test('counter: "Leave me out" or the switch OFF is ignored; no post, no change', async () => {
  const out = setup('out')
  await out.flow.onMessage(out.msg('2.4', out.p.discordId ?? ''))
  assert.equal(out.r.fake.goal(out.goal.id).status, 'proposed')
  assert.equal(out.r.fops.sent.length, 0)

  const off = setup()
  off.r.fake.settings.goalsOn = false
  await off.flow.onMessage(off.msg('2.4', off.p.discordId ?? ''))
  assert.equal(off.r.fake.goal(off.goal.id).status, 'proposed')
})

void test('counter: a burst is rate limited (the 7th message in a minute is dropped)', async () => {
  const { r, p, goal, flow, msg } = setup()
  for (let i = 0; i < 12; i++) await flow.onMessage(msg('nothing', p.discordId ?? ''))
  assert.equal(r.fake.goal(goal.id).status, 'proposed')
  const reads = r.fake.calls.filter((c) => c === 'getPlayer').length
  assert.equal(reads, 6)
})

void test('counter: a failed post after the goal started does not undo or repeat it', async () => {
  const { r, p, goal, flow, msg } = setup()
  r.fops.failing.add('send')
  await flow.onMessage(msg('2.4', p.discordId ?? ''))
  assert.equal(r.fake.goal(goal.id).status, 'active')
  assert.equal(r.fake.calls.filter((c) => c === 'updateGoal').length, 1)
})

void test('the Accept button id round-trips', () => {
  assert.equal(goalAcceptId(42), 'fo:goal:42')
})

void test('counter text is never stored or logged', async () => {
  const { r, p, flow, msg } = setup()
  await flow.onMessage(msg('make it 2.4 you muppet', p.discordId ?? ''))
  assert.ok(!r.logs.join('\n').includes('muppet'))
  assert.ok(!JSON.stringify(r.fake.goalsAll).includes('muppet'))
})

void test('a model is never called by a counter (scripted model must stay unused)', async () => {
  const model = scriptedModel()
  const r = rig(model)
  r.fake.add(player(1, 'full', {}), 4_000_000, games(6))
  const g = r.fake.seed({ playerId: 1 })
  const flow = createGoalInteractions(r.deps)
  await flow.onMessage({
    channelId: THREAD,
    guildId: '1',
    userId: player(1).discordId ?? '',
    userIsBot: false,
    isPlain: true,
    inThread: true,
    text: '1.0',
  })
  assert.equal(model.count(), 0)
  assert.equal(r.fake.goal(g.id).status, 'proposed')
})
