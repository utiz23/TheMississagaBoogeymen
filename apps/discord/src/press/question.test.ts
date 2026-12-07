import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemberReturn } from '@eanhl/db/news'
import type { ModelCall } from '../news/writer.ts'
import { oct12Response } from '../news/test-fixtures.ts'
import { runPressPass } from './pass.ts'
import { startScrumQuestion } from './question.ts'
import {
  NOW,
  GM,
  USER_A,
  USER_B,
  config,
  itemRow,
  setup,
  scrumWithPerson,
  isPoolLine,
  type Sent,
} from './test-fakes.ts'

/** The post is a question of the posting reporter's own fallback pool (for Skater A). */
function poolQuestion(_t: ReturnType<typeof setup>, s: Sent): boolean {
  return isPoolLine('question', s, USER_A)
}

void test('startScrumQuestion: a player with no ping message gets a step-up line, their own thread "<Player> — press scrum", question with the Answer button, asking', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const model: ModelCall = (req) => {
    reqs.push(req)
    const json =
      req.purpose === 'write'
        ? { question: 'Skater A, what changed after the first period?' }
        : { ok: true, problems: [] }
    return Promise.resolve({
      json,
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  const t = setup({ model })
  const personId = await scrumWithPerson(t)
  t.store.gmNotes = [
    {
      id: 1,
      playerId: 1,
      playerName: 'Skater A',
      note: 'Skater A broke a stick on the post.',
      matchId: 90001,
      critical: true,
    },
    {
      id: 2,
      playerId: null,
      playerName: null,
      note: 'Other game note.',
      matchId: 90002,
      critical: false,
    },
  ]
  t.store.answers.push({ personId: 99, question: 'Not theirs', answer: 'x', usability: 'usable' })
  await startScrumQuestion(t.deps, config('live'), personId)
  const scrum = t.store.scrums[0]!
  // T6: the reporter says who steps up, under the recap (a reply to it); the thread starts there.
  const stepUp = t.sent[0]!
  assert.equal(stepUp.channelId, 'chel')
  assert.equal(stepUp.reporter, scrum.reporter)
  assert.match(stepUp.msg.content, new RegExp(`^<@${USER_A}> `))
  assert.deepEqual(stepUp.msg.allowed_mentions, { parse: [], users: [USER_A] })
  assert.equal(stepUp.msg.message_reference?.message_id, 'msg-10')
  assert.deepEqual(t.threads, [
    { channelId: 'chel', messageId: 'sent-1', name: 'Skater A — press scrum' },
  ])
  // The scrum gets no shared thread; the person's thread starts from the step-up line.
  assert.equal(scrum.threadId, null)
  assert.equal(t.store.people.find((x) => x.id === personId)!.pingMessageId, 'sent-1')
  const q = t.sent.at(-1)!
  assert.equal(q.channelId, 'sent-1')
  assert.equal(q.reporter, scrum.reporter)
  assert.equal(q.msg.content, `<@${USER_A}> Skater A, what changed after the first period?`)
  assert.deepEqual(q.msg.allowed_mentions, { parse: [], users: [USER_A] })
  assert.match(JSON.stringify(q.msg.components), new RegExp(`press:answer:${String(personId)}`))
  const p = t.store.people.find((x) => x.id === personId)!
  assert.equal(p.status, 'asking')
  assert.equal(p.questionsAsked, 1)
  assert.equal(p.lastAskedAt?.getTime(), NOW.getTime())
  assert.ok(p.currentQuestion !== null && p.currentQuestion.length > 0)
  // The model saw this match's GM note only, and usage is recorded without a job.
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.match(write.user, /broke a stick on the post/)
  assert.doesNotMatch(write.user, /Other game note/)
  assert.doesNotMatch(write.user, /Not theirs/)
  assert.ok(t.store.usage.length > 0)
  assert.ok(t.store.usage.every((u) => u.jobId === null))
})

void test('startScrumQuestion: earlier answers go in as history (unusable ones as no answer)', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const model: ModelCall = (req) => {
    reqs.push(req)
    return Promise.reject(new Error('stop after the prompt'))
  }
  const t = setup({ model })
  const personId = await scrumWithPerson(t)
  t.store.people.find((x) => x.id === personId)!.questionsAsked = 2
  t.store.people.find((x) => x.id === personId)!.status = 'asking'
  t.store.answers.push(
    { personId, question: 'First question?', answer: 'We pushed hard.', usability: 'usable' },
    { personId, question: 'Second question?', answer: 'my job is awful', usability: 'unusable' },
  )
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.match(write.user, /First question\?/)
  assert.match(write.user, /We pushed hard\./)
  assert.match(write.user, /Second question\?/)
  assert.doesNotMatch(write.user, /my job is awful/)
  assert.match(write.user, /question 3 of the scrum/)
  // The model failed: a question of the reporter's own pool is posted, and the person moves on.
  assert.ok(poolQuestion(t, t.sent.at(-1)!), t.sent.at(-1)!.msg.content)
  assert.ok(t.logs.some((l) => l.includes('write failed') || l.includes('stop after the prompt')))
  assert.equal(t.store.people.find((x) => x.id === personId)!.questionsAsked, 3)
})

void test('startScrumQuestion: budget spent → fallback question, no model call, logged once a month', async () => {
  const t = setup()
  const personId = await scrumWithPerson(t)
  t.store.spend = 16
  await startScrumQuestion(t.deps, config('live'), personId)
  assert.equal(t.modelCalls.length, 0)
  const first = t.sent.at(-1)!.msg.content
  assert.ok(poolQuestion(t, t.sent.at(-1)!), first)
  t.store.people.find((x) => x.id === personId)!.status = 'asking'
  await startScrumQuestion(t.deps, config('live'), personId)
  assert.equal(t.modelCalls.length, 0)
  // Never the same fallback line twice in one thread.
  assert.notEqual(t.sent.at(-1)!.msg.content, first)
  assert.equal(t.logs.filter((l) => l.startsWith('[press] budget:')).length, 1)
})

void test('startScrumQuestion: an existing thread is reused; a finished person is not asked', async () => {
  const t = setup()
  const personId = await scrumWithPerson(t)
  t.store.spend = 100
  t.store.scrums[0]!.threadId = 'thread-old'
  await startScrumQuestion(t.deps, config('live'), personId)
  assert.equal(t.threads.length, 0)
  assert.equal(t.sent.at(-1)!.channelId, 'thread-old')
  const before = t.sent.length
  t.store.people.find((x) => x.id === personId)!.status = 'done'
  await startScrumQuestion(t.deps, config('live'), personId)
  assert.equal(t.sent.length, before)
})

void test('startScrumQuestion: two calls for the same question post it once (claim)', async () => {
  const t = setup()
  const personId = await scrumWithPerson(t)
  t.store.spend = 100
  t.store.scrums[0]!.threadId = 'thread-old'
  await Promise.all([
    startScrumQuestion(t.deps, config('live'), personId),
    startScrumQuestion(t.deps, config('live'), personId),
  ])
  assert.equal(t.sent.filter((s) => s.channelId === 'thread-old').length, 1)
})

void test('startScrumQuestion: a thread that already exists (Discord 400) is the scrum message', async () => {
  const t = setup()
  const personId = await scrumWithPerson(t)
  t.store.spend = 100
  t.threadFails(new Error('Discord bot HTTP 400'))
  await startScrumQuestion(t.deps, config('live'), personId)
  assert.equal(t.threads.length, 1)
  // The thread exists already: its id is the id of the message it starts from (the step-up line).
  assert.equal(t.store.scrums[0]!.threadId, null)
  assert.equal(t.sent.at(-1)!.channelId, 'sent-1')
  assert.equal(t.store.people.find((x) => x.id === personId)!.status, 'asking')
})

void test('startScrumQuestion: another thread error posts nothing and claims nothing', async () => {
  const t = setup()
  const personId = await scrumWithPerson(t)
  t.store.spend = 100
  const before = t.sent.length
  t.threadFails(new Error('Discord bot HTTP 500'))
  await assert.rejects(startScrumQuestion(t.deps, config('live'), personId), /HTTP 500/)
  // Only the step-up line went out (and is stored, so a retry never posts a second one).
  assert.equal(t.sent.length, before + 1)
  assert.equal(t.store.people.find((x) => x.id === personId)!.pingMessageId, 'sent-1')
  assert.equal(t.store.scrums[0]!.threadId, null)
  assert.equal(t.store.people.find((x) => x.id === personId)!.questionsAsked, 0)
})

void test('open trial: the question and the closing line mention the player themselves', async () => {
  const t = setup()
  t.store.settings.mirrorFromItemId = 9
  t.store.items.push(itemRow({ id: 10, isGameRecap: true }))
  await runPressPass(t.deps, config('trial'))
  const id = (await t.store.insertScrumPerson({
    scrumId: 1,
    playerId: 1,
    discordUserId: USER_A,
    role: 'picked',
    requestedBy: 'auto',
    pingedAt: NOW,
  }))!
  t.store.spend = 100
  await startScrumQuestion(t.deps, config('trial'), id)
  const q = t.sent.at(-1)!
  assert.ok(poolQuestion(t, q), q.msg.content)
  assert.deepEqual(q.msg.allowed_mentions, { parse: [], users: [USER_A] })
  t.store.people[0]!.lastAskedAt = new Date(NOW.getTime() - 901_000)
  await runPressPass(t.deps, config('trial'))
  const closing = t.sent.at(-1)!
  assert.ok(isPoolLine('closing', closing, USER_A), closing.msg.content)
  assert.deepEqual(closing.msg.allowed_mentions, { parse: [], users: [USER_A] })
})

void test('startScrumQuestion: a Go easy player gets no critical GM note; other notes stay', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const model: ModelCall = (req) => {
    reqs.push(req)
    return Promise.reject(new Error('stop after the prompt'))
  }
  const t = setup({ model })
  const personId = await scrumWithPerson(t, 2)
  t.store.gmNotes = [
    {
      id: 1,
      playerId: 2,
      playerName: 'Skater B',
      note: 'Skater B lost the puck twice.',
      matchId: 90001,
      critical: true,
    },
    {
      id: 2,
      playerId: 2,
      playerName: 'Skater B',
      note: 'Skater B blocked a big shot.',
      matchId: 90001,
      critical: false,
    },
  ]
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.doesNotMatch(write.user, /lost the puck/)
  assert.match(write.user, /blocked a big shot/)
})

void test("startScrumQuestion: GM notes are filtered by the note's own player, then by the scrum's match", async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const model: ModelCall = (req) => {
    reqs.push(req)
    return Promise.reject(new Error('stop after the prompt'))
  }
  const t = setup({ model })
  // Skater A (full) is asked.
  const personId = await scrumWithPerson(t, 1)
  const note = (id: number, playerId: number | null, text: string, over = {}) => ({
    id,
    playerId,
    playerName: playerId === null ? null : `Player ${String(playerId)}`,
    note: text,
    matchId: 90001,
    critical: false,
    ...over,
  })
  t.store.gmNotes = [
    // A critical note about a "Go easy" teammate: never used, whoever is asked.
    note(1, 2, 'NOTE-EASY-CRITICAL', { critical: true }),
    // A note about a player not on the sheet ("Leave me out"): never used.
    note(2, 4, 'NOTE-OFF-SHEET'),
    // Another game's note: not this scrum's.
    note(3, 1, 'NOTE-OTHER-GAME', { matchId: 90002 }),
    note(4, 2, 'NOTE-EASY-POSITIVE'),
    note(5, null, 'NOTE-GAME'),
    note(6, 1, 'NOTE-SELF-CRITICAL', { critical: true }),
  ]
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.doesNotMatch(write.user, /NOTE-EASY-CRITICAL|NOTE-OFF-SHEET|NOTE-OTHER-GAME/)
  assert.match(write.user, /NOTE-EASY-POSITIVE/)
  assert.match(write.user, /NOTE-GAME/)
  assert.match(write.user, /NOTE-SELF-CRITICAL/)
})

void test('startScrumQuestion: a person no longer on the sheet gets no thread and no question, and ends', async () => {
  const res = oct12Response('game')
  res.facts.people = res.facts.people.filter((p) => p.playerId !== 1)
  const t = setup({ response: res })
  const pinged = await scrumWithPerson(t)
  const asking = (await t.store.insertScrumPerson({
    scrumId: 1,
    playerId: 3,
    discordUserId: USER_B,
    role: 'volunteer',
    requestedBy: 'self',
    status: 'asking',
  }))!
  // Player 3 is on the sheet in the fixture; take them off too.
  res.facts.people = res.facts.people.filter((p) => p.playerId !== 3)
  const before = t.sent.length
  await startScrumQuestion(t.deps, config('live'), pinged)
  await startScrumQuestion(t.deps, config('live'), asking)
  assert.equal(t.threads.length, 0)
  assert.equal(t.sent.length, before)
  assert.equal(t.modelCalls.length, 0)
  assert.equal(t.store.people.find((x) => x.id === pinged)!.status, 'expired')
  assert.equal(t.store.people.find((x) => x.id === asking)!.status, 'done')
})

// ── Club Finals moment (CF2) ─────────────────────────────────────────────────

function capturingModel(reqs: Parameters<ModelCall>[0][], question: string): ModelCall {
  return (req) => {
    reqs.push(req)
    return Promise.resolve({
      json: req.purpose === 'write' ? { question } : { ok: true, problems: [] },
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
}

const ELIMINATED = {
  attempt: 1,
  round: 4,
  gameInRound: 7,
  roundWinsAfter: 3,
  roundLossesAfter: 4,
  attemptWinsAfter: 13,
  attemptLossesAfter: 9,
  isFinal: true,
  roundWon: false,
  eliminated: true,
  finalWon: false,
}

void test('CF2: the scrum question gets the Club Finals facts as desk notes and the moment tone', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  // Game 7 and the run record 13-9 are on no sheet: the question may use them because the tracker stored them.
  const t = setup({
    model: capturingModel(reqs, 'Skater A, how did game 7 of the final slip away?'),
  })
  const personId = await scrumWithPerson(t)
  t.store.clubFinals.set(90001, ELIMINATED)
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(write.user.includes('Club Finals: Game 7 of The Final in Attempt 1 of the Club Finals'))
  assert.ok(write.user.includes('13 wins and 9 losses'))
  assert.ok(write.user.includes('Moment: this game ended the attempt'))
  assert.equal(
    t.sent.at(-1)!.msg.content,
    `<@${USER_A}> Skater A, how did game 7 of the final slip away?`,
  )
})

void test('CF2: a scrum for a game with no Club Finals state has no note and no moment', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, what changed after the first period?') })
  const personId = await scrumWithPerson(t)
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(!write.user.includes('Club Finals'))
  assert.ok(!write.user.includes('Moment:'))
})

void test('CF2: an ordinary Club Finals game adds the facts but no moment tone', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, what changed after the first period?') })
  const personId = await scrumWithPerson(t)
  t.store.clubFinals.set(90001, {
    ...ELIMINATED,
    round: 2,
    gameInRound: 2,
    roundWinsAfter: 1,
    roundLossesAfter: 1,
    attemptWinsAfter: 5,
    attemptLossesAfter: 2,
    isFinal: false,
    eliminated: false,
  })
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(write.user.includes('Club Finals: Game 2 of Round 2'))
  assert.ok(!write.user.includes('Moment:'))
})

void test('CF2: a failed Club Finals read leaves the question as before', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, what changed after the first period?') })
  const personId = await scrumWithPerson(t)
  t.store.clubFinalsError = new Error('relation does not exist')
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(!write.user.includes('Club Finals'))
  assert.equal(
    t.sent.at(-1)!.msg.content,
    `<@${USER_A}> Skater A, what changed after the first period?`,
  )
})

void test('CF2: the hard rules stay in every moment: Go easy text and the rule list are unchanged', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({
    model: capturingModel(reqs, 'Skater B, how did game 7 of the final slip away?'),
  })
  const personId = await scrumWithPerson(t, 2)
  t.store.clubFinals.set(90001, ELIMINATED)
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(write.user.includes('press level "easy": no criticism at any heat'))
  assert.ok(write.system.includes('A player at press level "easy" gets no criticism at any heat.'))
  assert.ok(write.system.includes('Never repeat or paraphrase a crude word or line of the player.'))
})

// ── Press Box L3: the pinned storyline is a suggested angle ──────────────────

const PINNED = {
  id: 4,
  title: 'The hits gap',
  angle: 'Push back on the idea that we get pushed around',
  stances: [{ reporter: 'pettibone', stance: 'Getting pushed around every night.' }],
} as const

void test('L3: the scrum question gets the pinned storyline as a suggested angle, beside the GM notes', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, who set the tone on the forecheck?') })
  const personId = await scrumWithPerson(t)
  t.store.pinned = { ...PINNED, stances: [...PINNED.stances] }
  t.store.gmNotes = [
    {
      id: 1,
      playerId: 1,
      playerName: 'Skater A',
      note: 'Skater A broke a stick on the post.',
      matchId: 90001,
      critical: false,
    },
  ]
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(write.user.includes("suggested angle for tonight's questions"))
  assert.ok(write.user.includes('- Storyline: The hits gap.'))
  assert.ok(write.user.includes('- Angle: Push back on the idea that we get pushed around'))
  // The existing inputs stay.
  assert.ok(write.user.includes('Skater A broke a stick on the post.'))
  // The suggestion is for the question writer only, not for the judge of an answer.
  assert.ok(
    reqs.filter((r) => r.purpose === 'review').every((r) => !r.user.includes('The hits gap')),
  )
})

void test('L3: nothing pinned ⇒ the question is written as before', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, what changed after the first period?') })
  const personId = await scrumWithPerson(t)
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(!write.user.includes('suggested angle'))
})

void test('L3: a failed read of the pinned storyline leaves the question as before', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, what changed after the first period?') })
  const personId = await scrumWithPerson(t)
  t.store.pinned = { ...PINNED, stances: [] }
  t.store.pinnedError = new Error('relation "news_storylines" does not exist')
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(!write.user.includes('The hits gap'))
  assert.equal(
    t.sent.at(-1)!.msg.content,
    `<@${USER_A}> Skater A, what changed after the first period?`,
  )
})

// ── A long-absence return (operator, 2026-12-06) ─────────────────────────────

const RETURN_FOUND: MemberReturn = {
  playerId: 1,
  name: 'Skater A',
  matchId: 90001,
  playedAt: new Date('2026-10-12T20:00:00Z'),
  previousMatchId: 3394,
  gapDays: 36,
  clubGamesMissed: 48,
  long: true,
}

void test('return: the scrum question gets the return as a desk note with the counted numbers', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({
    model: capturingModel(reqs, 'Skater A, how did it feel to be back after 36 days?'),
  })
  const personId = await scrumWithPerson(t)
  Object.assign(t.store, {
    returnsOf: async () => new Map([[90001, [RETURN_FOUND]]]),
  })
  await startScrumQuestion(t.deps, config('live'), personId)
  const write = reqs.find((r) => r.purpose === 'write')!
  assert.ok(
    write.user.includes(
      'Return: Skater A is back after a long absence. He missed 48 club games and had been out for 36 days.',
    ),
  )
})

void test('return: a short gap or a failed read leaves the question as before', async () => {
  const reqs: Parameters<ModelCall>[0][] = []
  const t = setup({ model: capturingModel(reqs, 'Skater A, what changed after the first period?') })
  const personId = await scrumWithPerson(t)
  Object.assign(t.store, {
    returnsOf: async () => new Map([[90001, [{ ...RETURN_FOUND, long: false }]]]),
  })
  await startScrumQuestion(t.deps, config('live'), personId)
  assert.ok(!reqs.find((r) => r.purpose === 'write')!.user.includes('Return:'))

  const reqs2: Parameters<ModelCall>[0][] = []
  const t2 = setup({
    model: capturingModel(reqs2, 'Skater A, what changed after the first period?'),
  })
  const personId2 = await scrumWithPerson(t2)
  Object.assign(t2.store, { returnsOf: () => Promise.reject(new Error('boom')) })
  await startScrumQuestion(t2.deps, config('live'), personId2)
  assert.ok(!reqs2.find((r) => r.purpose === 'write')!.user.includes('Return:'))
  assert.equal(
    t2.sent.at(-1)!.msg.content,
    `<@${USER_A}> Skater A, what changed after the first period?`,
  )
})
