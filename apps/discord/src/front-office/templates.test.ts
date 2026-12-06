import test from 'node:test'
import assert from 'node:assert/strict'
import { lineProblems } from './checks.ts'
import { allPairs, fxInput } from './line-fixtures.ts'
import { FO_LINES, briefContext, makeBrief } from './prompts.ts'
import {
  FO_CLOSERS,
  FO_TEMPLATES,
  templateLine,
  templatePairs,
  templateVariants,
  withCloser,
} from './templates.ts'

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

// ── closing lines (task clear-endings) ──────────────────────────────────────

const lineOf = (
  key: Parameters<typeof fxInput>[0],
  speaker: Parameters<typeof fxInput>[1],
  over: Parameters<typeof fxInput>[3] = {},
): string => {
  const b = makeBrief(fxInput(key, speaker, 'full', over))
  assert.ok(b !== null, `${key}/${speaker}`)
  const t = templateLine(b)
  assert.ok(t !== null, `${key}/${speaker}`)
  return t
}

void test('every talk ending says the talks are over and that the current deal stands', () => {
  for (const [key, speaker] of [
    ['severe', 'ray'],
    ['severe', 'dot'],
    ['severe', 'bunk'],
    ['severe', 'sully'],
    ['walk', 'ray'],
    ['blocked', 'ray'],
    ['ended', 'ray'],
    ['aborted', 'ray'],
  ] as const) {
    const t = lineOf(key, speaker)
    assert.match(
      t,
      /\b(?:talks|thread)\b[^.]*\b(?:over|closed)\b|closed these talks/i,
      `${key}/${speaker}: ${t}`,
    )
    assert.match(t, /current deal stands/i, `${key}/${speaker}: ${t}`)
  }
  assert.match(lineOf('walk', 'ray'), /over for this season/)
  assert.match(
    lineOf('severe', 'ray'),
    /^That is over the line\. These talks are over\. Your current deal stands\.$/,
  )
})

void test('an ending line never repeats the player text', () => {
  for (const [key, speaker] of [
    ['severe', 'ray'],
    ['walk', 'ray'],
    ['blocked', 'ray'],
    ['goal_expired', 'ray'],
  ] as const) {
    const b = makeBrief(
      fxInput(key, speaker, 'full', { playerText: 'you are a useless idiot clown' }),
    )
    assert.ok(b !== null)
    const t = templateLine(b) ?? ''
    assert.doesNotMatch(t, /useless|idiot|clown/i)
    assert.deepEqual(
      lineProblems(t, briefContext(b)).map((p) => p.code),
      [],
    )
  }
})

void test('the idle line says how to resume, and by when when the deadline is known', () => {
  const noDate = lineOf('idle', 'ray')
  assert.match(noDate, /write here any time/)
  const label = 'Jan 12, 5:00 PM Edmonton time'
  const b = makeBrief(fxInput('idle', 'ray', 'full', { facts: { deadlineLabel: label } }))
  assert.ok(b !== null)
  const t = templateLine(b) ?? ''
  assert.ok(t.includes(`before ${label}`), t)
  assert.deepEqual(
    lineProblems(t, briefContext(b)).map((p) => p.code),
    [],
  )
  // the easy level gets the same line, and it passes too
  const e = makeBrief(fxInput('idle', 'ray', 'easy', { facts: { deadlineLabel: label } }))
  assert.ok(e !== null)
  assert.deepEqual(
    lineProblems(templateLine(e) ?? '', briefContext(e)).map((p) => p.code),
    [],
  )
})

void test('a goal that expires or is void says so and says no penalty, in every setter voice', () => {
  for (const speaker of ['ray', 'hal', 'bunk'] as const) {
    assert.match(lineOf('goal_expired', speaker), /off the table/)
    assert.match(lineOf('goal_expired', speaker), /no penalty|costs you nothing/i)
    assert.match(lineOf('goal_void', speaker), /closed/)
    assert.match(lineOf('goal_void', speaker), /no penalty/i)
  }
})

void test('the closing sentences pass the line checks on top of the deal lines', () => {
  for (const [key, speaker] of [
    ['announce', 'ray'],
    ['override', 'ray'],
    ['undo', 'ray'],
  ] as const) {
    for (const level of ['full', 'easy'] as const) {
      const b = makeBrief(fxInput(key, speaker, level))
      assert.ok(b !== null)
      assert.ok(FO_CLOSERS[key] !== undefined)
      for (const v of templateVariants(b)) {
        const line = withCloser(key, v)
        assert.ok(line.endsWith(FO_CLOSERS[key] ?? '?'))
        assert.deepEqual(
          lineProblems(line, briefContext(b)).map((p) => p.code),
          [],
          line,
        )
      }
    }
  }
  assert.equal(withCloser('hold', 'x'), 'x')
})

// ── FIX-F: a term-converted offer, and Sully answering when he is addressed ──

void test('hold: a term-converted offer is stated as a new offer, never as "the offer stands"', () => {
  const converted = {
    stance: 'hold' as const,
    offer: { contractType: 'one-way' as const, capHit: 13_350_000, seasons: 2 },
    reasonKeys: [],
    allowedNumbers: [13_350_000, 2],
    termChanged: true,
  }
  const brief = makeBrief(fxInput('hold', 'ray', 'full', { decision: converted }))
  assert.ok(brief !== null)
  assert.equal(brief.termChanged, true)
  const variants = templateVariants(brief)
  assert.ok(variants.length > 0)
  assert.ok(variants.includes('For 2 seasons, my offer is $13.35M a season. Walk me through it.'))
  for (const text of variants) {
    assert.doesNotMatch(text, /stand|stays|remain/i, text)
    assert.deepEqual(lineProblems(text, briefContext(brief)), [], text)
  }
  // the same term: the usual words
  const same = makeBrief(
    fxInput('hold', 'ray', 'full', {
      decision: {
        stance: 'hold',
        offer: converted.offer,
        reasonKeys: [],
        allowedNumbers: converted.allowedNumbers,
      },
    }),
  )
  assert.ok(same !== null)
  assert.equal(same.termChanged, false)
  assert.ok(templateVariants(same).some((t) => /stand|stays/.test(t)))
})

void test('Sully, addressed: one in-voice line with no number, no promise, no deal', () => {
  const brief = makeBrief(fxInput('addressed', 'sully'))
  assert.ok(brief !== null)
  const variants = templateVariants(brief)
  assert.ok(variants.length >= 2)
  assert.ok(
    variants.some((t) =>
      t.startsWith(
        'I am on it, Player A. Tell me what speaks for you: a goal you met, your contract year, your numbers, or a shorter deal. I will push Ray on it.',
      ),
    ),
  )
  for (const t of variants) {
    // Live fixes 1: an agent's words, not the rule book's ("something he can check").
    assert.doesNotMatch(t, /\bcheck/i, t)
    assert.doesNotMatch(t, /\d/, t)
    assert.deepEqual(lineProblems(t, briefContext(brief)), [], t)
  }
  assert.equal(FO_LINES.addressed.model, false)
})
