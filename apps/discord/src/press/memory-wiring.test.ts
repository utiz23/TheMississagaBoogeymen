// Bot memory, step 1, task 12: the press writers (scrum, interview, wire and addressed replies).
// With the master switch OFF every prompt is byte-identical to the one before memory (pinned by
// the sha256 of each prompt, taken from the code before this change). With memory ON the one
// MEMORY block sits after the background lines (or the relationship line) and nowhere else.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import type { MemoryForWriter } from '@eanhl/db/news'
import { MEMORY_END, MEMORY_START } from '../memory/format.ts'
import { oct12Response } from '../news/test-fixtures.ts'
import type { ModelCall } from '../news/writer.ts'
import { FALLBACK_QUESTION, askQuestion, judgeAnswer, type AskContext } from './asker.ts'
import { interviewModel, interviewSetup } from './interview-fakes.ts'
import { askInterviewQuestion, type InterviewContext } from './interview-asker.ts'
import { onGmInterview, onInterviewAccept } from './interview.ts'
import { alreadyGiven, pairKey, readPressMemory, type PressMemoryStore } from './memory.ts'
import { runPressPass } from './pass.ts'
import { startScrumQuestion } from './question.ts'
import { withReplyStore } from './replies-fakes.ts'
import { GM, USER_A, config, itemRow, setup, scrumWithPerson } from './test-fakes.ts'
import {
  onWireReply,
  replyMemory,
  wireReplyChosen,
  wireReplyPrompt,
  wireReplyProblems,
  writeWireReply,
  type WireReplyContext,
} from './wire-replies.ts'

type Req = Parameters<ModelCall>[0]
const sha = (s: string): string => createHash('sha256').update(s).digest('hex')
const res = oct12Response('game')
const noRecord = () => Promise.resolve()

/** What the desk remembers about Skater A: 47 is on no sheet. */
const MEM: MemoryForWriter = {
  cards: [{ playerId: 1, name: 'Skater A', text: 'Skater A: back after 47 days away.' }],
  storylines: [{ id: 5, text: 'Skater A returns after 47 days without a game.' }],
  numbers: [47],
  offeredStorylineIds: [5],
  blocked: [],
  chars: 90,
  claimLineCount: 0,
}
const EMPTY_MEM: MemoryForWriter = { ...MEM, cards: [], storylines: [], numbers: [] }

/** A model that records the first request and stops (the writer then returns its fallback). */
function capture(): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    return Promise.reject(new Error('stop'))
  }
  return { call, reqs }
}

/** A model that answers `question` to every write and passes every review. */
function answering(question: string): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    return Promise.resolve({
      json: req.purpose === 'review' ? { ok: true, problems: [] } : { question },
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  return { call, reqs }
}

const BACKGROUND = [{ part: 'x', text: 'He played junior hockey.' }]

function askCtx(over: Partial<AskContext> = {}): AskContext {
  return {
    facts: res.facts,
    forbiddenNames: res.forbiddenNames,
    reporter: 'mercer',
    heat: 'hot',
    player: { name: 'Skater A', pressLevel: 'full' },
    gmNotes: ['Skater A blocked a shot with his face'],
    takes: [],
    history: [],
    questionNumber: 1,
    background: BACKGROUND,
    ...over,
  }
}

function ivCtx(over: Partial<InterviewContext> = {}): InterviewContext {
  return {
    facts: res.facts,
    forbiddenNames: res.forbiddenNames,
    takes: [],
    reporter: 'pettibone',
    player: { name: 'Skater A', pressLevel: 'full' },
    topic: null,
    history: [],
    position: 1,
    background: BACKGROUND,
    ...over,
  }
}

function replyCtx(over: Partial<WireReplyContext> = {}): WireReplyContext {
  return {
    facts: res.facts,
    forbiddenNames: res.forbiddenNames,
    reporter: 'mercer',
    post: 'My post.',
    member: { name: 'Skater A', pressLevel: 'full' },
    reply: 'Nice post.',
    relationship: 'warm',
    ...over,
  }
}

async function scrumReq(ctx: AskContext): Promise<Req> {
  const c = capture()
  await askQuestion(c.call, ctx, noRecord)
  return c.reqs[0]!
}
async function interviewReq(ctx: InterviewContext): Promise<Req> {
  const c = capture()
  await askInterviewQuestion(c.call, ctx, noRecord)
  return c.reqs[0]!
}

/** The prompt with its one memory block cut out (what the writer saw before memory). */
const without = (prompt: string): string => {
  const from = prompt.indexOf(MEMORY_START)
  const end = prompt.indexOf(MEMORY_END)
  if (from === -1 || end === -1) return prompt
  return prompt.slice(0, from) + prompt.slice(end + MEMORY_END.length + 2)
}
const occurrences = (s: string, sub: string): number => s.split(sub).length - 1

// ── Switch OFF: byte-identical prompts ─────────────────────────────────────

// Cast v2 (2026-12-24) changed only the system hashes: the system prompt carries the reporter's
// bio and voice. With the old Mercer and Pettibone text put back, the old hashes (scrum 52f53ca3...,
// interview 4030a411...) came out exactly. Lead fix 12-24 (Mercer stop line, Gord wording) changed them again.
const GOLDEN = {
  scrumUser: '5c78642203214578342fc6634333f10e9489698ccd20517d7bd0d8f7a6b5376f',
  scrumSystem: '3ff6d03b4723112dbd1575f34b59e49f66a494979ca4070ab0a81af2caaf8bca',
  interviewUser: '6db1d1591d36cfaf8c621ee346216b176f69a8a000512c97c3f93a749af70415',
  interviewSystem: '7408627fdc3d75209bc84c9850d1aab8f535b1a9a558eeddc041a0da02e3a133',
  reply: '51b41e792a53d8a9253002d687b3be46b346d1fa4656fde0e63254d101a54300',
  addressed: 'dc6b05a91cd89b52b6146f5f7babea81ad9bf4621f36d51a89ca6e6976c42503',
}

void test('switch OFF: the scrum question prompt is byte-identical to the one before memory', async () => {
  const r = await scrumReq(askCtx())
  assert.equal(sha(r.user), GOLDEN.scrumUser)
  assert.equal(sha(r.system), GOLDEN.scrumSystem)
  // An empty memory prints no block either.
  assert.equal(sha((await scrumReq(askCtx({ memory: EMPTY_MEM }))).user), GOLDEN.scrumUser)
})

void test('switch OFF: the interview question prompt is byte-identical to the one before memory', async () => {
  const r = await interviewReq(ivCtx())
  assert.equal(sha(r.user), GOLDEN.interviewUser)
  assert.equal(sha(r.system), GOLDEN.interviewSystem)
  assert.equal(sha((await interviewReq(ivCtx({ memory: EMPTY_MEM }))).user), GOLDEN.interviewUser)
})

void test('switch OFF: the wire and addressed reply prompts are byte-identical to those before memory', () => {
  assert.equal(sha(wireReplyPrompt(replyCtx())), GOLDEN.reply)
  assert.equal(sha(wireReplyPrompt(replyCtx({ kind: 'addressed' }))), GOLDEN.addressed)
  assert.equal(sha(wireReplyPrompt(replyCtx({ memory: EMPTY_MEM }))), GOLDEN.reply)
})

// ── Memory ON: one block, in the right place ───────────────────────────────

void test('scrum question: the block appears once, after the background and before the scrum so far', async () => {
  const r = await scrumReq(askCtx({ memory: MEM }))
  assert.equal(occurrences(r.user, MEMORY_START), 1)
  assert.equal(occurrences(r.user, MEMORY_END), 1)
  const at = (s: string): number => r.user.indexOf(s)
  assert.ok(at('He played junior hockey.') < at(MEMORY_START))
  assert.ok(at(MEMORY_END) < at('The scrum so far'))
  assert.equal(without(r.user), (await scrumReq(askCtx())).user)
  assert.equal(r.system, (await scrumReq(askCtx())).system)
})

void test('interview question: the block appears once, after the background and before the interview so far', async () => {
  const r = await interviewReq(ivCtx({ memory: MEM }))
  assert.equal(occurrences(r.user, MEMORY_START), 1)
  const at = (s: string): number => r.user.indexOf(s)
  assert.ok(at('He played junior hockey.') < at(MEMORY_START))
  assert.ok(at(MEMORY_END) < at('The interview so far'))
  assert.equal(without(r.user), (await interviewReq(ivCtx())).user)
})

void test('wire and addressed replies: the block appears once, after the relationship line', () => {
  for (const kind of [undefined, 'addressed'] as const) {
    const base = replyCtx(kind === undefined ? {} : { kind })
    const p = wireReplyPrompt({ ...base, memory: MEM })
    assert.equal(occurrences(p, MEMORY_START), 1)
    assert.ok(p.indexOf('You like Skater A') < p.indexOf(MEMORY_START))
    assert.ok(p.indexOf(MEMORY_END) < p.indexOf('Task: answer'))
    assert.equal(without(p), wireReplyPrompt(base))
  }
})

void test('the judge never gets the memory block, even when the context carries it', async () => {
  const c = capture()
  await judgeAnswer(
    c.call,
    {
      ...askCtx({ memory: MEM }),
      history: [{ question: 'How was it?', answer: null }],
      answer: 'Fine.',
      followUpAllowed: false,
    },
    noRecord,
  )
  assert.ok(c.reqs.length > 0)
  for (const r of c.reqs) assert.ok(!r.user.includes(MEMORY_START))
})

// ── Number and name checks ─────────────────────────────────────────────────

void test('scrum question: a memory number passes the code check; without memory it is rewritten', async () => {
  const text = 'Skater A, 47 days away and straight back in. What changed?'
  const on = answering(text)
  assert.equal(await askQuestion(on.call, askCtx({ memory: MEM }), noRecord), text)
  // The review pass sees the memory lines as trusted material.
  const review = on.reqs.find((x) => x.purpose === 'review')!
  assert.ok(review.user.includes('Skater A returns after 47 days without a game.'))
  const off = answering(text)
  assert.equal(await askQuestion(off.call, askCtx(), noRecord), FALLBACK_QUESTION('Skater A'))
  assert.match(off.reqs[1]!.user, /The number 47 is not on the fact sheet/)
})

void test('interview question: a memory number passes; a second teammate still fails with memory on', async () => {
  const ok = 'Skater A, 47 days away and straight back in. What changed?'
  const on = answering(ok)
  assert.equal(await askInterviewQuestion(on.call, ivCtx({ memory: MEM }), noRecord), ok)
  const off = answering(ok)
  assert.equal(await askInterviewQuestion(off.call, ivCtx(), noRecord), null)

  const other = answering('Skater A, did Skater B help you after 47 days away?')
  assert.equal(await askInterviewQuestion(other.call, ivCtx({ memory: MEM }), noRecord), null)
  assert.match(other.reqs[1]!.user, /Name only Skater A/)
})

void test('scrum and interview: a teammate the memory lines name may be named; one they do not name still fails', async () => {
  const named = { ...MEM, namedPlayers: ['Skater B'] }
  const q = 'Skater A, when is Skater B back after 47 days away?'
  const okScrum = answering(q)
  assert.equal(await askQuestion(okScrum.call, askCtx({ memory: named }), noRecord), q)
  const noScrum = answering(q)
  assert.equal(
    await askQuestion(noScrum.call, askCtx({ memory: MEM }), noRecord),
    FALLBACK_QUESTION('Skater A'),
  )
  const okIv = answering(q)
  assert.equal(await askInterviewQuestion(okIv.call, ivCtx({ memory: named }), noRecord), q)
  const noIv = answering(q)
  assert.equal(await askInterviewQuestion(noIv.call, ivCtx({ memory: MEM }), noRecord), null)
})

void test('wire reply: a memory number passes the code check; a second teammate still fails', () => {
  assert.deepEqual(
    wireReplyProblems('Back after 47 days, Skater A. Good.', replyCtx({ memory: MEM })),
    [],
  )
  assert.match(
    wireReplyProblems('Back after 47 days, Skater A. Good.', replyCtx()).join(' '),
    /The number 47 is not on the fact sheet/,
  )
  assert.match(
    wireReplyProblems('Skater B was away 47 days too.', replyCtx({ memory: MEM })).join(' '),
    /Name only Skater A/,
  )
})

void test('wire reply: the review sees the memory lines as trusted material', async () => {
  const reqs: Req[] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    return Promise.resolve({
      json:
        req.purpose === 'review'
          ? { ok: true, problems: [] }
          : { answer: true, text: 'Back after 47 days, Skater A.' },
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  const out = await writeWireReply(call, replyCtx({ memory: MEM }), noRecord)
  assert.equal(out, 'Back after 47 days, Skater A.')
  assert.ok(reqs.find((r) => r.purpose === 'review')!.user.includes('returns after 47 days'))
})

// ── The loader path ────────────────────────────────────────────────────────

void test('readPressMemory: no method gives null; a failing read is logged and gives null', async () => {
  const logs: string[] = []
  const args = {
    writer: 'scrum',
    now: new Date(0),
    reporter: 'mercer',
    facts: res.facts,
    conversationPlayerId: 1,
    already: alreadyGiven({}),
  } as const
  assert.equal(await readPressMemory({}, (m) => logs.push(m), '[t]', args), null)
  assert.equal(
    await readPressMemory(
      { loadMemory: () => Promise.reject(new Error('db down')) },
      (m) => logs.push(m),
      '[t]',
      args,
    ),
    null,
  )
  assert.deepEqual(logs, ['[t]: memory not read (db down)'])
})

/** The scrum path: Skater A's first question, with a scripted model; returns the world. */
async function scrumWorld(setupStore: (s: ReturnType<typeof setup>['store']) => void = () => {}) {
  const m = answering('Skater A, what changed after the first period?')
  const t = setup({ model: m.call })
  const personId = await scrumWithPerson(t)
  t.store.gmNotes = [
    {
      id: 7,
      playerId: 1,
      playerName: 'Skater A',
      note: 'Skater A broke a stick on the post.',
      matchId: 90001,
      critical: false,
    },
  ]
  setupStore(t.store)
  await startScrumQuestion(t.deps, config('live'), personId)
  return { t, m }
}

void test('scrum path: the loader is asked for Skater A as conversation partner, with what the prompt already says', async () => {
  const { t, m } = await scrumWorld((s) => {
    s.memory = MEM
  })
  assert.equal(t.store.memoryCalls.length, 1)
  const call = t.store.memoryCalls[0]!
  assert.equal(call.writer, 'scrum')
  assert.equal(call.conversationPlayerId, 1)
  assert.deepEqual(call.forbiddenNames, res.forbiddenNames)
  assert.ok(call.reporter !== null && call.already.relationshipPairs.has(pairKey(1, call.reporter)))
  assert.ok(call.already.gmNoteIds.has(7))
  const write = m.reqs.find((r) => r.purpose === 'write')!
  assert.equal(occurrences(write.user, MEMORY_START), 1)
  assert.ok(write.user.includes('Skater A: back after 47 days away.'))
})

void test('scrum path: the pinned storyline key is passed as already given (the prompt carries the angle)', async () => {
  const { t } = await scrumWorld((s) => {
    s.memory = MEM
    s.pinned = { id: 12, title: 'Title', angle: 'An angle', stances: [] }
  })
  assert.equal(t.store.memoryCalls[0]!.already.pinnedStorylineKey, 'gm:pin:12')
  const none = await scrumWorld((s) => {
    s.memory = MEM
  })
  assert.equal(none.t.store.memoryCalls[0]!.already.pinnedStorylineKey, null)
})

void test('scrum path: switch OFF (loader returns null) and no loader at all give the same prompt as before', async () => {
  const off = await scrumWorld()
  const none = await scrumWorld((s) => {
    ;(s as unknown as { loadMemory?: unknown }).loadMemory = undefined
  })
  assert.equal(off.t.store.memoryCalls.length, 1)
  const a = off.m.reqs.find((r) => r.purpose === 'write')!
  const b = none.m.reqs.find((r) => r.purpose === 'write')!
  assert.ok(!a.user.includes(MEMORY_START))
  assert.equal(a.user, b.user)
  assert.equal(a.system, b.system)
  const on = await scrumWorld((s) => {
    s.memory = MEM
  })
  assert.equal(without(on.m.reqs.find((r) => r.purpose === 'write')!.user), a.user)
})

void test('scrum path: a throwing loader logs "memory not read" and the question is still written', async () => {
  const { t } = await scrumWorld((s) => {
    s.memoryError = new Error('relation news_memory_switch does not exist')
  })
  assert.ok(t.logs.some((l) => /memory not read \(relation news_memory_switch/.test(l)))
  assert.equal(t.store.people[0]!.questionsAsked, 1)
  assert.ok(t.sent.at(-1)!.msg.content.includes('what changed after the first period?'))
})

void test('interview path: the loader is asked for the interviewed player; the block reaches the question', async () => {
  const run = async (memory: MemoryForWriter | null, withLoader = true) => {
    const m = interviewModel({ questions: ['How did the night go for you?'] })
    const t = interviewSetup({ model: m.call })
    t.store.memory = memory
    if (!withLoader) (t.store as unknown as { loadMemory?: unknown }).loadMemory = undefined
    const cfg = config('live')
    await onGmInterview(t.deps, cfg, GM, { player: USER_A, reporter: 'barlow', topic: null })
    await runPressPass(t.deps, cfg)
    await onInterviewAccept(t.deps, cfg, 1, USER_A)
    return { t, m }
  }
  const on = await run(MEM)
  assert.equal(on.t.store.memoryCalls.length, 1)
  const call = on.t.store.memoryCalls[0]!
  assert.equal(call.writer, 'interview')
  assert.equal(call.conversationPlayerId, 1)
  assert.equal(call.reporter, 'barlow')
  assert.ok(call.already.relationshipPairs.has(pairKey(1, 'barlow')))
  const write = on.m.reqs.find((r) => r.purpose === 'write')!
  assert.equal(occurrences(write.user, MEMORY_START), 1)

  const off = await run(null)
  const none = await run(null, false)
  const a = off.m.reqs.find((r) => r.purpose === 'write')!
  const b = none.m.reqs.find((r) => r.purpose === 'write')!
  assert.ok(!a.user.includes(MEMORY_START))
  assert.equal(a.user, b.user)
  assert.equal(without(write.user), a.user)

  // A throwing loader: logged, and the question is still asked.
  const m = interviewModel({ questions: ['How did the night go for you?'] })
  const t = interviewSetup({ model: m.call })
  t.store.memoryError = new Error('db down')
  const cfg = config('live')
  await onGmInterview(t.deps, cfg, GM, { player: USER_A, reporter: 'barlow', topic: null })
  await runPressPass(t.deps, cfg)
  await onInterviewAccept(t.deps, cfg, 1, USER_A)
  assert.ok(t.logs.some((l) => /memory not read \(db down\)/.test(l)))
  assert.equal(t.sent.at(-1)!.msg.content, `<@${USER_A}> How did the night go for you?`)
})

// ── Replies ────────────────────────────────────────────────────────────────

const ANSWER = 'Saw it. Still waiting on the next one, Skater A.'
const REPLY = 'Bet you never saw that backhand coming'

function replyWorld(memory: MemoryForWriter | null) {
  const reqs: Req[] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    return Promise.resolve({
      json: req.purpose === 'review' ? { ok: true, problems: [] } : { answer: true, text: ANSWER },
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  const t = setup({ model: call, response: oct12Response('game') })
  withReplyStore(t.store)
  t.store.memory = memory
  t.store.discordIds.set(4, '200000000000000004')
  const cfg = { ...config('live'), typedAnswers: true, wireReplies: true }
  return { t, cfg, reqs }
}

void test('reply path: the loader is asked for the speaker; the block reaches the reply writer', async () => {
  const run = async (memory: MemoryForWriter | null) => {
    const w = replyWorld(memory)
    let id = 20
    while (!wireReplyChosen(id, USER_A)) id++
    w.t.store.items.push(itemRow({ id, reporter: 'mercer', body: 'Post.' }))
    await onWireReply(w.t.deps, w.cfg, {
      userId: USER_A,
      messageId: 'member-reply-1',
      targetMessageId: `msg-${String(id)}`,
      text: REPLY,
    })
    return w
  }
  const on = await run(MEM)
  assert.equal(on.t.store.memoryCalls.length, 1)
  const call = on.t.store.memoryCalls[0]!
  assert.equal(call.writer, 'reply')
  assert.equal(call.reporter, 'mercer')
  assert.equal(call.conversationPlayerId, 1)
  assert.ok(call.already.relationshipPairs.has(pairKey(1, 'mercer')))
  const write = on.reqs.find((r) => r.purpose === 'write')!
  assert.equal(occurrences(write.user, MEMORY_START), 1)

  const off = await run(null)
  const a = off.reqs.find((r) => r.purpose === 'write')!
  assert.ok(!a.user.includes(MEMORY_START))
  assert.equal(without(write.user), a.user)
})

void test('reply path: a "Leave me out" speaker never reaches the loader', async () => {
  const w = replyWorld(MEM)
  const target = 'msg-20'
  w.t.store.items.push(itemRow({ id: 20, reporter: 'mercer' }))
  await onWireReply(w.t.deps, w.cfg, {
    userId: '200000000000000004',
    messageId: 'm1',
    targetMessageId: target,
    text: REPLY,
  })
  assert.equal(w.t.store.memoryCalls.length, 0)
  assert.equal(w.reqs.length, 0)
})

void test('reply memory: an abuse reply gets no memory and does not call the loader', async () => {
  const w = replyWorld(MEM)
  const base = {
    res,
    reporter: 'mercer',
    playerId: 1,
    tag: '[t]',
  } as const
  assert.equal(await replyMemory(w.t.deps, { ...base, abuse: 'strong' }), null)
  assert.equal(await replyMemory(w.t.deps, { ...base, abuse: 'severe' }), null)
  assert.equal(w.t.store.memoryCalls.length, 0)
  assert.deepEqual(await replyMemory(w.t.deps, { ...base, abuse: undefined }), MEM)
  assert.equal(w.t.store.memoryCalls.length, 1)
})

// ── Offers (step 2, C14): the press writers record the storylines they were offered ──────────────

type Offer = Parameters<NonNullable<PressMemoryStore['noteOffers']>>[0]
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))
const OFFER_ARGS = {
  writer: 'scrum',
  now: new Date(0),
  reporter: 'mercer',
  facts: res.facts,
  conversationPlayerId: 1,
  already: alreadyGiven({}),
} as const
const TWO_STORIES: MemoryForWriter = { ...MEM, offeredStorylineIds: [5, 6] }
const attach = (store: object, fn: (a: Offer) => Promise<void>) => {
  ;(store as { noteOffers?: unknown }).noteOffers = fn
}

void test('readPressMemory: with an offer argument the memory and the offer go to noteOffers', async () => {
  const notes: Offer[] = []
  const store: PressMemoryStore = {
    loadMemory: () => Promise.resolve(TWO_STORIES),
    noteOffers: (a) => Promise.resolve(void notes.push(a)),
  }
  const at = new Date(5)
  const out = await readPressMemory(store, () => {}, '[t]', OFFER_ARGS, {
    writer: 'scrum',
    isTest: true,
    at,
  })
  assert.equal(out, TWO_STORIES)
  assert.deepEqual(notes, [{ mem: TWO_STORIES, writer: 'scrum', isTest: true, at }])
})

void test('readPressMemory: no offer argument, a null memory or no noteOffers record nothing', async () => {
  const notes: Offer[] = []
  const noteOffers = (a: Offer) => Promise.resolve(void notes.push(a))
  const offer = { writer: 'scrum', isTest: false, at: new Date(0) } as const
  await readPressMemory(
    { loadMemory: () => Promise.resolve(MEM), noteOffers },
    () => {},
    '[t]',
    OFFER_ARGS,
  )
  await readPressMemory(
    { loadMemory: () => Promise.resolve(null), noteOffers },
    () => {},
    '[t]',
    OFFER_ARGS,
    offer,
  )
  assert.deepEqual(notes, [])
  const out = await readPressMemory(
    { loadMemory: () => Promise.resolve(MEM) },
    () => {},
    '[t]',
    OFFER_ARGS,
    offer,
  )
  assert.equal(out, MEM)
})

void test('readPressMemory: a throwing or rejecting noteOffers is logged and the memory is unchanged', async () => {
  const logs: string[] = []
  const offer = { writer: 'interview', isTest: false, at: new Date(0) } as const
  const rejecting = await readPressMemory(
    {
      loadMemory: () => Promise.resolve(MEM),
      noteOffers: () => Promise.reject(new Error('db down')),
    },
    (m) => logs.push(m),
    '[t]',
    OFFER_ARGS,
    offer,
  )
  const throwing = await readPressMemory(
    {
      loadMemory: () => Promise.resolve(MEM),
      noteOffers: () => {
        throw new Error('boom')
      },
    },
    (m) => logs.push(m),
    '[t]',
    OFFER_ARGS,
    offer,
  )
  await flush()
  assert.equal(rejecting, MEM)
  assert.equal(throwing, MEM)
  assert.deepEqual([...logs].sort(), [
    '[t]: memory offers not recorded (boom)',
    '[t]: memory offers not recorded (db down)',
  ])
})

void test('readPressMemory: a noteOffers that never settles does not hold the writer', async () => {
  const out = await readPressMemory(
    { loadMemory: () => Promise.resolve(MEM), noteOffers: () => new Promise<void>(() => {}) },
    () => {},
    '[t]',
    OFFER_ARGS,
    { writer: 'scrum', isTest: false, at: new Date(0) },
  )
  assert.equal(out, MEM)
})

void test('scrum path: the two offered storylines are recorded as scrum offers, live and test', async () => {
  const notes: Offer[] = []
  const { t } = await scrumWorld((s) => {
    s.memory = TWO_STORIES
    attach(s, (a) => Promise.resolve(void notes.push(a)))
  })
  await flush()
  assert.equal(notes.length, 1)
  assert.equal(notes[0]!.mem, TWO_STORIES)
  assert.equal(notes[0]!.mem.offeredStorylineIds.length, 2)
  assert.equal(notes[0]!.writer, 'scrum')
  assert.equal(notes[0]!.isTest, false)
  assert.equal(t.store.memoryCalls.length, 1)
})

void test('scrum path: a test scrum records its offers as test; a null memory records none', async () => {
  const notes: Offer[] = []
  await scrumWorld((s) => {
    s.memory = TWO_STORIES
    attach(s, (a) => Promise.resolve(void notes.push(a)))
    for (const sc of s.scrums) sc.isTest = true
  })
  await flush()
  assert.deepEqual(
    notes.map((n) => [n.writer, n.isTest]),
    [['scrum', true]],
  )
  const none: Offer[] = []
  await scrumWorld((s) => {
    s.memory = null
    attach(s, (a) => Promise.resolve(void none.push(a)))
  })
  await flush()
  assert.deepEqual(none, [])
})

void test('scrum path: a throwing noteOffers does not change the question', async () => {
  const ok = await scrumWorld((s) => {
    s.memory = TWO_STORIES
  })
  const bad = await scrumWorld((s) => {
    s.memory = TWO_STORIES
    attach(s, () => Promise.reject(new Error('db down')))
  })
  await flush()
  const a = ok.m.reqs.find((r) => r.purpose === 'write')!
  const b = bad.m.reqs.find((r) => r.purpose === 'write')!
  assert.equal(a.user, b.user)
  assert.ok(bad.t.logs.some((l) => /memory offers not recorded \(db down\)/.test(l)))
})

void test('interview path: the offers are recorded as interview offers; trial mode is a test', async () => {
  const run = async (mode: 'live' | 'trial', memory: MemoryForWriter | null) => {
    const notes: Offer[] = []
    const m = interviewModel({ questions: ['How did the night go for you?'] })
    const t = interviewSetup({ model: m.call })
    t.store.memory = memory
    attach(t.store, (a) => Promise.resolve(void notes.push(a)))
    const cfg = config(mode)
    await onGmInterview(t.deps, cfg, GM, { player: USER_A, reporter: 'barlow', topic: null })
    await runPressPass(t.deps, cfg)
    await onInterviewAccept(t.deps, cfg, 1, USER_A)
    await flush()
    return notes
  }
  const live = await run('live', TWO_STORIES)
  assert.deepEqual(
    live.map((n) => [n.writer, n.isTest, n.mem.offeredStorylineIds]),
    [['interview', false, [5, 6]]],
  )
  const trial = await run('trial', TWO_STORIES)
  assert.deepEqual(
    trial.map((n) => [n.writer, n.isTest]),
    [['interview', true]],
  )
  assert.deepEqual(await run('live', null), [])
})

void test('reply path: a reply read records no offers', async () => {
  const notes: Offer[] = []
  const w = replyWorld(MEM)
  attach(w.t.store, (a) => Promise.resolve(void notes.push(a)))
  assert.deepEqual(
    await replyMemory(w.t.deps, {
      res,
      reporter: 'mercer',
      playerId: 1,
      tag: '[t]',
      abuse: undefined,
    }),
    MEM,
  )
  await flush()
  assert.deepEqual(notes, [])
})
