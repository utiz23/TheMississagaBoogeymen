import assert from 'node:assert/strict'
import test from 'node:test'
import { createReadyPing } from './ready.ts'
import { IDS, MEMBERS, makeFakes } from './ready-testkit.ts'
import {
  BUNK_CLOSERS,
  BUNK_OPENERS,
  CARD_LINES_FULL,
  MENTION_RE,
  STREAK_OPENER,
  buildCardPost,
  buildPing,
  nightNumber,
  pickBunkPair,
  type PingFacts,
} from './ready-text.ts'

const FRI = '2026-12-11'
const SAT = '2026-12-12'

const base: PingFacts = {
  mode: 'trial',
  bot: 'bunk',
  weekday: 6,
  members: [
    { name: 'Silky', discordUserId: IDS.silky },
    { name: 'Stick', discordUserId: IDS.stick },
  ],
  finals: null,
  enough: 5,
  ymd: SAT,
  streak: 0,
}

/** Every Friday and Saturday night of two years, in order. */
function nights(): { ymd: string; weekday: number }[] {
  const out: { ymd: string; weekday: number }[] = []
  const t = new Date(Date.UTC(2026, 11, 11)) // Friday 2026-12-11
  for (let i = 0; i < 104; i++) {
    out.push({ ymd: t.toISOString().slice(0, 10), weekday: 5 })
    t.setUTCDate(t.getUTCDate() + 1)
    out.push({ ymd: t.toISOString().slice(0, 10), weekday: 6 })
    t.setUTCDate(t.getUTCDate() + 6)
  }
  return out
}

void test('night number: Friday, Saturday and the next Friday are consecutive', () => {
  const list = nights()
  for (let i = 1; i < list.length; i++) {
    assert.equal(nightNumber(list[i]?.ymd ?? '') - nightNumber(list[i - 1]?.ymd ?? ''), 1)
  }
})

void test('trial: every opener x closer has no mention and no @', () => {
  for (let o = 0; o < BUNK_OPENERS.length; o++) {
    for (let c = 0; c < BUNK_CLOSERS.length; c++) {
      assert.ok(!(BUNK_OPENERS[o] ?? '').includes('@'))
      assert.ok(!(BUNK_CLOSERS[c] ?? '').includes('@'))
    }
  }
  // Every night of two years, with and without a streak, trial text holds no mention.
  for (const n of nights()) {
    for (const streak of [null, 0, 2, 3, 16]) {
      const p = buildPing({ ...base, ymd: n.ymd, weekday: n.weekday, streak })
      assert.equal(MENTION_RE.test(p.content), false, p.content)
      assert.ok(!p.content.includes('@') && !p.content.includes('<'))
      assert.deepEqual(p.allowedMentions, { parse: [] })
      assert.equal(p.pinged.length, 0)
    }
  }
})

void test('live: mentions only the tag list', () => {
  const p = buildPing({
    ...base,
    mode: 'live',
    members: [...base.members, { name: 'NoDiscord', discordUserId: null }],
  })
  assert.deepEqual(p.content.match(/<@\d+>/g), [`<@${IDS.silky}>`, `<@${IDS.stick}>`])
  assert.deepEqual(p.allowedMentions, { parse: [], users: [IDS.silky, IDS.stick] })
  assert.ok(!p.content.includes('NoDiscord'))
  assert.ok(!p.content.includes('@everyone') && !p.content.includes('@here'))
})

void test('{Day} and {time}: Friday 6:30, Saturday 7:00', () => {
  // Opener 1 only: find a night of each weekday whose opener is the first one.
  const fri = nights().find((n) => n.weekday === 5 && pickBunkPair(n.ymd, 0).opener === 0)
  const sat = nights().find((n) => n.weekday === 6 && pickBunkPair(n.ymd, 0).opener === 0)
  assert.ok(fri && sat)
  assert.ok(
    buildPing({ ...base, ymd: fri.ymd, weekday: 5 }).content.includes(
      "Friday. Puck drops around 6:30. I need five skaters and I'm not chasing anybody.",
    ),
  )
  assert.ok(
    buildPing({ ...base, ymd: sat.ymd, weekday: 6 }).content.includes(
      "Saturday. Puck drops around 7:00. I need five skaters and I'm not chasing anybody.",
    ),
  )
  // Day word in the other openers.
  const o3 = nights().find((n) => n.weekday === 5 && pickBunkPair(n.ymd, 0).opener === 2)
  assert.ok(o3)
  assert.ok(
    buildPing({ ...base, ymd: o3.ymd, weekday: 5 }).content.includes(
      "Friday night. Sticks taped, heads up. Who's in?",
    ),
  )
})

void test('layout: trial tag, opener, names, closer', () => {
  const lines = buildPing({ ...base, ymd: FRI, weekday: 5 }).content.split('\n')
  assert.equal(lines.length, 4)
  assert.equal(lines[0], '[TRIAL: nobody is pinged]')
  assert.equal(lines[2], 'Silky and Stick')
  assert.ok(BUNK_CLOSERS.includes(lines[3] ?? ''))
  const live = buildPing({ ...base, mode: 'live', ymd: FRI, weekday: 5 }).content.split('\n')
  assert.equal(live.length, 3)
  assert.equal(live[1], `<@${IDS.silky}> <@${IDS.stick}>`)
})

void test('streak opener: only at streak >= 3, never when the read failed', () => {
  const streakNights = nights().filter((n) => pickBunkPair(n.ymd, 3).opener === STREAK_OPENER)
  assert.ok(streakNights.length > 20)
  for (const n of nights()) {
    for (const [streak, allowed] of [
      [null, false],
      [0, false],
      [2, false],
      [3, true],
      [16, true],
    ] as const) {
      const p = buildPing({ ...base, ymd: n.ymd, weekday: n.weekday, streak })
      const isStreakLine = p.content.includes(' straight. Nobody in this room gets comfortable.')
      assert.equal(isStreakLine, allowed && pickBunkPair(n.ymd, streak).opener === STREAK_OPENER)
      if (!allowed) assert.equal(isStreakLine, false)
    }
  }
  const n = streakNights[0]
  assert.ok(n)
  assert.ok(
    buildPing({ ...base, ymd: n.ymd, weekday: n.weekday, streak: 16 }).content.includes(
      "16 straight. Nobody in this room gets comfortable. Who's dressing?",
    ),
  )
})

void test('rotation: two consecutive ping nights never share a pair or an opener', () => {
  const list = nights()
  // Whatever the streak was on each of the two nights.
  for (const a of [null, 0, 5]) {
    for (const b of [null, 0, 5]) {
      for (let i = 1; i < list.length; i++) {
        const prev = pickBunkPair(list[i - 1]?.ymd ?? '', a)
        const cur = pickBunkPair(list[i]?.ymd ?? '', b)
        assert.notDeepEqual(prev, cur)
        assert.notEqual(prev.closer, cur.closer)
        assert.notEqual(prev.opener, cur.opener)
      }
    }
  }
  // The choice is a function of the date: a restart gives the same text.
  assert.equal(buildPing({ ...base, ymd: SAT }).content, buildPing({ ...base, ymd: SAT }).content)
})

void test('Ray: Club Finals text, with and without finals facts', () => {
  const ray = { ...base, bot: 'ray' as const, ymd: FRI, weekday: 5 }
  const withFinals = buildPing({
    ...ray,
    finals: { attempt: 4, roundReached: 2, wins: 5, losses: 1 },
  }).content
  assert.equal(
    withFinals,
    [
      '[TRIAL: nobody is pinged]',
      "Friday night. Club Finals are open: attempt 4, round 2, 5-1. Every game counts. Who's available?",
      'Silky and Stick',
      "✅ if you're in, ❌ if you're not. Coach posts the lineup at five.",
    ].join('\n'),
  )
  const without = buildPing(ray).content
  assert.equal(without.split('\n')[1], "Friday night. Who's available?")
  assert.ok(!without.includes('Club Finals'))
})

void test('card text: 5, 6 and 4 in, both rotation lines, no mention', () => {
  const five = ['Stick', 'Silky', 'Henry', 'Sam', 'Cam']
  const six = [...five, 'Joey']
  const four = five.slice(0, 4)
  const fri = buildCardPost('live', five, FRI).content
  const sat = buildCardPost('live', five, SAT).content
  assert.deepEqual(new Set([fri, sat]).size, 2)
  assert.deepEqual(
    [fri, sat].sort(),
    [
      "Lineup's set. Stick, Silky, Henry, Sam and Cam. Be on time.",
      "That's five. Stick, Silky, Henry, Sam and Cam. Tape your sticks.",
    ].sort(),
  )
  assert.equal(CARD_LINES_FULL.length, 2)
  assert.ok(
    buildCardPost('live', six, FRI).content.includes('Stick, Silky, Henry, Sam, Cam and Joey.'),
  )
  assert.equal(
    buildCardPost('live', four, FRI).content,
    'Four. We play short. Stick, Silky, Henry and Sam. Nobody takes a lazy shift.',
  )
  assert.equal(
    buildCardPost('trial', four, FRI).content.split('\n')[0],
    '[TRIAL: nobody is pinged]',
  )
  for (const c of [buildCardPost('live', six, SAT), buildCardPost('trial', four, SAT)]) {
    assert.equal(MENTION_RE.test(c.content), false)
    assert.deepEqual(c.allowedMentions, { parse: [] })
    assert.equal(c.pinged.length, 0)
  }
})

/** Runs the service at 16:30 Edmonton on a Friday ymd (UTC-7 in winter, UTC-6 in summer). */
async function postedContent(ymd: string, streak: number | 'fail'): Promise<string> {
  const f = makeFakes({ streak, members: MEMBERS })
  for (const hour of [23, 22]) {
    const at = new Date(`${ymd}T${String(hour)}:30:00Z`)
    const ping = createReadyPing({
      mode: 'trial',
      store: f.store,
      rest: f.rest,
      render: f.render,
      log: (m) => f.logs.push(m),
      now: () => at,
    })
    await ping.pass()
    if (f.sent.length > 0) break
  }
  assert.equal(f.sent.length, 1)
  return f.sent[0]?.content ?? ''
}

// The Friday whose slot is the streak opener (found by the date, so the test needs no clock).
const streakFriday = (): string => {
  const n = nights().find((x) => x.weekday === 5 && pickBunkPair(x.ymd, 3).opener === STREAK_OPENER)
  assert.ok(n)
  return n.ymd
}

void test('service: a failed streak read still posts the ping, without the streak opener', async () => {
  const content = await postedContent(streakFriday(), 'fail')
  assert.ok(content.startsWith('[TRIAL: nobody is pinged]'))
  assert.ok(!content.includes('straight'))
})

void test('service: a streak under 3 gives no streak opener', async () => {
  assert.ok(!(await postedContent(streakFriday(), 2)).includes('straight'))
})

void test('service: the streak reaches the text on a streak-opener night', async () => {
  const sent = await postedContent(streakFriday(), 16)
  assert.ok(
    sent.includes("16 straight. Nobody in this room gets comfortable. Who's dressing?"),
    sent,
  )
})
