import test from 'node:test'
import assert from 'node:assert/strict'
import type { DealTerms } from '@eanhl/db/front-office'
import { lineProblems } from './checks.ts'
import { fxInput } from './line-fixtures.ts'
import {
  briefContext,
  buildFoReviewPrompt,
  buildFoUserPrompt,
  makeBrief,
  statsWords,
  type FoFacts,
  type FoLineKey,
  type FoStatsFact,
} from './prompts.ts'
import { optionsMessage, optionsText } from './sheet-post.ts'
import { templateVariants } from './templates.ts'
import { routeFoCustomId } from './gateway.ts'

// Talk v2: the why-lines, the patience cue, the options block and the facts that feed them.

const OPTIONS: DealTerms[] = [
  { contractType: 'one-way', capHit: 13_375_000, seasons: 6 },
  { contractType: 'one-way', capHit: 14_450_000, seasons: 2 },
]

const DOWN: FoStatsFact = { kind: 'ppg', now: 1.4, games: 18, usual: 1.9, direction: 'down' }
const SV_DOWN: FoStatsFact = {
  kind: 'savePct',
  now: 0.8,
  games: 12,
  usual: 0.884,
  direction: 'down',
}
const OFFER_FIRST: DealTerms = { contractType: 'one-way', capHit: 13_375_000, seasons: 6 }
const STATS: FoStatsFact[] = [
  { kind: 'ppg', now: 1.4, games: 18, usual: 1.9, direction: 'down' },
  { kind: 'ppg', now: 2.3, games: 18, usual: 1.9, direction: 'up' },
  { kind: 'ppg', now: 1.9, games: 18, usual: 1.9, direction: 'level' },
  { kind: 'savePct', now: 0.8, games: 12, usual: 0.884, direction: 'down' },
  { kind: 'savePct', now: 0.915, games: 12, usual: 0.884, direction: 'up' },
]

function input(key: FoLineKey, speaker: 'ray' | 'sully', facts: FoFacts, level: 'full' | 'easy') {
  return fxInput(key, speaker, level, {
    facts,
    decision: {
      stance: key === 'final' ? 'final' : key === 'move' ? 'move' : 'hold',
      offer: OFFER_FIRST,
      reasonKeys: key === 'move' ? ['goal_met', 'contract_year'] : [],
      allowedNumbers: [13_375_000, 6, 14_450_000, 2],
      options: OPTIONS,
    },
    playerText: null,
  })
}

void test('every why-line template passes the line checks with real stats, both press levels', () => {
  let n = 0
  const keys: [FoLineKey, 'ray' | 'sully'][] = [
    ['opening', 'ray'],
    ['opening_max', 'ray'],
    ['opening_above', 'ray'],
    ['hold', 'ray'],
    ['move', 'ray'],
    ['final', 'ray'],
    ['gm_sully', 'sully'],
    ['gm_ray', 'ray'],
  ]
  const patience: (FoFacts['patience'] | undefined)[] = [
    undefined,
    { level: 'warn', why: 'repeat' },
    { level: 'warn', why: 'wild' },
    { level: 'last', why: 'repeat' },
    { level: 'last', why: 'wild' },
  ]
  for (const level of ['full', 'easy'] as const) {
    for (const [key, speaker] of keys) {
      for (const stats of [...STATS, undefined]) {
        for (const goalEffect of [undefined, 'up', 'down'] as const) {
          for (const p of patience) {
            const facts: FoFacts = {
              ...(stats === undefined ? {} : { stats }),
              ...(goalEffect === undefined ? {} : { goalEffect }),
              termTrade: true,
              ...(p === undefined ? {} : { patience: p }),
            }
            const brief = makeBrief(input(key, speaker, facts, level))
            assert.ok(brief !== null)
            for (const text of templateVariants(brief)) {
              n++
              assert.deepEqual(
                lineProblems(text, briefContext(brief)).map((x) => x.code),
                [],
                `${key}/${level}: ${text}`,
              )
            }
          }
        }
      }
    }
  }
  assert.ok(n > 1000, String(n))
})

void test('a down year is said with the player own numbers, and an easy player hears no scolding word', () => {
  const brief = makeBrief(input('opening', 'ray', { stats: DOWN, termTrade: true }, 'easy'))
  assert.ok(brief !== null)
  const [a] = templateVariants(brief)
  assert.match(a ?? '', /lower this season, 1\.4 against 1\.9 for your career/)
  assert.match(a ?? '', /A shorter deal pays more a season\./)
})

void test('Sully argues with the real numbers, concedes a down year, and never names an offer', () => {
  for (const stats of STATS) {
    const brief = makeBrief(input('gm_sully', 'sully', { stats }, 'full'))
    assert.ok(brief !== null)
    for (const text of templateVariants(brief)) {
      assert.ok(!/\$|seasons? (deal|offer)/i.test(text), text)
      assert.deepEqual(
        lineProblems(text, briefContext(brief)).map((x) => x.code),
        [],
        text,
      )
    }
  }
  const down = makeBrief(input('gm_sully', 'sully', { stats: DOWN }, 'full'))
  assert.ok(down !== null)
  assert.match(templateVariants(down)[0] ?? '', /A down year/)
})

void test('the stat check allows only the player own numbers', () => {
  const brief = makeBrief(input('gm_ray', 'ray', { stats: DOWN }, 'full'))
  assert.ok(brief !== null)
  const ctx = briefContext(brief)
  assert.equal(ctx.statNumbers, 'own')
  assert.deepEqual([...(ctx.ownStats ?? [])].sort(), [1.4, 1.9, 18].sort())
  const own = lineProblems('You are at 1.4 points a game against 1.9 for your career.', ctx)
  assert.deepEqual(
    own.map((p) => p.code),
    [],
  )
  // another stat number is refused even when it happens to be on the allowed list
  const wide = { ...ctx, allowedNumbers: [...ctx.allowedNumbers, 2.4] }
  assert.ok(lineProblems('He is at 2.4 points a game.', wide).some((p) => p.code === 'stat_number'))
  assert.ok(
    lineProblems('He is at 2.4 points a game.', ctx).some((p) => p.code === 'number_not_allowed'),
  )
})

void test('the patience cue never uses a private word, a count or the Hal threat without warning', () => {
  for (const why of ['repeat', 'wild'] as const) {
    for (const level of ['warn', 'last'] as const) {
      const brief = makeBrief(input('hold', 'ray', { patience: { level, why } }, 'full'))
      assert.ok(brief !== null)
      for (const text of templateVariants(brief)) {
        assert.ok(!/patience|range|ceiling|worth/i.test(text), text)
        assert.equal(text.includes('Hal'), level === 'warn', text)
      }
    }
  }
  const last = makeBrief(
    input('hold', 'ray', { patience: { level: 'last', why: 'repeat' } }, 'full'),
  )
  assert.ok(last !== null)
  assert.ok(
    templateVariants(last).some((t) =>
      t.includes("I've told you why: give me a reason or take one of the two deals."),
    ),
  )
})

void test('the facts that are not given are not in the brief: no stats on a line that does not use them', () => {
  const brief = makeBrief(input('final_advice', 'sully', { stats: DOWN }, 'full'))
  assert.ok(brief !== null)
  assert.equal(brief.facts.stats, undefined)
  const sully = buildFoUserPrompt(brief)
  assert.ok(!sully.includes('points a game'))
})

void test('the prompts of a why-line carry the numbers and the options, and none of the private words', () => {
  const brief = makeBrief(
    input('opening', 'ray', { stats: DOWN, goalEffect: 'up', termTrade: true }, 'full'),
  )
  assert.ok(brief !== null)
  const user = buildFoUserPrompt(brief)
  assert.match(
    user,
    /this season 1\.4 points a game in 18 games; his career line is 1\.9 points a game/,
  )
  assert.match(user, /\$13\.375M a season, 6 seasons/)
  assert.match(user, /A shorter deal pays more a season/)
  const review = buildFoReviewPrompt(brief, 'I want you here.')
  for (const text of [user, review]) {
    assert.ok(!/ceiling|fair value|good ?will|patience|snapshot/i.test(text), text)
  }
  assert.deepEqual(
    brief.allowedNumbers.filter((x) => x < 100),
    [1.4, 1.9, 2, 3, 6, 18].filter((x) => x !== 3),
  )
  assert.equal(statsWords(SV_DOWN).includes('.800'), true)
})

void test('a wide object cannot carry private facts through a cast: bad patience and stats are dropped', () => {
  const brief = makeBrief(
    fxInput('hold', 'ray', 'full', {
      facts: {
        patience: { level: 'ZZ', why: 'ZZ' },
        stats: { kind: 'ppg', now: 'x', games: 1, usual: 2, direction: 'down' },
        goalEffect: 'maybe',
      } as unknown as FoFacts,
    }),
  )
  assert.ok(brief !== null)
  assert.equal(brief.facts.patience, undefined)
  assert.equal(brief.facts.stats, undefined)
  assert.equal(brief.facts.goalEffect, undefined)
})

void test('the options block is code text with one Take button per deal that routes back to the talk', () => {
  assert.equal(
    optionsText(OPTIONS),
    'Your deals:\n1. one-way, $13.375M a season, 6 seasons\n2. one-way, $14.45M a season, 2 seasons',
  )
  const m = optionsMessage('I want you here.', OPTIONS, 7, 3)
  assert.match(m.content, /^I want you here\.\n\nYour deals:/)
  assert.deepEqual(m.allowed_mentions, { parse: [] })
  const row = (m.components?.[0] as { components: { label: string; custom_id: string }[] })
    .components
  assert.deepEqual(
    row.map((b) => b.label),
    ['Take 6 seasons', 'Take 2 seasons'],
  )
  assert.deepEqual(
    row.map((b) => routeFoCustomId(b.custom_id)),
    [
      { kind: 'pick', talkId: 7, seq: 3, seasons: 6 },
      { kind: 'pick', talkId: 7, seq: 3, seasons: 2 },
    ],
  )
})

void test('pick ids that are not exact are never read', () => {
  for (const id of [
    'fo:pick:7:3',
    'fo:pick:7:3:8',
    'fo:pick:7:3:0',
    'fo:pick:0:3:2',
    'fo:pick:7:0:2',
    'fo:pick:7:3:2:x',
    'fo:pick:a:3:2',
  ])
    assert.equal(routeFoCustomId(id), null, id)
})
