import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { FO_BOT_IDS } from './config.ts'
import { lineProblems, type FoProblemCode } from './checks.ts'
import {
  DROPPED_NAMES,
  FO_CAST_NAMES,
  FO_VOICES,
  pairAttitudes,
  voiceBlock,
  type FoSpeaker,
} from './voices.ts'
import { CAST_NAMES } from '../news/fact-check.ts'

const sha = (s: string): string => createHash('sha256').update(s).digest('hex')

// Words a voice text must not hold. A voice is prompt text, not a posted line, so only the classes
// that must never appear anywhere in the front office are checked.
const NEVER: readonly FoProblemCode[] = [
  'crude',
  'mild',
  'private_word',
  'private_state',
  'per_point',
  'salary_mock',
  'name_not_allowed',
  'mention',
]

void test('there is one voice per front office speaker, with a bio and a voice brief', () => {
  assert.deepEqual(Object.keys(FO_VOICES).sort(), [...FO_BOT_IDS].sort())
  for (const id of FO_BOT_IDS) {
    const v = FO_VOICES[id]
    assert.equal(v.id, id)
    assert.ok(v.bio.length > 60 && v.bio.length < 500, `${id} bio length`)
    // a short voice brief: one or two paragraphs (bible header)
    const paragraphs = v.voice.split('\n\n')
    assert.ok(paragraphs.length >= 1 && paragraphs.length <= 2, `${id} paragraphs`)
  }
})

void test('no voice text holds a swear word, a private word, a real or dropped name', () => {
  for (const id of FO_BOT_IDS) {
    for (const speaker of FO_BOT_IDS) {
      const block = voiceBlock(id, [speaker])
      // A voice block is instruction text, not a posted line: its sentences start with verbs
      // ("Praise is brief", "Humour is blunt"). Lower the first letter of each sentence so the
      // check still reads every name inside a sentence, as it did before the sentence-start rule.
      const prose = block.replace(
        /(^|[.!?:"\n]\s*)(\p{Lu})/gu,
        (_m, a: string, b: string) => `${a}${b.toLowerCase()}`,
      )
      const bad = lineProblems(prose, {
        allowedNumbers: [],
        allowedNames: [],
        dealSigned: true,
        maxSentences: 1000,
        maxChars: 100_000,
      })
        .map((p) => p.code)
        .filter((c) => NEVER.includes(c))
      assert.deepEqual(bad, [], `${id} with ${speaker}`)
    }
    for (const n of DROPPED_NAMES) {
      assert.ok(!voiceBlock(id, [...FO_BOT_IDS]).includes(n), `${id} ${n}`)
    }
  }
})

void test('the bible samples with swear words are not used (Bunk, Hal, Sully are clean)', () => {
  for (const id of FO_BOT_IDS) {
    const text = voiceBlock(id, [...FO_BOT_IDS])
    assert.ok(!/\bhell\b|\bdamn\b|\bcrap\b/i.test(text), id)
    assert.ok(!/sleazeball|sleazy/i.test(text), `${id} no crude label`)
  }
})

void test('the character rules hold in the voice text', () => {
  assert.match(FO_VOICES.dot.voice, /never compare pay with production/)
  assert.match(FO_VOICES.dot.voice, /never make fun of a salary/)
  assert.match(FO_VOICES.bunk.voice, /never state a dollar figure/)
  assert.match(FO_VOICES.hal.voice, /approve nothing/)
  assert.match(FO_VOICES.sully.voice, /never accept for the player/)
  assert.match(FO_VOICES.sully.voice, /no better terms/)
  assert.match(FO_VOICES.ray.voice, /presses Accept on a term sheet/)
})

void test('pair attitude only for the speakers present, never toward himself', () => {
  assert.deepEqual(pairAttitudes('ray', []), [])
  assert.deepEqual(pairAttitudes('ray', ['ray']), [])
  const withDot = pairAttitudes('ray', ['ray', 'dot'])
  assert.equal(withDot.length, 1)
  assert.match(withDot[0] ?? '', /^Dot Vasquez: /)
  assert.equal(pairAttitudes('sully', ['ray', 'dot', 'bunk', 'hal', 'sully']).length, 4)
  // a speaker who is not present is never mentioned
  assert.ok(!voiceBlock('ray', ['dot']).includes('Bunk McAllister:'))
  assert.ok(voiceBlock('ray', ['dot']).includes('Dot Vasquez:'))
})

void test('the cast list holds the five names and Wade Barlow, long forms and no dropped name', () => {
  for (const n of [
    'Ray Dufresne',
    'Dot Vasquez',
    'Bunk McAllister',
    'Hal Brennan',
    'Sully Price',
    'Wade Barlow',
  ]) {
    assert.ok(FO_CAST_NAMES.includes(n), n)
  }
  assert.ok(FO_CAST_NAMES.includes('Raymond'))
  for (const d of DROPPED_NAMES) assert.ok(!FO_CAST_NAMES.includes(d), d)
})

// Pinned: a change of a voice text is a deliberate change. Update the hashes in the same commit.
void test('voice blocks are pinned', () => {
  const pins: Record<FoSpeaker, string> = {
    ray: '7904c2b4b5576e6ba68e6f4086dfa1f6aebe35d8c8283b583a9a0710fb3eb721',
    dot: 'd25c76cee03126037ed6d70f7d11d6bc6f04636d9b37fee5cf097c6a0cb1aba1',
    bunk: '392715df20fb1115ed55820e71f133725b360a22281b0fa99ae64e125af9c992',
    hal: 'ca97fdab431d4ef91ae0a40ee2e94c8ba89eb68973c68841b1a4031a69c36337',
    sully: '3e39654a3426158cbec2e99ed35156fe1feb92e621e449d44dda65ae762af4b2',
  }
  const got = Object.fromEntries(FO_BOT_IDS.map((id) => [id, sha(voiceBlock(id, [...FO_BOT_IDS]))]))
  assert.deepEqual(got, pins)
})

void test("the news desk's copy of the cast names is the cast", () => {
  assert.deepEqual(
    [...CAST_NAMES].sort(),
    Object.values(FO_VOICES)
      .map((v) => v.name)
      .sort(),
  )
})
