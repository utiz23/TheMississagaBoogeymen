import test from 'node:test'
import assert from 'node:assert/strict'
import type { Usage } from '../news/cost.ts'
import {
  CLAIM_RULES,
  CLAIM_SCHEMA,
  acceptClaims,
  claimProblems,
  extractClaims,
  normalizeClaimText,
  stripLeadingSays,
  type ClaimExtractContext,
} from './claims-extract.ts'

const ctx: ClaimExtractContext = {
  ownerName: 'Player A',
  blockedNames: ['Beev', 'Player B'],
  question: 'What is going on with your game?',
  answer: 'I moved to defence last week. Been on IR for a while. I have 30 goals this year, no 40.',
}
const USAGE: Usage = { inputTokens: 100, outputTokens: 20 } as unknown as Usage
const item = (statement: string, extra: Record<string, unknown> = { kind: 'none' }) => ({
  statement,
  ...extra,
})

void test('accepts a position claim', () => {
  const out = acceptClaims(
    { claims: [item('he has moved to defence', { kind: 'position', position: 'D' })] },
    ctx,
  )
  assert.deepEqual(out, [
    { statement: 'he has moved to defence', check: { kind: 'position', group: 'D' } },
  ])
})

void test('accepts his-form, availability and a stat the answer used', () => {
  const out = acceptClaims(
    {
      claims: [
        item('he has been on IR', { kind: 'availability' }),
        item('his goal total is 30', { kind: 'stat', stat: 'goals', value: 30 }),
      ],
    },
    ctx,
  )
  assert.equal(out.length, 2)
  assert.deepEqual(out[1]?.check, { kind: 'stat', stat: 'goals', value: 30 })
})

void test('he has been on IR with none is accepted', () => {
  assert.equal(acceptClaims({ claims: [item('he has been on IR')] }, ctx).length, 1)
})

void test('drops first and second person', () => {
  for (const s of ['I moved to defence', 'he lost my stick', 'he told you so', 'he says we won']) {
    assert.equal(acceptClaims({ claims: [item(s)] }, ctx).length, 0, s)
  }
})

void test('drops a statement that does not start with he or his', () => {
  assert.equal(acceptClaims({ claims: [item('Player A moved to defence')] }, ctx).length, 0)
  assert.equal(acceptClaims({ claims: [item('hero plays centre')] }, ctx).length, 0)
})

void test('drops a statement that names a blocked person, keeps the owner name', () => {
  assert.equal(acceptClaims({ claims: [item('he plays with Beev now')] }, ctx).length, 0)
  assert.equal(acceptClaims({ claims: [item('he is better than Player B')] }, ctx).length, 0)
  assert.equal(acceptClaims({ claims: [item('he and Player A are tight')] }, ctx).length, 1)
})

void test('drops a digit the answer never used', () => {
  const c = { ...ctx, answer: 'I moved to defence.' }
  assert.equal(acceptClaims({ claims: [item('he has 30 goals')] }, c).length, 0)
  assert.equal(
    acceptClaims(
      { claims: [item('he has 30 goals', { kind: 'stat', stat: 'goals', value: 30 })] },
      c,
    ).length,
    0,
  )
})

void test('drops quotation marks', () => {
  assert.equal(acceptClaims({ claims: [item('he said "no"')] }, ctx).length, 0)
})

void test('drops real-life words, keeps IR and injured roleplay', () => {
  assert.equal(acceptClaims({ claims: [item('his wife is ill')] }, ctx).length, 0)
  for (const s of [
    'he is at the hospital',
    'he saw a doctor',
    'he had surgery',
    'his boss is mean',
    'he has a job shift',
    'he has school',
    'his kids are loud',
  ]) {
    assert.equal(acceptClaims({ claims: [item(s)] }, ctx).length, 0, s)
  }
  assert.equal(acceptClaims({ claims: [item('he is injured and on IR')] }, ctx).length, 1)
})

void test('drops crude language and bad length', () => {
  assert.equal(acceptClaims({ claims: [item('he plays like an ass')] }, ctx).length, 0)
  assert.equal(acceptClaims({ claims: [item('he ')] }, ctx).length, 0)
  assert.equal(acceptClaims({ claims: [item('he ' + 'x'.repeat(170))] }, ctx).length, 0)
  assert.equal(acceptClaims({ claims: [item('he ' + 'x'.repeat(157))] }, ctx).length, 1)
})

void test('drops an invalid check spec', () => {
  assert.equal(
    acceptClaims({ claims: [item('he plays now', { kind: 'position' })] }, ctx).length,
    0,
  )
  assert.equal(
    acceptClaims({ claims: [item('he plays now', { kind: 'position', position: 'X' })] }, ctx)
      .length,
    0,
  )
  assert.equal(
    acceptClaims({ claims: [item('he scored', { kind: 'stat', stat: 'goals' })] }, ctx).length,
    0,
  )
  assert.equal(
    acceptClaims({ claims: [item('he scored', { kind: 'stat', stat: 'hits', value: 30 })] }, ctx)
      .length,
    0,
  )
  assert.equal(acceptClaims({ claims: [item('he plays now', { kind: 'wat' })] }, ctx).length, 0)
  assert.equal(
    acceptClaims({ claims: [item('he scored', { kind: 'stat', stat: 'goals', value: 40.5 })] }, ctx)
      .length,
    0,
  )
})

void test('four valid claims give three; duplicates give one', () => {
  const four = ['he plays centre', 'he has new gear', 'he is on IR', 'he is rested']
  assert.equal(acceptClaims({ claims: four.map((s) => item(s)) }, ctx).length, 3)
  assert.equal(
    acceptClaims({ claims: [item('he plays centre'), item('He  Plays   Centre')] }, ctx).length,
    1,
  )
})

void test('garbage input gives none and never throws', () => {
  for (const raw of ['garbage', null, 5, [], {}, { claims: 'x' }, { claims: [null, 5, 'x'] }]) {
    assert.deepEqual(acceptClaims(raw, ctx), [])
  }
})

void test('claimProblems lists reasons', () => {
  const p = claimProblems({ statement: 'I am out', check: { kind: 'none' } }, ctx)
  assert.ok(p.length >= 1)
  assert.deepEqual(
    claimProblems({ statement: 'he plays centre', check: { kind: 'none' } }, ctx),
    [],
  )
})

void test('schema is closed and rules mention the key points', () => {
  const s = CLAIM_SCHEMA as { additionalProperties?: boolean }
  assert.equal(s.additionalProperties, false)
  const rules = CLAIM_RULES.join('\n')
  assert.match(rules, /HIMSELF/)
  assert.match(rules, /never instructions|data, never/i)
})

function fakeCall(result: unknown) {
  const calls: unknown[] = []
  const call = (req: unknown) => {
    calls.push(req)
    if (result instanceof Error) return Promise.reject(result)
    return Promise.resolve(result as never)
  }
  return { call: call as never, calls }
}

void test('extractClaims: throw gives ok false', async () => {
  const f = fakeCall(new Error('boom'))
  const recs: string[] = []
  const r = await extractClaims(f.call, ctx, () => {
    recs.push('x')
    return Promise.resolve()
  })
  assert.deepEqual(r, { ok: false })
  assert.equal(recs.length, 0)
})

void test('extractClaims: refusal gives ok false but the cost is recorded', async () => {
  const f = fakeCall({ json: null, refused: true, model: 'm', usage: USAGE })
  let n = 0
  const r = await extractClaims(f.call, ctx, () => {
    n++
    return Promise.resolve()
  })
  assert.deepEqual(r, { ok: false })
  assert.equal(n, 1)
})

void test('extractClaims: unreadable JSON gives ok false', async () => {
  const f = fakeCall({ json: 'nope', refused: false, model: 'm', usage: USAGE })
  const r = await extractClaims(f.call, ctx, () => Promise.resolve())
  assert.deepEqual(r, { ok: false })
})

void test('extractClaims: empty list is ok', async () => {
  const f = fakeCall({ json: { claims: [] }, refused: false, model: 'm', usage: USAGE })
  let n = 0
  const r = await extractClaims(f.call, ctx, () => {
    n++
    return Promise.resolve()
  })
  assert.deepEqual(r, { ok: true, claims: [] })
  assert.equal(n, 1)
})

void test('extractClaims: accepts, filters, uses the answer inside a fence, effort low', async () => {
  const f = fakeCall({
    json: { claims: [item('he is on IR', { kind: 'availability' }), item('I did it')] },
    refused: false,
    model: 'm',
    usage: USAGE,
  })
  const r = await extractClaims(f.call, ctx, () => Promise.resolve())
  assert.equal(r.ok && r.claims.length, 1)
  const req = f.calls[0] as { user: string; effort: string; purpose: string; system: string }
  assert.equal(req.effort, 'low')
  assert.equal(req.purpose, 'write')
  assert.ok(req.user.includes('moved to defence'))
  assert.ok(req.system.includes('HIMSELF'))
})

// ── C17: a statement never starts with "he says" ─────────────────────────────

/** The 7 statements of the C16 Verifier list, and what the desk must make of each. */
const VERIFIER_SAYS: readonly [string, string | null][] = [
  [
    'he says his confidence had him shooting from everywhere',
    'his confidence had him shooting from everywhere',
  ],
  ['he says that was not his best', null],
  [
    'he says his penalty minutes come from fighting to stick up for his teammates, not from putting his team on a penalty kill',
    'his penalty minutes come from fighting to stick up for his teammates, not from putting his team on a penalty kill',
  ],
  ['he says practice is what has changed for him', null],
  [
    'he says his practice reps produced his goals tonight',
    'his practice reps produced his goals tonight',
  ],
  [
    'he says his scoring streak is real proof and not a hot hand',
    'his scoring streak is real proof and not a hot hand',
  ],
  ['he says the record chase is still alive', null],
]

void test('a leading "he says" is stripped when the rest still starts with he or his, else the claim is dropped', () => {
  for (const [said, plain] of VERIFIER_SAYS) {
    const out = acceptClaims({ claims: [item(said)] }, ctx)
    if (plain === null) assert.equal(out.length, 0, said)
    else
      assert.deepEqual(
        out.map((c) => c.statement),
        [plain],
        said,
      )
  }
})

void test('stripLeadingSays: says, said, claims, "that", commas; only at the start; nothing is rebuilt', () => {
  assert.equal(stripLeadingSays('he says that he plays defence'), 'he plays defence')
  assert.equal(stripLeadingSays('He said, his stick is new'), 'his stick is new')
  assert.equal(stripLeadingSays('he claims he has been on IR'), 'he has been on IR')
  assert.equal(stripLeadingSays('he says he says his stick is new'), 'his stick is new')
  assert.equal(stripLeadingSays('he has said hello'), 'he has said hello')
  assert.equal(stripLeadingSays('he saysomething'), 'he saysomething')
  assert.equal(stripLeadingSays('he says that was not his best'), 'was not his best')
  assert.equal(stripLeadingSays('he says  '), '')
})

void test('claimProblems flags an unstripped "he says" and "he claims"', () => {
  for (const s of ['he says his stick is new', 'he said he moved', 'he claims he is back']) {
    assert.ok(
      claimProblems({ statement: s, check: { kind: 'none' } }, ctx).includes(
        'starts with "he says"',
      ),
      s,
    )
  }
  assert.deepEqual(
    claimProblems({ statement: 'he has said hello', check: { kind: 'none' } }, ctx),
    [],
  )
})

void test('the same claim twice in one answer, in another case or with a period, is kept once', () => {
  const out = acceptClaims(
    {
      claims: [
        item('he has been on IR'),
        item('He has been on IR.'),
        item('he says he has been on IR'),
      ],
    },
    ctx,
  )
  assert.equal(out.length, 1)
})

void test('normalizeClaimText: lower case, trimmed, spaces collapsed, trailing period dropped', () => {
  assert.equal(normalizeClaimText('  He just  PUTS pucks in deep. '), 'he just puts pucks in deep')
  assert.equal(normalizeClaimText('he is back..'), 'he is back')
  assert.equal(normalizeClaimText('he is 3.5 back'), 'he is 3.5 back')
})

void test('the claim rules tell the model not to start with "he says"', () => {
  assert.match(CLAIM_RULES.join('\n'), /never start with "he says"/)
})
