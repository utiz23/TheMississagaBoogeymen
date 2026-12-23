import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemoryForWriter } from '@eanhl/db/news'
import type { Usage } from '../../news/cost.ts'
import { sheet } from '../../news/prompts.ts'
import { oct12Response } from '../../news/test-fixtures.ts'
import type { ModelCall } from '../../news/writer.ts'
import type { Beat } from './extract.ts'
import {
  BEAT_MAX_CHARS,
  OUT_NAME_PROBLEM,
  beatProblems,
  beatSheet,
  writeBeatText,
} from './write-beat.ts'

const USAGE: Usage = { input_tokens: 500, output_tokens: 50 }

void test('beat limits are 280 reply, 600 wire, 900 Ray', () => {
  assert.deepEqual(BEAT_MAX_CHARS, { reply: 280, wire: 600, ray: 900 })
})

void test('a number not in the list fails', () => {
  assert.deepEqual(beatProblems('Stick sat out one game.', [1], 280), [])
  assert.equal(beatProblems('Stick played 6 games while suspended.', [1, 2], 280).length, 1)
  assert.equal(beatProblems('Stick played six games while suspended.', [1, 2], 280).length, 1)
  assert.deepEqual(beatProblems('Stick played 6 games while suspended.', [6], 280), [])
})

void test('a mention fails', () => {
  for (const t of [
    'Hey <@123>, nice game.',
    'Hey <@!123>, nice game.',
    'Calling <@&456> now.',
    'Listen up @everyone.',
    'Anyone @here?',
  ]) {
    const p = beatProblems(t, [], 280)
    assert.equal(p.length, 1, t)
    assert.match(p[0]!, /mention/)
  }
})

void test('a slur fails', () => {
  assert.equal(beatProblems('what a f4ggot move', [4], 280).length, 1)
  assert.equal(beatProblems('what a faggot move', [], 280).length, 1)
})

void test('a beat over maxChars fails', () => {
  assert.deepEqual(beatProblems('x'.repeat(280), [], 280), [])
  assert.equal(beatProblems('x'.repeat(281), [], 280).length, 1)
  assert.deepEqual(beatProblems('x'.repeat(600), [], BEAT_MAX_CHARS.wire), [])
})

const BEAT: Beat = {
  author: { kind: 'reporter', id: 'pettibone' },
  size: 'small',
  aboutKey: 'conflict:3:2026-12-22',
  aboutSource: null,
  replyTo: null,
  factToSave: null,
  why: 'Stick played the night after his one-game suspension',
}

const MEMORY: MemoryForWriter = {
  cards: [],
  storylines: [
    { id: 4, text: "In the club's story: Stick Menace is suspended for one game (12-21)." },
  ],
  numbers: [12, 21],
  offeredStorylineIds: [4],
  blocked: [],
  claimLineCount: 0,
  chars: 0,
  banter: ['Chat mood (banter, not fact): Beev is mad at Ray'],
  chatQuotes: ['this suspension is fucking stupid'],
}

type Req = Parameters<ModelCall>[0]

function scripted(answers: unknown[]): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  let i = 0
  const call: ModelCall = (req) => {
    reqs.push(req)
    const json = answers[i++] ?? null
    return Promise.resolve({ json, refused: false, model: 'claude-test', usage: USAGE })
  }
  return { call, reqs }
}

const OK_REVIEW = { ok: true, problems: [] }

function args() {
  return {
    voice: 'Gord Pettibone: grumpy old-school columnist.',
    memory: MEMORY,
    chatQuotes: MEMORY.chatQuotes ?? [],
    allowedNumbers: [0, 1, 12, 21],
    maxChars: BEAT_MAX_CHARS.wire,
    facts: oct12Response('night').facts,
    sourceLines: ['Ray: Stick Menace is suspended for one game.'],
    outNames: ['Quiet Quinn', 'QQ'],
  }
}

void test('writes a checked beat: write, review, text back, every call recorded', async () => {
  const text = 'In the club story Stick Menace was meant to sit. He did not. Gord has notes.'
  const { call, reqs } = scripted([{ text }, OK_REVIEW])
  const rows: string[] = []
  const out = await writeBeatText(call, BEAT, args(), (p) => {
    rows.push(p)
    return Promise.resolve()
  })
  assert.equal(out, text)
  assert.deepEqual(rows, ['write', 'review'])
  assert.match(reqs[0]!.system, /Gord Pettibone: grumpy/)
  assert.match(reqs[0]!.user, /Stick played the night after/)
  assert.match(reqs[0]!.user, /Ray: Stick Menace is suspended/)
  assert.match(reqs[0]!.user, /club's story/)
  // the chat lines go to the review as quotable lines
  assert.match(reqs[1]!.user, /this suspension is fucking stupid/)
})

void test('a beat with a ping is rewritten, then given up', async () => {
  const bad = { text: 'Hey <@123>, sit down.' }
  const { call, reqs } = scripted([bad, bad, bad])
  const out = await writeBeatText(call, BEAT, args(), () => Promise.resolve())
  assert.equal(out, null)
  assert.ok(reqs.every((r) => r.purpose === 'write'))
  assert.match(reqs[1]!.user, /mention/i)
})

void test('a throwing call gives null', async () => {
  const call: ModelCall = () => Promise.reject(new Error('down'))
  assert.equal(await writeBeatText(call, BEAT, args(), () => Promise.resolve()), null)
})

void test('a left-out name fails', () => {
  const out = ['Quiet Quinn', 'QQ']
  assert.deepEqual(beatProblems('Quiet Quinn sat out.', [], 280, out), [OUT_NAME_PROBLEM])
  assert.deepEqual(beatProblems('and qq is back', [], 280, out), [OUT_NAME_PROBLEM])
  assert.deepEqual(beatProblems('Quiet\nQuinn sat out.', [], 280, out), [OUT_NAME_PROBLEM])
  assert.deepEqual(beatProblems('QQuick hands tonight', [], 280, out), [])
  assert.deepEqual(beatProblems('Quiet Quinn sat out.', [], 280), [])
})

void test('the writer and the review never see a left-out name', async () => {
  const { call, reqs } = scripted([{ text: 'Stick sat. Gord saw it.' }, OK_REVIEW])
  const a = {
    ...args(),
    sourceLines: ['Beev: Quiet Quinn should sit too'],
    chatQuotes: ['qq is a bum and so is stick'],
  }
  const out = await writeBeatText(call, { ...BEAT, why: 'QQ and Stick, both out' }, a, () =>
    Promise.resolve(),
  )
  assert.equal(out, 'Stick sat. Gord saw it.')
  for (const r of reqs) {
    const all = `${r.system}\n${r.user}`
    assert.ok(!/quiet quinn|\bqq\b/i.test(all), r.purpose)
  }
  assert.match(reqs[0]!.user, /left out/)
})

void test('a beat that names a left-out player is not returned', async () => {
  const bad = { text: 'Quiet Quinn sat too.' }
  const { call } = scripted([bad, bad])
  assert.equal(await writeBeatText(call, BEAT, args(), () => Promise.resolve()), null)
})

void test('numbers in the source lines are allowed', async () => {
  const { call } = scripted([{ text: 'Stick sits 3 games.' }, OK_REVIEW])
  const a = { ...args(), allowedNumbers: [0, 1], sourceLines: ['Ray: Stick is out 3 games.'] }
  assert.equal(await writeBeatText(call, BEAT, a, () => Promise.resolve()), 'Stick sits 3 games.')
})

void test('the why is one line in the prompt', async () => {
  const { call, reqs } = scripted([{ text: 'Stick sat.' }, OK_REVIEW])
  await writeBeatText(call, { ...BEAT, why: 'line one\nline two' }, args(), () => Promise.resolve())
  assert.match(reqs[0]!.user, /What the post is about: line one line two\n/)
})

void test('digits inside a member name are no number; a real number still fails', () => {
  const names = ['fafafooey99']
  assert.deepEqual(beatProblems('Welcome to the club, fafafooey99.', [], 280, [], names), [])
  assert.deepEqual(beatProblems('Welcome to the club, FaFaFooey99.', [], 280, [], names), [])
  assert.equal(beatProblems('fafafooey99 scored 99 goals.', [], 280, [], names).length, 1)
  // without the names the gamertag's digits count
  assert.equal(beatProblems('Welcome, fafafooey99.', [], 280).length, 1)
})

void test('a source line with a gamertag gives no allowed number', async () => {
  const { call } = scripted([
    { text: 'fafafooey99 put up 99 points. Big debut.' },
    OK_REVIEW,
    { text: 'x' },
  ])
  const out = await writeBeatText(
    call,
    BEAT,
    {
      ...args(),
      sourceLines: ['Ray: welcome fafafooey99 to the club'],
      memberNames: ['fafafooey99'],
    },
    () => Promise.resolve(),
  )
  assert.equal(out, null)
})

// ─── The slim beat context (dry run 12-21: the full night sheet was ~30k chars a call) ─────────

void test('beatSheet keeps the night, the scores and only the subjects lines', () => {
  const full = oct12Response('night').facts
  const rich = {
    ...full,
    topFacts: [{ kind: 'x', text: 'a long ranked fact 77' }] as unknown as typeof full.topFacts,
    stances: [
      { threadKey: 'k', reporter: 'barlow', text: 'stance 88' },
    ] as unknown as typeof full.stances,
  }
  const slim = beatSheet(rich, [2])
  assert.equal(slim.key, full.key)
  assert.deepEqual(slim.nightTotals, full.nightTotals)
  assert.deepEqual(slim.people, full.people, 'every name stays on the sheet')
  assert.deepEqual(
    slim.games.map((g) => [g.opponentName, g.scoreFor, g.scoreAgainst]),
    full.games.map((g) => [g.opponentName, g.scoreFor, g.scoreAgainst]),
  )
  assert.deepEqual(
    slim.games.map((g) => g.players.map((p) => p.playerId)),
    [[2], [2]],
  )
  assert.deepEqual(slim.unlocks, [])
  assert.ok(slim.games.every((g) => g.aiGoalie === null))
  assert.deepEqual(
    slim.milestones.map((m) => m.playerId),
    [2],
  )
  assert.deepEqual(slim.topFacts, [])
  assert.deepEqual(slim.stances, [])
  assert.deepEqual(slim.threads, [])
  assert.deepEqual(slim.records, [])
  assert.ok(!sheet(slim).includes('77') && !sheet(slim).includes('88'))
  assert.ok(sheet(slim).length < sheet(rich).length)
  // no subject: the scores only
  assert.deepEqual(
    beatSheet(full, []).games.map((g) => g.players.length),
    [0, 0],
  )
})

void test('story lines: the writer gets them, the review reads them as desk notes, their numbers pass', async () => {
  const { call, reqs } = scripted([{ text: 'Stick sits 2 games, says the club.' }, OK_REVIEW])
  const out = await writeBeatText(
    call,
    BEAT,
    {
      ...args(),
      allowedNumbers: [0, 1],
      sourceLines: [],
      storyLines: ['Stick Menace is suspended for 2 games'],
    },
    () => Promise.resolve(),
  )
  assert.equal(out, 'Stick sits 2 games, says the club.')
  assert.match(reqs[0]!.user, /Story facts[^\n]*\n- Stick Menace is suspended for 2 games/)
  assert.match(reqs[1]!.user, /Notes of the desk[^\n]*\n- Stick Menace is suspended for 2 games/)
})

void test('the review knows the author, the front-office cast and the members it may name', async () => {
  const { call, reqs } = scripted([{ text: 'Welcome aboard. Ray Dufresne' }, OK_REVIEW])
  await writeBeatText(
    call,
    { ...BEAT, author: { kind: 'fo', id: 'ray' }, aboutKey: null },
    {
      ...args(),
      authorFullName: 'Ray Dufresne',
      castNames: ['Ray Dufresne', 'Bunk McAllister'],
      rosterNames: ['Beev', 'fafafooey99'],
    },
    () => Promise.resolve(),
  )
  assert.match(reqs[0]!.user, /^Write as Ray Dufresne:/)
  assert.match(reqs[0]!.user, /Club members you may name: Beev, fafafooey99/)
  const review = reqs[1]!.user
  assert.match(review, /The author is Ray Dufresne/)
  assert.match(review, /Ray Dufresne, Bunk McAllister/)
  assert.match(review, /Beev, fafafooey99/)
})

void test('a failed beat tells why (onFail)', async () => {
  const bad = { text: 'Hey <@123>, sit down.' }
  const { call } = scripted([bad, bad])
  const why: string[] = []
  const out = await writeBeatText(
    call,
    BEAT,
    { ...args(), onFail: (r: string) => void why.push(r) },
    () => Promise.resolve(),
  )
  assert.equal(out, null)
  assert.equal(why.length, 1)
  assert.match(why[0]!, /mention/)
})

void test('at most one rewrite: two writes in all', async () => {
  const bad = { text: 'Hey <@123>, sit down.' }
  const { call, reqs } = scripted([bad, bad, bad, bad])
  await writeBeatText(call, BEAT, args(), () => Promise.resolve())
  assert.equal(reqs.length, 2)
})

void test('the memory is optional', async () => {
  const { call } = scripted([{ text: 'Stick sat.' }, OK_REVIEW])
  const { memory: _m, ...rest } = args()
  assert.equal(await writeBeatText(call, BEAT, rest, () => Promise.resolve()), 'Stick sat.')
})
