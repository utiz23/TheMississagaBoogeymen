import test from 'node:test'
import assert from 'node:assert/strict'
import type { MemoryForWriter, MemoryStoryline } from '@eanhl/db/news'
import { EMPTY_ALREADY } from './format.ts'
import {
  formatDryRun,
  heldBack,
  runDryRun,
  tokensOfChars,
  type DryRunPlan,
  type DryRunReport,
} from './dryrun.ts'

const plan = (writer: DryRunPlan['writer'], conv: number | null = null): DryRunPlan => ({
  writer,
  label: `${writer} sample`,
  reporter: null,
  conversationPlayerId: conv,
  already: EMPTY_ALREADY,
})
const WRITERS = [
  'game_post',
  'game_article',
  'night',
  'week',
  'scrum',
  'interview',
  'reply',
] as const

const mem = (
  text: string,
  ids: number[] = [],
  blocked: MemoryForWriter['blocked'] = [],
): MemoryForWriter => ({
  cards: [{ playerId: 1, name: 'Player A', text }],
  storylines: ids.map((id) => ({ id, text: `line ${String(id)}` })),
  numbers: [],
  offeredStorylineIds: ids,
  blocked,
  chars: text.length,
  claimLineCount: 0,
})
const story = (
  id: number,
  title: string,
  subjects: number[],
  kind = 'claim_contradicted',
): MemoryStoryline =>
  ({ id, title, kind, subjectPlayerIds: subjects }) as unknown as MemoryStoryline

function report(over: Partial<DryRunReport>): DryRunReport {
  return {
    target: 'night 2026-01-01',
    switchOn: true,
    forceOn: false,
    runs: [],
    held: [],
    activeStorylines: 0,
    ...over,
  }
}

void test('a fake night lists every writer once, with its block and size', async () => {
  const plans = WRITERS.map((w) => plan(w))
  const runs = await runDryRun(plans, (p) => Promise.resolve(mem(`Card for ${p.writer}.`)))
  const text = formatDryRun(report({ runs }))
  for (const w of WRITERS) {
    assert.equal(text.split(`WRITER ${w}:`).length - 1, 1, `${w} appears once`)
    assert.ok(text.includes(`Card for ${w}.`))
  }
  assert.match(text, /block: \d+ chars, about \d+ tokens/)
  assert.ok(text.includes('MEMORY (what the desk remembers'))
})

void test('a storyline held for an absent member shows only in the step 2 section', async () => {
  const runs = await runDryRun([plan('night'), plan('interview', 5)], (p) =>
    Promise.resolve(
      p.writer === 'night'
        ? mem('Card.', [], [{ storylineId: 9, reason: 'absent_member' }])
        : mem('Card.'),
    ),
  )
  const stories = [story(9, 'Player B has not played since 2026-11-08', [2])]
  const held = heldBack(runs, stories, new Set([1]))
  const text = formatDryRun(report({ runs, held, activeStorylines: 1 }))
  const [perWriter, step2] = text.split('BLOCKED UNTIL STEP 2')
  assert.ok(!perWriter!.includes('Player B has not played'))
  assert.ok(step2!.includes('#9 Player B has not played since 2026-11-08'))
})

void test('the loader returning nothing still lists the absent-member storylines', async () => {
  const runs = await runDryRun([plan('game_post')], () => Promise.resolve(null))
  const held = heldBack(runs, [story(3, 'Player C away', [7])], new Set([1]))
  assert.deepEqual(
    held.map((h) => [h.storylineId, h.reason]),
    [[3, 'absent_member']],
  )
  const text = formatDryRun(report({ runs, held }))
  assert.ok(text.includes('no MEMORY block'))
  assert.ok(text.includes('#3 Player C away'))
})

void test('a trusted storyline about an absent member is not held back (it may name him)', async () => {
  const runs = await runDryRun([plan('game_post')], () => Promise.resolve(null))
  assert.deepEqual(heldBack(runs, [story(3, 'Player C away', [7], 'absence')], new Set([1])), [])
})

void test('a storyline about the conversation partner is not held back', async () => {
  const runs = await runDryRun([plan('interview', 7)], () => Promise.resolve(null))
  assert.deepEqual(heldBack(runs, [story(3, 'Player C away', [7])], new Set([1])), [])
})

void test('switch OFF without --force-on says writers receive nothing and still prints the blocks', async () => {
  const runs = await runDryRun([plan('night')], () => Promise.resolve(mem('Card.')))
  const text = formatDryRun(report({ runs, switchOn: false, forceOn: false }))
  assert.ok(text.includes('switch is OFF: writers receive nothing'))
  assert.ok(text.includes('| Card.'))
  const forced = formatDryRun(report({ runs, switchOn: false, forceOn: true }))
  assert.ok(forced.includes('computed as if ON (--force-on)'))
})

void test('a failing loader is shown, not thrown', async () => {
  const runs = await runDryRun([plan('week')], () => Promise.reject(new Error('read failed')))
  assert.equal(runs[0]!.error, 'read failed')
  assert.ok(formatDryRun(report({ runs })).includes('would run without memory'))
})

void test("the harness only reads: a loader that writes would be the caller's fault, and chars/4 is the estimate", () => {
  assert.equal(tokensOfChars(400), 100)
  assert.equal(tokensOfChars(401), 101)
})

void test('a club-wide storyline (no player subject) is never held for the naming rule', async () => {
  const runs = await runDryRun([plan('game_post')], () => Promise.resolve(null))
  assert.deepEqual(heldBack(runs, [story(4, 'Club Finals closed', [])], new Set([1])), [])
})
