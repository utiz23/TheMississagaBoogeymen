import assert from 'node:assert/strict'
import test from 'node:test'
import { createReadyPing, finalsTonight, membersIn, parseSummary } from './ready.ts'
import { IDS, MEMBERS, makeFakes } from './ready-testkit.ts'
import { MENTION_RE } from './ready-text.ts'

// Winter: Edmonton = UTC-7. Saturday 2026-12-12; Friday 2026-12-11.
const SAT_POST = '2026-12-12T23:30:00Z' // 16:30
const SAT_5PM = '2026-12-13T00:00:00Z' // 17:00 (window closed)
const SAT_START = '2026-12-13T02:00:00Z' // 19:00
const FRI_POST = '2026-12-11T23:30:00Z'
const WED_POST = '2026-12-09T23:30:00Z'

function setup(mode: 'trial' | 'live', start: string, fakeOpts?: Parameters<typeof makeFakes>[0]) {
  const f = makeFakes(fakeOpts)
  const clock = { t: new Date(start) }
  const ping = createReadyPing({
    mode,
    store: f.store,
    rest: f.rest,
    render: f.render,
    log: (m) => f.logs.push(m),
    now: () => clock.t,
  })
  const at = (iso: string) => {
    clock.t = new Date(iso)
  }
  return { f, ping, at, clock }
}

void test('nights: Friday and Saturday post at 16:30; other days post nothing', async () => {
  for (const [iso, posts] of [
    [WED_POST, 0],
    ['2026-12-06T23:30:00Z', 0], // Sunday
    ['2026-12-07T23:30:00Z', 0], // Monday
    ['2026-12-10T23:30:00Z', 0], // Thursday
    [FRI_POST, 1],
    [SAT_POST, 1],
  ] as const) {
    const { f, ping } = setup('trial', iso)
    await ping.pass()
    assert.equal(f.sent.length, posts, iso)
  }
})

void test('window: nothing before 16:30 and nothing from 17:00', async () => {
  const early = setup('trial', '2026-12-12T23:29:00Z')
  await early.ping.pass()
  assert.equal(early.f.sent.length, 0)
  const late = setup('trial', SAT_5PM)
  await late.ping.pass()
  assert.equal(late.f.sent.length, 0)
})

void test('one ping a night: later polls and a restart never post a second one', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  at('2026-12-12T23:31:00Z')
  await ping.pass()
  // A new service instance (a restart) over the same audit lines.
  const again = createReadyPing({
    mode: 'trial',
    store: f.store,
    rest: f.rest,
    render: f.render,
    log: () => undefined,
    now: () => new Date('2026-12-12T23:40:00Z'),
  })
  await again.pass()
  assert.equal(f.sent.filter((m) => !m.image).length, 1)
  assert.deepEqual(f.added, ['✅', '❌'])
})

void test('tag list: live pings exactly the members with a Discord ID', async () => {
  const { f, ping } = setup('live', SAT_POST)
  await ping.pass()
  const m = f.sent[0]
  assert.ok(m)
  const expected = MEMBERS.filter((x) => x.discordUserId !== null).map((x) => x.discordUserId)
  assert.deepEqual(m.allowed, { parse: [], users: expected })
  for (const id of expected) assert.ok(m.content.includes(`<@${id as string}>`))
  assert.ok(!m.content.includes('NoDiscord'))
  assert.equal(m.content.match(/<@\d+>/g)?.length, expected.length)
})

void test('NO-PING RULE: a trial message holds no mention and sends allowed_mentions parse []', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam, IDS.cam)
  at('2026-12-13T00:30:00Z')
  await ping.pass()
  assert.equal(f.sent.length, 2) // the ping and the card
  for (const m of f.sent) {
    assert.equal(MENTION_RE.test(m.content), false, m.content)
    assert.ok(!m.content.includes('<@'))
    assert.ok(!m.content.includes('@everyone') && !m.content.includes('@here'))
    assert.deepEqual(m.allowed, { parse: [] })
  }
  // The names are in the text as plain words.
  assert.ok(f.sent[0]?.content.includes('Silky'))
})

void test('live: the card post never pings; the allowed_mentions is still explicit', async () => {
  const { f, ping, at } = setup('live', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam, IDS.cam)
  at('2026-12-13T00:30:00Z')
  await ping.pass()
  const card = f.sent[1]
  assert.ok(card?.image)
  assert.deepEqual(card.allowed, { parse: [] })
  assert.equal(MENTION_RE.test(card.content), false)
})

void test('Bunk asks on a normal night; Ray asks on a Club Finals night', async () => {
  const normal = setup('trial', SAT_POST)
  await normal.ping.pass()
  assert.equal(normal.f.sent[0]?.bot, 'bunk')

  const fresh = {
    attempt: 4,
    roundReached: 2,
    wins: 5,
    losses: 1,
    lastGameAt: new Date('2026-12-10T03:00:00Z'),
  }
  const finals = setup('trial', SAT_POST, { finals: fresh })
  await finals.ping.pass()
  assert.equal(finals.f.sent[0]?.bot, 'ray')
  assert.ok(finals.f.sent[0]?.content.includes('Club Finals'))
  assert.ok(finals.f.sent[0]?.content.includes('attempt 4, round 2, 5-1'))
  // The card is Bunk's even when Ray asked.
  finals.f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam, IDS.cam)
  finals.at('2026-12-13T00:30:00Z')
  await finals.ping.pass()
  assert.equal(finals.f.sent[1]?.bot, 'bunk')
  assert.equal(finals.f.sent[1]?.replyTo, finals.f.sent[0]?.id)

  // An attempt that is still "active" but untouched for weeks does not make a Club Finals night.
  const stale = { ...fresh, lastGameAt: new Date('2026-11-15T01:32:20Z') }
  const old = setup('trial', SAT_POST, { finals: stale })
  await old.ping.pass()
  assert.equal(old.f.sent[0]?.bot, 'bunk')
  assert.ok(!old.f.sent[0]?.content.includes('Club Finals'))
})

void test('finalsTonight: open and fresh only', () => {
  const now = new Date('2026-12-12T23:30:00Z')
  assert.equal(finalsTonight(null, now), false)
  assert.equal(finalsTonight({ lastGameAt: new Date('2026-12-01T00:00:00Z') }, now), true)
  assert.equal(finalsTonight({ lastGameAt: new Date('2026-11-27T00:00:00Z') }, now), false)
})

void test('card: 5 in at once posts the card at once, with a reply to the ping, and only once', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam)
  at('2026-12-13T00:00:00Z') // 17:00: 4 in, before the start time
  await ping.pass()
  assert.equal(f.renders.length, 0)
  f.reactions.yes.push(IDS.cam)
  at('2026-12-13T00:00:15Z')
  await ping.pass()
  assert.equal(f.renders.length, 1)
  assert.deepEqual(f.renders[0]?.playerIds, [3, 2, 1, 8, 6]) // roster order
  assert.equal(f.renders[0]?.titleId, 7)
  const card = f.sent.at(-1)
  assert.ok(card?.image)
  assert.equal(card.replyTo, f.sent[0]?.id)
  assert.ok(card.content.includes('Stick, Silky, Henry, Sam and Cam'))
  // A 6th check and later polls never post a second card.
  f.reactions.yes.push(IDS.joey)
  for (const t of ['2026-12-13T00:00:30Z', '2026-12-13T02:30:00Z', '2026-12-13T05:00:00Z']) {
    at(t)
    await ping.pass()
  }
  assert.equal(f.sent.filter((m) => m.image).length, 1)
})

void test('card: 4 in waits for the start time, then the card goes out with 4', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam)
  at('2026-12-13T01:59:00Z') // 18:59
  await ping.pass()
  assert.equal(f.sent.filter((m) => m.image).length, 0)
  at(SAT_START)
  await ping.pass()
  assert.equal(f.sent.filter((m) => m.image).length, 1)
  assert.equal(f.renders[0]?.playerIds.length, 4)
})

void test('card: fewer than 4 at the start time ends the ping; a later check posts nothing', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry)
  at(SAT_START)
  await ping.pass()
  f.reactions.yes.push(IDS.sam, IDS.cam, IDS.joey)
  at('2026-12-13T03:00:00Z')
  await ping.pass()
  assert.equal(f.sent.length, 1) // only the ping
  assert.ok(f.audit.some((r) => r.kind === 'fo_ready_end' && r.summary.includes('too_few')))
})

void test('answers: a cross cancels a check; strangers and members without an ID do not count', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam, IDS.stranger)
  f.reactions.no.push(IDS.sam)
  at('2026-12-13T00:30:00Z')
  await ping.pass()
  // Silky, Stick, Henry = 3 in; Sam is out; the stranger is not a member.
  assert.equal(f.sent.filter((m) => m.image).length, 0)
  f.reactions.yes.push(IDS.cam, IDS.joey)
  at('2026-12-13T00:30:15Z')
  await ping.pass()
  assert.deepEqual(f.renders[0]?.playerIds, [3, 2, 1, 6, 5])
})

void test('membersIn: pure', () => {
  const ins = membersIn(MEMBERS, [IDS.silky, IDS.stick, IDS.stranger], [IDS.stick])
  assert.deepEqual(
    ins.map((m) => m.playerId),
    [2],
  )
})

void test('restart: the card is never posted twice, even if the first card line was lost', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam, IDS.cam)
  f.state.failWriteKind = 'fo_ready_card'
  at('2026-12-13T00:30:00Z')
  await ping.pass() // the card goes out, its record fails to write
  const restarted = createReadyPing({
    mode: 'trial',
    store: f.store,
    rest: f.rest,
    render: f.render,
    log: () => undefined,
    now: () => new Date('2026-12-13T00:31:00Z'),
  })
  await restarted.pass()
  assert.equal(f.sent.filter((m) => m.image).length, 1)
})

void test('a failed send is never retried (a claim is final)', async () => {
  const { f, ping, at } = setup('trial', SAT_POST)
  f.state.failSend = true
  await ping.pass()
  f.state.failSend = false
  at('2026-12-12T23:45:00Z')
  await ping.pass()
  assert.equal(f.sent.length, 0)
  assert.ok(f.audit.some((r) => r.kind === 'fo_ready_claim'))
})

void test('a ping from yesterday never posts a card today', async () => {
  const { f, ping, at } = setup('trial', FRI_POST)
  await ping.pass()
  f.reactions.yes.push(IDS.silky, IDS.stick, IDS.henry, IDS.sam, IDS.cam)
  // The service was down all Friday evening; it is back after midnight.
  at('2026-12-12T08:00:00Z') // Saturday 01:00 local
  await ping.pass()
  assert.equal(f.sent.filter((m) => m.image).length, 0)
  assert.ok(f.audit.some((r) => r.kind === 'fo_ready_end' && r.summary.includes('expired')))
})

void test('trial and live keep separate state', async () => {
  const trial = setup('trial', SAT_POST)
  await trial.ping.pass()
  const live = createReadyPing({
    mode: 'live',
    store: trial.f.store,
    rest: trial.f.rest,
    render: trial.f.render,
    log: () => undefined,
    now: () => new Date('2026-12-12T23:40:00Z'),
  })
  await live.pass()
  assert.equal(trial.f.sent.length, 2) // the trial ping, then the live one
  assert.deepEqual(
    trial.f.audit.filter((r) => r.kind === 'fo_ready_post').map((r) => r.target),
    ['2026-12-12:trial', '2026-12-12:live'],
  )
})

void test('daylight saving: the scheduled ping follows 16:30 local time', async () => {
  const summer = setup('trial', '2027-03-20T22:30:00Z') // Sat 16:30 MDT
  await summer.ping.pass()
  assert.equal(summer.f.sent.length, 1)
  const wrongHour = setup('trial', '2027-03-20T23:30:00Z') // Sat 17:30 MDT
  await wrongHour.ping.pass()
  assert.equal(wrongHour.f.sent.length, 0)
})

void test('on demand: a GM ping posts on any day, in the current mode, with its own key', async () => {
  const { f, ping } = setup('trial', '2026-12-09T20:15:00Z') // Wednesday 13:15 local
  const line = await ping.postNow()
  assert.match(line, /^2026-12-09:trial:m1315 posted by bunk/)
  assert.equal(f.sent.length, 1)
  assert.ok(f.sent[0]?.content.startsWith('[TRIAL: nobody is pinged]'))
  assert.deepEqual(f.sent[0]?.allowed, { parse: [] })
  // The scheduled post of a later Friday is a different key.
  assert.deepEqual(parseSummary('bot=bunk title=7 msg=1'), { bot: 'bunk', title: '7', msg: '1' })
})

void test('nobody to tag: no post, no claim', async () => {
  const { f, ping } = setup('live', SAT_POST, {
    members: MEMBERS.map((m) => ({ ...m, discordUserId: null })),
  })
  await ping.pass()
  assert.equal(f.sent.length, 0)
  assert.equal(f.audit.length, 0)
})

void test('no active game title: no post', async () => {
  const { f, ping } = setup('live', SAT_POST, { titleId: null })
  await ping.pass()
  assert.equal(f.sent.length, 0)
})
