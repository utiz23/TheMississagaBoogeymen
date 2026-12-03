import test from 'node:test'
import assert from 'node:assert/strict'
import type { ModelCall } from '../news/writer.ts'
import type { Usage } from '../news/cost.ts'
import {
  BARLOW_RULES,
  barlowPostProblems,
  barlowSystemPrompt,
  barlowTemplate,
  buildBarlowUserPrompt,
  dealLineOf,
  parseBarlowPost,
  tinyDealSheet,
  writeBarlowPost,
  type BarlowDeal,
} from './announce-barlow.ts'
import type { FoCall, SpendVerdict } from './spend.ts'

type Req = Parameters<ModelCall>[0]
type Res = Awaited<ReturnType<ModelCall>>

const USAGE: Usage = { input_tokens: 1000, output_tokens: 100 }
const res = (json: unknown): Res => ({
  json,
  refused: false,
  model: 'claude-sonnet-5-5',
  usage: USAGE,
})
const GOOD_REVIEW = res({ ok: true, problems: [] })
const post = (text: string): Res => res({ post: text })

function script(...steps: (Res | Error)[]): { call: ModelCall; reqs: Req[] } {
  const reqs: Req[] = []
  let i = 0
  const call: ModelCall = async (req) => {
    reqs.push(req)
    const step = steps[i++]
    if (step === undefined) throw new Error('the script ran out')
    if (step instanceof Error) throw step
    return step
  }
  return { call, reqs }
}

const A: BarlowDeal = {
  name: 'Player A',
  contractType: 'one-way',
  capHit: 4_250_000,
  lengthYears: 3,
}
const B: BarlowDeal = { name: 'Player B', contractType: 'two-way', capHit: 850_000, lengthYears: 1 }
const C: BarlowDeal = {
  name: 'Player C',
  contractType: 'one-way',
  capHit: 12_000_000,
  lengthYears: 5,
}
const D: BarlowDeal = {
  name: 'Player D',
  contractType: 'one-way',
  capHit: 6_500_000,
  lengthYears: 2,
}

const rig = (verdicts: SpendVerdict[] = []) => {
  const recorded: FoCall[] = []
  const asked: number[] = []
  let v = 0
  return {
    recorded,
    asked,
    record: async (c: FoCall): Promise<number> => {
      recorded.push(c)
      return 0.01
    },
    gate: async (est: number): Promise<SpendVerdict> => {
      asked.push(est)
      return verdicts[v++] ?? { ok: true }
    },
  }
}

const GOOD_ONE = 'Player A signed with the Boogeymen: One-way, $4.25M a season, 3 seasons.'

void test('a deal row becomes a news deal line in the words of the site', () => {
  assert.deepEqual(dealLineOf(A), {
    name: 'Player A',
    kind: 'member',
    typeText: 'One-way',
    capText: '$4.25M',
    seasons: 3,
    termText: '3 seasons',
    status: 'signed',
  })
  assert.equal(dealLineOf(B).typeText, '2-way deal')
  assert.equal(dealLineOf(B).capText, '$850K')
  assert.equal(dealLineOf(B).termText, '1 season')
  assert.equal(dealLineOf({ ...B, contractType: 'entry-level' }).typeText, 'Entry-level (2-way)')
})

void test('the tiny sheet holds only the deal rows: no game, no person, no stat, never the roster collapse', () => {
  const s = tinyDealSheet([B, A, C, D])
  assert.deepEqual(
    s.contractNews.signings.map((d) => d.name),
    ['Player C', 'Player D', 'Player A', 'Player B'],
    'biggest cap hit first',
  )
  assert.equal(s.contractNews.frontOffice, false, 'four deals do not collapse')
  assert.deepEqual(s.contractNews.ranDown, [])
  assert.deepEqual(s.games, [])
  assert.deepEqual(s.people, [])
  assert.equal(s.key, '', 'no date on the sheet')
  const json = JSON.stringify(s)
  for (const word of ['snapshot', 'ceiling', 'patience', 'goodwill', 'note', 'range']) {
    assert.ok(!json.toLowerCase().includes(word), word)
  }
})

void test('the prompts: the signing rules, Barlow, the locked rules, and the sheet', () => {
  const sys = barlowSystemPrompt()
  assert.match(sys, /Wade Barlow/)
  assert.match(sys, /SIGNING WRITE-UP RULES/)
  assert.ok(sys.includes('the front office negotiated the deal and that the player accepted it'))
  assert.ok(BARLOW_RULES.every((r) => !/snapshot|good ?will/i.test(r)))
  const user = buildBarlowUserPrompt(tinyDealSheet([A, B]), 'roundup')
  assert.match(user, /Name EVERY player/)
  assert.match(user, /"capText":"\$4\.25M"/)
  assert.match(buildBarlowUserPrompt(tinyDealSheet([A]), 'signing'), /ONE post/)
})

void test('parseBarlowPost reads one field and nothing else', () => {
  assert.deepEqual(parseBarlowPost({ post: ' hi ' }), { post: 'hi' })
  assert.throws(() => parseBarlowPost({ post: 'x', extra: 1 }))
  assert.throws(() => parseBarlowPost({ post: '' }))
  assert.throws(() => parseBarlowPost('x'))
  assert.throws(() => parseBarlowPost(null))
})

void test('the check passes the exact terms and the negotiated wording', () => {
  const f = tinyDealSheet([A])
  assert.deepEqual(barlowPostProblems(GOOD_ONE, f, 'signing'), [])
  assert.deepEqual(
    barlowPostProblems(
      'The front office negotiated it with Player A, and he accepted: One-way, $4.25M a season, 3 seasons.',
      f,
      'signing',
    ),
    [],
  )
})

void test('the check refuses a wrong number, a made-up amount, a verdict, "we", a mention and a private word', () => {
  const f = tinyDealSheet([A])
  const bad = (t: string): string[] => barlowPostProblems(t, f, 'signing')
  assert.ok(bad('Player A signed: One-way, $4.5M a season, 3 seasons.').length > 0, 'amount')
  assert.ok(bad('Player A signed: One-way, $4.25M a season, 5 seasons.').length > 0, 'seasons')
  assert.ok(
    bad('Player A signed: a bargain at $4.25M a season for 3 seasons.').length > 0,
    'verdict',
  )
  assert.ok(bad('We signed Player A: One-way, $4.25M a season, 3 seasons.').length > 0, 'we')
  assert.ok(bad('@everyone Player A signed: One-way, $4.25M, 3 seasons.').length > 0, 'mention')
  assert.ok(
    bad('Player A signed at $4.25M for 3 seasons, below his ceiling.').length > 0,
    'private word',
  )
  assert.ok(
    bad('Player A signed at $4.25M for 3 seasons after Player Z threatened to walk.').length > 0,
    'name',
  )
})

void test('a roundup must name every player; a signing may be longer than one deal line', () => {
  const f = tinyDealSheet([A, B, C, D])
  const t = barlowTemplate(f, 'roundup')
  assert.deepEqual(barlowPostProblems(t, f, 'roundup'), [])
  for (const d of [A, B, C, D]) assert.ok(t.includes(d.name))
  const noD = t.replace(/Player D:[^.]*\./, '')
  assert.ok(barlowPostProblems(noD, f, 'roundup').some((p) => /every player/.test(p)))
})

void test('the templates pass their own check, one deal and four, both types', () => {
  for (const deals of [[A], [B], [C], [A, B, C, D]]) {
    const kind = deals.length === 1 ? 'signing' : 'roundup'
    const f = tinyDealSheet(deals)
    const t = barlowTemplate(f, kind)
    assert.deepEqual(barlowPostProblems(t, f, kind), [], t)
  }
})

void test('write, check, review: a good post is returned and both calls are gated and recorded', async () => {
  const { call, reqs } = script(post(GOOD_ONE), GOOD_REVIEW)
  const r = rig()
  const out = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call,
    record: r.record,
    gate: r.gate,
  })
  assert.deepEqual(out, { source: 'model', text: GOOD_ONE, usd: 0.02 })
  assert.deepEqual(
    reqs.map((q) => q.purpose),
    ['write', 'review'],
  )
  assert.deepEqual(
    r.recorded.map((c) => [c.kind, c.refId, c.purpose]),
    [
      ['announce', null, 'write'],
      ['announce', null, 'review'],
    ],
  )
  assert.equal(r.asked.length, 2)
  // the review prompt is the news desk's: it holds rule 15 and the tiny sheet
  const review = reqs[1]?.user ?? ''
  assert.match(review, /15\. A contract claim the sheet does not show/)
  assert.match(review, /Player A/)
  assert.ok(!/snapshot|ceiling/i.test(reqs[0]?.user ?? ''))
})

void test('a bad first post is rewritten once, then the template', async () => {
  const bad = post('Player A signed: a bargain at $4.25M, 3 seasons.')
  const { call } = script(bad, bad)
  const r = rig()
  const out = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call,
    record: r.record,
    gate: r.gate,
  })
  assert.equal(out.source, 'template')
  assert.equal(out.text, barlowTemplate(tinyDealSheet([A]), 'signing'))
})

void test('the review can reject: a rewrite, then the template', async () => {
  const rej = res({ ok: false, problems: ['It says why the deal was made.'] })
  const { call, reqs } = script(post(GOOD_ONE), rej, post(GOOD_ONE), rej)
  const r = rig()
  const out = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call,
    record: r.record,
    gate: r.gate,
  })
  assert.equal(out.source, 'template')
  assert.equal(reqs.length, 4)
  assert.match(reqs[2]?.user ?? '', /Your previous attempt was rejected/)
})

void test('a spend stop gives the template with no model call', async () => {
  const { call, reqs } = script()
  const r = rig([{ ok: false, reason: 'month_cap' }])
  const out = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call,
    record: r.record,
    gate: r.gate,
  })
  assert.equal(out.source, 'template')
  assert.equal(reqs.length, 0)
})

void test('a model error, a failed recorder and a failing gate all give the template, never a throw', async () => {
  const a = script(new Error('overloaded'))
  const r1 = rig()
  const o1 = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call: a.call,
    record: r1.record,
    gate: r1.gate,
  })
  assert.equal(o1.source, 'template')
  const b = script(post(GOOD_ONE), GOOD_REVIEW)
  const o2 = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call: b.call,
    record: async () => {
      throw new Error('db down')
    },
    gate: async () => ({ ok: true }),
  })
  assert.equal(o2.source, 'template')
  const c = script()
  const o3 = await writeBarlowPost({
    deals: [A],
    kind: 'signing',
    call: c.call,
    record: r1.record,
    gate: async () => {
      throw new Error('boom')
    },
  })
  assert.equal(o3.source, 'template')
})

void test('no deals: silent', async () => {
  const { call } = script()
  const r = rig()
  const out = await writeBarlowPost({
    deals: [],
    kind: 'signing',
    call,
    record: r.record,
    gate: r.gate,
  })
  assert.equal(out.source, 'silent')
})

void test('a roundup of four deals: the writer is asked to name all of them and the post is accepted', async () => {
  const text =
    'The front office signed four at the deadline. Player C: One-way, $12M a season, 5 seasons. Player D: One-way, $6.5M a season, 2 seasons. Player A: One-way, $4.25M a season, 3 seasons. Player B: 2-way deal, $850K a season, 1 season.'
  const { call, reqs } = script(post(text), GOOD_REVIEW)
  const r = rig()
  const out = await writeBarlowPost({
    deals: [A, B, C, D],
    kind: 'roundup',
    call,
    record: r.record,
    gate: r.gate,
  })
  assert.equal(out.source, 'model', JSON.stringify(out))
  assert.match(reqs[0]?.user ?? '', /signed 4 players at the deadline/)
})
