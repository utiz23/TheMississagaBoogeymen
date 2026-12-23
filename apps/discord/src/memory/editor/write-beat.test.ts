import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemoryForWriter } from '@eanhl/db/news'
import type { Usage } from '../../news/cost.ts'
import { oct12Response } from '../../news/test-fixtures.ts'
import type { ModelCall } from '../../news/writer.ts'
import type { Beat } from './extract.ts'
import { BEAT_MAX_CHARS, beatProblems, writeBeatText } from './write-beat.ts'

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
