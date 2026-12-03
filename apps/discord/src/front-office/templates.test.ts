import test from 'node:test'
import assert from 'node:assert/strict'
import { lineProblems } from './checks.ts'
import { allPairs, fxInput } from './line-fixtures.ts'
import { FO_LINES, briefContext, makeBrief } from './prompts.ts'
import { FO_TEMPLATES, templateLine, templatePairs, templateVariants } from './templates.ts'

void test('every speaker and key of the registry has a template', () => {
  assert.deepEqual(templatePairs(), allPairs())
  for (const [key, speaker] of allPairs()) {
    assert.ok(FO_TEMPLATES[key]?.[speaker] !== undefined, `${key}/${speaker}`)
  }
  // and no template for a speaker who may not speak the key
  for (const key of Object.keys(FO_TEMPLATES) as (keyof typeof FO_TEMPLATES)[]) {
    for (const speaker of Object.keys(FO_TEMPLATES[key] ?? {})) {
      assert.ok(
        (FO_LINES[key].speakers as readonly string[]).includes(speaker),
        `${key}/${speaker}`,
      )
    }
  }
})

void test('every variant of every template passes the line checks, for both press levels', () => {
  let n = 0
  for (const level of ['full', 'easy'] as const) {
    for (const [key, speaker] of allPairs()) {
      const brief = makeBrief(fxInput(key, speaker, level))
      assert.ok(brief !== null, `${key}/${speaker}`)
      const variants = templateVariants(brief)
      assert.ok(variants.length > 0, `${key}/${speaker} has variants`)
      for (const text of variants) {
        const ctx = briefContext(brief)
        assert.deepEqual(
          lineProblems(text, ctx).map((p) => p.code),
          [],
          `${brief.key}/${speaker}/${level}: ${text}`,
        )
        n++
      }
    }
  }
  assert.ok(n > 80, `ran ${String(n)} variants`)
})

void test('templates hold only allowed numbers: a template never invents one', () => {
  for (const [key, speaker] of allPairs()) {
    const brief = makeBrief(fxInput(key, speaker))
    assert.ok(brief !== null)
    for (const text of templateVariants(brief)) {
      const found = lineProblems(text, { ...briefContext(brief), allowedNumbers: [] })
      // with an empty list, a template with a number must fail on that number: so a number is
      // only present when the brief gave it
      const hasNumber = /\d/.test(text)
      assert.equal(
        found.some((p) => p.code === 'money_not_allowed' || p.code === 'number_not_allowed'),
        hasNumber,
        text,
      )
    }
  }
})

void test('a template needs its data: no offer, no cap sheet, no goal, no half line', () => {
  const noFacts = (key: Parameters<typeof fxInput>[0], speaker: Parameters<typeof fxInput>[1]) =>
    makeBrief(fxInput(key, speaker, 'full', { decision: undefined, deal: undefined, facts: {} }))
  for (const [key, speaker] of [
    ['opening', 'ray'],
    ['hold', 'ray'],
    ['final', 'ray'],
    ['cap_ok', 'dot'],
    ['cap_blocked', 'dot'],
    ['compare', 'dot'],
    ['goal_pitch', 'bunk'],
    ['deadline', 'sully'],
    ['announce', 'ray'],
  ] as const) {
    const b = noFacts(key, speaker)
    assert.ok(b !== null)
    assert.equal(templateLine(b), null, `${key}/${speaker}`)
  }
})

void test('the seed picks a variant, any integer', () => {
  const b = makeBrief(fxInput('opening', 'ray'))
  assert.ok(b !== null)
  const a = templateLine(b, 0)
  const c = templateLine(b, 1)
  assert.notEqual(a, c)
  assert.equal(templateLine(b, 2), a)
  assert.equal(templateLine(b, -1), c)
  assert.equal(templateLine(b, 1.9), c)
})

void test('the lines that must be fixed words are exactly the design words', () => {
  const b = (k: Parameters<typeof fxInput>[0], s: Parameters<typeof fxInput>[1]) => {
    const brief = makeBrief(fxInput(k, s))
    assert.ok(brief !== null)
    return templateLine(brief)
  }
  assert.equal(b('parked', 'ray'), 'The last offer stands. Press Accept when you want it.')
  assert.equal(b('nudge', 'sully'), 'My client is thinking. Ray, hold the number.')
  assert.match(
    b('deadline', 'sully') ?? '',
    /^Sully Price, for Player A: we take the standing offer\./,
  )
  assert.match(
    b('override', 'ray') ?? '',
    /^After a long talk with ownership, here is where we landed/,
  )
})

void test('the deadline, override and undo lines never carry a private reason', () => {
  for (const key of ['deadline', 'override', 'undo'] as const) {
    const brief = makeBrief(fxInput(key, key === 'deadline' ? 'sully' : 'ray'))
    assert.ok(brief !== null)
    for (const t of templateVariants(brief)) {
      assert.ok(!/\b(reason|because|note)\b/i.test(t), t)
    }
  }
})

void test('Go easy: the scolding goal line is never used, and the soft lines never scold', () => {
  for (const speaker of ['ray', 'hal', 'bunk'] as const) {
    const b = makeBrief(fxInput('goal_missed', speaker, 'easy'))
    assert.ok(b !== null)
    assert.equal(b.key, 'goal_missed_soft')
    for (const t of templateVariants(b)) {
      assert.deepEqual(
        lineProblems(t, briefContext(b)).map((p) => p.code),
        [],
        t,
      )
    }
  }
})
