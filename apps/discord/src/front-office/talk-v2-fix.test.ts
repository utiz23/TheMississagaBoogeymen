import test from 'node:test'
import assert from 'node:assert/strict'
import type { DealTerms, NegotiationRow } from '@eanhl/db/front-office'
import { lineProblems } from './checks.ts'
import { routeFoCustomId, type FoRoute } from './gateway.ts'
import { PICK_SHEET_TEXT, STALE_TEXT, createFoRuntime } from './flow.ts'
import { PLAYER_DISCORD, makeRig, type Rig } from './flow-testkit.ts'
import { fxInput } from './line-fixtures.ts'
import {
  FO_LINES,
  briefContext,
  buildFoUserPrompt,
  makeBrief,
  type FoFacts,
  type FoStatsFact,
} from './prompts.ts'
import { templateVariants } from './templates.ts'
import {
  DEALS_ABOVE_TEXT,
  OPTIONS_REPOST_AFTER,
  foldTurns,
  optionsDue,
  termRead,
  type StoredDecision,
} from './turn.ts'

// Talk v2, fix round (2026-12-04), from the first real-model run:
// 1. the deals block is posted again only when a deal changed, when the last block is more than 4
//    thread messages up, or on the final offer; else Ray says both deals are still above.
// 2. a term with no money ("what about 2 seasons?") is read by code: a deal on the table is
//    answered with that deal (no round, no patience); a term that is not on the table gets its price
//    as a hold at that term; "I take it for 5 seasons" with no such deal makes no sheet.
// 3. Ray's answer to Sully before the opening stays on the numbers: one or two sentences, no goal
//    unless the facts name one (the real model said "Bring me the case for the goal").
// Fair $4M x 3 (the testkit's snapshot): the opening is $3.675M x 3, the second deal $3.75M x 2.

const ask = (capHit: number, over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'ask',
  capHit,
  seasons: 0,
  reasons: [],
  asksAbout: 'none',
  ...over,
})
const intentOf =
  (map: Record<string, Record<string, unknown>>) =>
  (text: string): Record<string, unknown> =>
    map[text] ?? { kind: 'chat', capHit: 0, seasons: 0, reasons: [], asksAbout: 'none' }

const cur = (rig: Rig): NegotiationRow => {
  const t = [...rig.st.talks.values()].at(-1)
  assert.ok(t !== undefined)
  return t
}
async function openTalk(rig: Rig): Promise<void> {
  const r = await rig.rt.handlers.onMenu(rig.ctx(), 'open')
  assert.match(r.text, /Your talks are open/, r.text)
}
async function say(rig: Rig, text: string, rt = rig.rt): Promise<void> {
  await rt.message(
    { store: rig.store, ops: rig.ops, log: rig.deps.log, now: rig.deps.now },
    rig.deps.config,
    { talk: cur(rig), userId: PLAYER_DISCORD, text, settings: rig.st.settings },
  )
}
const lastDecision = (rig: Rig): StoredDecision => {
  const t = rig.st.turns.at(-1)
  assert.ok(t !== undefined)
  return t.decision as StoredDecision
}
const firstButton = (p: { msg: { components?: unknown[] } }): string =>
  (p.msg.components?.[0] as { components?: { custom_id?: string }[] } | undefined)?.components?.[0]
    ?.custom_id ?? ''
const offerPosts = (rig: Rig) => rig.ops.posts.filter((p) => firstButton(p).startsWith('fo:pick'))
const lastRay = (rig: Rig): string =>
  rig.ops.posts.filter((p) => p.bot === 'ray').at(-1)?.msg.content ?? ''

function pickRoute(rig: Rig, seasons: number, which = -1): Extract<FoRoute, { kind: 'pick' }> {
  const post = offerPosts(rig).at(which)
  assert.ok(post !== undefined, 'an offer post')
  const ids = (post.msg.components?.[0] as { components: { custom_id: string }[] }).components
  for (const b of ids) {
    const r = routeFoCustomId(b.custom_id)
    if (r?.kind === 'pick' && r.seasons === seasons) return r
  }
  throw new Error(`no pick button for ${String(seasons)} seasons`)
}

const A: DealTerms = { contractType: 'one-way', capHit: 3_675_000, seasons: 3 }
const B: DealTerms = { contractType: 'one-way', capHit: 3_750_000, seasons: 2 }

// ── 1. the deals block is not repeated after every message ──────────────────

void test('optionsDue: a changed deal, a block far up, an unknown block and the first final offer', () => {
  const base = {
    options: [A, B],
    shown: [A, B],
    seq: 1,
    known: { seq: 1, since: 1 },
    ahead: 0,
    stance: 'hold' as const,
    finalShown: false,
  }
  assert.equal(optionsDue(base), false, 'the same deals, right above')
  assert.equal(optionsDue({ ...base, options: undefined }), false, 'no deals to post')
  assert.equal(optionsDue({ ...base, shown: null }), true, 'no block yet')
  assert.equal(
    optionsDue({ ...base, options: [{ ...A, capHit: 3_700_000 }, B] }),
    true,
    'a deal changed',
  )
  assert.equal(optionsDue({ ...base, options: [B, A] }), true, 'the order is part of the block')
  assert.equal(OPTIONS_REPOST_AFTER, 4)
  assert.equal(optionsDue({ ...base, known: { seq: 1, since: 4 } }), false, '4 messages up')
  assert.equal(optionsDue({ ...base, known: { seq: 1, since: 5 } }), true, 'more than 4 up')
  assert.equal(
    optionsDue({ ...base, known: { seq: 1, since: 3 }, ahead: 2 }),
    true,
    'the lines of this turn that come before Ray count',
  )
  assert.equal(optionsDue({ ...base, known: undefined }), true, 'after a restart')
  assert.equal(
    optionsDue({ ...base, known: { seq: 2, since: 0 }, seq: 3 }),
    true,
    'the latest stored block was not posted by this process',
  )
  assert.equal(optionsDue({ ...base, stance: 'final' }), true, 'the final offer')
  assert.equal(
    optionsDue({ ...base, stance: 'final', finalShown: true }),
    false,
    'the final offer is already above',
  )
})

void test('a hold with the same two deals posts no second block: Ray says both are still above, and the old buttons work', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({ 'give me 4.2M': ask(4_200_000) })
  await say(rig, 'give me 4.2M')
  const d = lastDecision(rig)
  assert.equal(d.stance, 'hold')
  assert.equal(d.options?.length, 2, 'the turn still stores both deals')
  assert.equal(d.optionsPosted, false)
  assert.equal(offerPosts(rig).length, 1, 'only the opening post carries the block')
  const line = lastRay(rig)
  assert.ok(!line.includes('Your deals:'), line)
  assert.match(line, /Both deals are still above\./)
  assert.ok(!/\bbelow\b/i.test(line), line)
  const hist = foldTurns(rig.st.turns)
  assert.equal(hist.optionPosts, 1)
  assert.deepEqual(hist.latestOptions, [A, B])
  // the block that is shown is the opening post: its buttons keep working
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, 0))
  assert.equal(r.text, PICK_SHEET_TEXT)
  assert.deepEqual(cur(rig).sheet?.terms, B)
})

void test('the block comes back when it is more than 4 thread messages up, with new buttons', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    '3.8m': ask(3_800_000),
    '3.85m': ask(3_850_000),
    '3.9m': ask(3_900_000),
  })
  await say(rig, '3.8m') // the block is 1 message up when Ray answers
  await say(rig, '3.85m') // 3 up
  assert.equal(offerPosts(rig).length, 1)
  assert.equal(lastDecision(rig).optionsPosted, false)
  await say(rig, '3.9m') // 5 up: posted again
  assert.equal(lastDecision(rig).stance, 'hold')
  assert.equal(lastDecision(rig).optionsPosted, undefined)
  assert.equal(offerPosts(rig).length, 2)
  assert.match(lastRay(rig), /Your deals:\n1\. one-way, \$3\.675M a season, 3 seasons\n2\. /)
  assert.ok(!lastRay(rig).includes('still above'))
  assert.equal(pickRoute(rig, 3, -1).seq, 2)
  // the opening post is not the shown block any more
  const old = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, 0))
  assert.equal(old.text, STALE_TEXT)
  const now = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, -1))
  assert.equal(now.text, PICK_SHEET_TEXT)
})

void test('a changed deal posts the block at once, and the old buttons go stale', async () => {
  const rig = makeRig({
    store: {
      contract: {
        id: 100,
        playerId: 1,
        contractType: 'one-way',
        capHit: 3_500_000,
        lengthYears: 2,
        signedIndex: 4,
      },
    },
  })
  await openTalk(rig)
  rig.model.intent = intentOf({
    'my deal ends, 4M': ask(4_000_000, { reasons: [{ kind: 'contract_year', cite: 0 }] }),
  })
  await say(rig, 'my deal ends, 4M')
  assert.equal(lastDecision(rig).stance, 'move')
  assert.equal(offerPosts(rig).length, 2)
  assert.equal(lastDecision(rig).optionsPosted, undefined)
  const old = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, 0))
  assert.equal(old.text, STALE_TEXT)
})

void test('the final offer posts the block once; the same final again says the deals are above', async () => {
  const rig = makeRig()
  await openTalk(rig)
  const final = { kind: 'question', capHit: 0, seasons: 0, reasons: [], asksAbout: 'final_offer' }
  rig.model.intent = intentOf({ 'final offer?': final, 'is that really it?': final })
  await say(rig, 'final offer?')
  assert.equal(lastDecision(rig).stance, 'final')
  assert.equal(offerPosts(rig).length, 2, 'the final offer comes with its block')
  await say(rig, 'is that really it?')
  assert.equal(lastDecision(rig).stance, 'final')
  assert.equal(lastDecision(rig).optionsPosted, false)
  assert.equal(offerPosts(rig).length, 2)
  assert.match(lastRay(rig), /Both deals are still above\./)
})

void test('a final offer with unchanged deals still posts the block (the first final)', () => {
  const same = {
    options: [A, B],
    shown: [A, B],
    seq: 1,
    known: { seq: 1, since: 1 },
    ahead: 1,
    finalShown: false,
  }
  assert.equal(optionsDue({ ...same, stance: 'hold' }), false)
  assert.equal(optionsDue({ ...same, stance: 'final' }), true)
})

void test('after a restart the next offer line posts the block again (the count is not kept)', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({ '3.8m': ask(3_800_000) })
  const fresh = createFoRuntime(rig.deps)
  await say(rig, '3.8m', fresh)
  assert.equal(offerPosts(rig).length, 2)
  assert.equal(lastDecision(rig).optionsPosted, undefined)
})

void test('a model line that does not say where the deals are gets the fixed sentence; "below" is refused', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({ '3.8m': ask(3_800_000), '3.85m': ask(3_850_000) })
  rig.model.line = () => 'I hear you. Give me a reason and we can talk.'
  await say(rig, '3.8m')
  assert.equal(lastRay(rig), `I hear you. Give me a reason and we can talk. ${DEALS_ABOVE_TEXT}`)
  rig.model.line = () => 'Give me a reason, and look at both deals below.'
  await say(rig, '3.85m')
  // both writes say "below": the template is used, and it points up
  assert.match(lastRay(rig), /Both deals are still above\./)
  assert.ok(!/\bbelow\b/i.test(lastRay(rig)), lastRay(rig))
})

void test('the brief of a line with the deals above says so, and its templates pass the checks', () => {
  for (const key of ['hold', 'final'] as const) {
    for (const patience of [
      undefined,
      { level: 'warn', why: 'repeat' },
      { level: 'warn', why: 'wild' },
      { level: 'last', why: 'repeat' },
      { level: 'last', why: 'wild' },
    ] as const) {
      const input = fxInput(key, 'ray', 'full', {
        decision: {
          stance: key,
          offer: A,
          reasonKeys: [],
          allowedNumbers: [A.capHit, A.seasons, B.capHit, B.seasons],
          options: [A, B],
        },
        facts: patience === undefined ? {} : { patience },
        dealsAbove: true,
        playerText: null,
      })
      const brief = makeBrief(input)
      assert.ok(brief !== null)
      const prompt = buildFoUserPrompt(brief)
      assert.match(prompt, /already posted above/)
      assert.ok(!prompt.includes('Two deals are posted under your line'), prompt)
      const ctx = briefContext(brief)
      const variants = templateVariants(brief)
      assert.ok(variants.length > 0)
      for (const v of variants) {
        assert.deepEqual(
          lineProblems(v, ctx).map((p) => p.code),
          [],
          v,
        )
        assert.match(v, /\babove\b/, v)
        assert.ok(!/\bbelow\b/i.test(v), v)
      }
      assert.ok(
        lineProblems('Look at both deals below.', ctx).some((p) => p.code === 'deals_below'),
      )
      // the same line is fine when the block is posted under it
      const shown = makeBrief({ ...input, dealsAbove: false })
      assert.ok(shown !== null)
      assert.match(buildFoUserPrompt(shown), /Two deals are posted under your line/)
      assert.ok(
        !lineProblems('Look at both deals below.', briefContext(shown)).some(
          (p) => p.code === 'deals_below',
        ),
      )
    }
  }
})

// ── 2. a term with no money ─────────────────────────────────────────────────

const question = (over: Record<string, unknown> = {}): Record<string, unknown> => ({
  kind: 'question',
  capHit: 0,
  seasons: 0,
  reasons: [],
  asksAbout: 'other',
  ...over,
})
const sheetPosts = (rig: Rig) => rig.ops.posts.filter((p) => firstButton(p).startsWith('fo:accept'))

void test('"what about 2 seasons?" read as a general question: Ray answers with the 2-season deal, at no cost', async () => {
  const rig = makeRig()
  await openTalk(rig)
  // the real model's reading: a question, no term reported
  rig.model.intent = intentOf({ 'what about 2 seasons?': question() })
  const turnsBefore = rig.st.turns.length
  await say(rig, 'what about 2 seasons?')
  assert.equal(lastRay(rig), "For 2 seasons, it's $3.75M a season. Take it with the button above.")
  assert.equal(cur(rig).roundsUsed, 0, 'no round')
  assert.equal(cur(rig).patience, 3, 'no patience')
  assert.equal(cur(rig).state, 'open')
  assert.equal(rig.st.turns.length, turnsBefore + 1)
  const d = lastDecision(rig)
  assert.equal(d.stance, 'reply_only')
  assert.equal(d.offer, null, 'the offer on the table did not change')
  assert.deepEqual(foldTurns(rig.st.turns).offers.at(-1), A)
  assert.equal(offerPosts(rig).length, 1, 'the block is right above: not posted again')
  // one line, no model writer call for it
  assert.equal(rig.ops.posts.at(-1)?.bot, 'ray')
  // the button above makes the sheet for exactly that deal
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, 0))
  assert.equal(r.text, PICK_SHEET_TEXT)
  assert.deepEqual(cur(rig).sheet?.terms, B)
})

void test('a term question for a deal that is far up posts the block with it: "the button below"', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    '3.8m': ask(3_800_000),
    '3.85m': ask(3_850_000),
    'and for two years?': question(),
  })
  await say(rig, '3.8m')
  await say(rig, '3.85m')
  assert.equal(offerPosts(rig).length, 1)
  await say(rig, 'and for two years?')
  const post = rig.ops.posts.at(-1)
  assert.equal(
    post?.msg.content,
    "For 2 seasons, it's $3.75M a season. Take it with the button below.\n\nYour deals:\n1. one-way, $3.675M a season, 3 seasons\n2. one-way, $3.75M a season, 2 seasons",
  )
  assert.equal(offerPosts(rig).length, 2)
  assert.equal(pickRoute(rig, 2, -1).seq, 2)
  assert.equal(cur(rig).roundsUsed, 2, 'the two asks used a round each; the question none')
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, -1))
  assert.equal(r.text, PICK_SHEET_TEXT)
})

void test('a term question for a term that is not on the table: a hold at that term, priced by the term rule', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    'what about 5 seasons?': question(),
    'and 3 seasons again?': question(),
    'what about 2 years?': question(),
  })
  await say(rig, 'what about 5 seasons?')
  let d = lastDecision(rig)
  assert.equal(d.stance, 'hold')
  assert.equal(d.offer?.seasons, 5)
  assert.equal(d.termChanged, true)
  assert.equal(cur(rig).roundsUsed, 1, 'a hold is a round')
  assert.equal(cur(rig).patience, 3)
  assert.equal(rig.st.turns.at(-1)?.intent, 'counter')
  assert.match(
    lastRay(rig),
    /^(For 5 seasons, my offer is|Over 5 seasons, I can do) \$[0-9.]+M a season\./,
  )
  assert.match(
    lastRay(rig),
    /Your deals:\n1\. one-way, \$[0-9.]+M a season, 5 seasons\n2\. one-way, \$3\.75M a season, 2 seasons$/,
  )
  assert.equal(offerPosts(rig).length, 2, 'a deal changed: the block is posted')
  // back to 3 seasons (not on the table now): never below his earlier offer for that term
  await say(rig, 'and 3 seasons again?')
  d = lastDecision(rig)
  assert.equal(d.offer?.seasons, 3)
  assert.ok(d.offer.capHit >= 3_675_000, String(d.offer.capHit))
  // 2 seasons is on the table again (the second deal): the shown deal, never less
  await say(rig, 'what about 2 years?')
  assert.match(
    lastRay(rig),
    /^For 2 seasons, it's \$3\.75M a season\. Take it with the button (above|below)\./,
  )
})

void test('"ok take it for 5 seasons" with no 5-season deal: no sheet, Ray says the term is not on the table', async () => {
  for (const kind of ['accept_attempt', 'counter'] as const) {
    const rig = makeRig()
    await openTalk(rig)
    rig.model.intent = intentOf({
      'ok take it for 5 seasons': { kind, capHit: 0, seasons: 5, reasons: [], asksAbout: 'none' },
    })
    await say(rig, 'ok take it for 5 seasons')
    assert.equal(lastRay(rig), "That term isn't on the table. The deals are above.", kind)
    assert.equal(cur(rig).state, 'open', kind)
    assert.equal(cur(rig).sheetVersion, 0, kind)
    assert.equal(sheetPosts(rig).length, 0, kind)
    assert.equal(cur(rig).roundsUsed, 0, kind)
    assert.equal(cur(rig).patience, 3, kind)
    assert.deepEqual(foldTurns(rig.st.turns).offers.at(-1), A, 'the offer did not change')
    assert.equal(rig.st.dealsWritten.length, 0)
  }
})

void test('a typed pick is found by the code reading of the term, also when the model reports no term', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    "ok I'll take the 2 years": {
      kind: 'accept_attempt',
      capHit: 0,
      seasons: 0,
      reasons: [],
      asksAbout: 'none',
    },
  })
  await say(rig, "ok I'll take the 2 years")
  assert.equal(cur(rig).state, 'offered')
  assert.deepEqual(cur(rig).sheet?.terms, B)
})

void test('termRead: what the code makes of a term with no money', () => {
  const opts = [A, B]
  const i = (kind: string, seasons?: number, reasons: string[] = []) =>
    ({
      kind,
      ...(seasons === undefined ? {} : { terms: { seasons } }),
      reasons: reasons.map((k) => ({ kind: k })),
    }) as Parameters<typeof termRead>[0]
  // a deal on the table
  assert.deepEqual(termRead(i('question'), 'other', 'what about 2 seasons?', opts), {
    kind: 'answer',
    deal: B,
  })
  assert.deepEqual(termRead(i('ask', 2), 'none', '2 seasons', opts), { kind: 'answer', deal: B })
  assert.deepEqual(termRead(i('counter', 3), 'none', 'so 3 years', opts), {
    kind: 'answer',
    deal: A,
  })
  assert.deepEqual(
    termRead(i('question', 2), 'other', 'what about 2?', opts),
    {
      kind: 'answer',
      deal: B,
    },
    'a term the model reported counts when the code finds none',
  )
  assert.deepEqual(
    termRead(i('question', undefined, ['term_trade']), 'other', 'can I do 2 years?', opts),
    { kind: 'answer', deal: B },
  )
  // a pick is not a question (the pick path makes the sheet)
  assert.equal(termRead(i('accept_attempt', 2), 'none', "I'll take the 2 years", opts), null)
  assert.equal(termRead(i('ask', 2), 'none', "I'll take 2 seasons", opts), null)
  // money, another topic, a why-question, a checked reason, small talk: the normal path
  assert.equal(termRead(i('counter', 2), 'none', '2 seasons at 4m', opts), null)
  assert.equal(termRead(i('question'), 'cap', 'cap space over 2 seasons?', opts), null)
  assert.equal(termRead(i('question'), 'final_offer', 'best you can do for 2 seasons?', opts), null)
  assert.equal(termRead(i('question'), 'other', 'why is it 3 seasons?', opts), null)
  assert.equal(
    termRead(i('question', undefined, ['goal_met']), 'other', 'I met my goal, 2 seasons?', opts),
    null,
  )
  assert.equal(termRead(i('chat'), 'none', 'I played 2 seasons here', opts), null)
  assert.equal(termRead(i('question'), 'other', 'what about more?', opts), null)
  assert.equal(termRead(i('question'), 'other', 'what about 2 seasons?', null), null)
  // a term that is not on the table
  assert.deepEqual(termRead(i('question'), 'other', 'what about 5 seasons?', opts), {
    kind: 'price',
    seasons: 5,
  })
  assert.equal(termRead(i('counter', 5), 'none', '5 seasons', opts), null, 'the ladder prices it')
  assert.equal(termRead(i('counter', 5), 'none', 'ok 5 seasons', opts), null)
  assert.equal(termRead(i('chat'), 'none', 'I played 5 seasons here', opts), null)
  assert.equal(termRead(i('question'), 'other', 'what about 9 seasons?', opts), null)
  assert.deepEqual(termRead(i('accept_attempt', 5), 'none', 'ok take it for 5 seasons', opts), {
    kind: 'not_offered',
    seasons: 5,
  })
  assert.deepEqual(termRead(i('counter', 5), 'none', 'ok take it for 5 seasons', opts), {
    kind: 'not_offered',
    seasons: 5,
  })
  assert.equal(
    termRead(i('counter', 5), 'none', 'would you take 5 seasons?', opts),
    null,
    'a question is not an accept',
  )
})

// ── 3. Ray's answer to Sully (gm_ray) ───────────────────────────────────────

const DOWN: FoStatsFact = { kind: 'ppg', now: 1, games: 20, usual: 1.8, direction: 'down' }
const UP: FoStatsFact = { kind: 'ppg', now: 3, games: 20, usual: 1.8, direction: 'up' }
const LEVEL: FoStatsFact = { kind: 'ppg', now: 1.8, games: 20, usual: 1.8, direction: 'level' }
const gmRay = (facts: FoFacts) => {
  const b = makeBrief(fxInput('gm_ray', 'ray', 'full', { facts, playerText: null }))
  assert.ok(b !== null)
  return b
}
const codes = (text: string, facts: FoFacts): string[] =>
  lineProblems(text, briefContext(gmRay(facts))).map((p) => p.code)

void test('gm_ray: the guide keeps Ray on the numbers, in one or two sentences, with no goal by default', () => {
  const guide = FO_LINES.gm_ray.guide
  assert.match(guide, /one or two short sentences/)
  assert.match(guide, /only his point about the player's numbers/)
  assert.ok(!guide.includes('a season goal)'), 'the old guide named a goal for every player')
  const none = buildFoUserPrompt(gmRay({ stats: DOWN }))
  assert.match(none, /No season goal is in play\. Do not mention a goal or goals\./)
  const met = buildFoUserPrompt(gmRay({ stats: DOWN, goalEffect: 'up' }))
  assert.match(met, /A season goal he met is part of your number/)
  assert.ok(!met.includes('No season goal is in play'))
  const open = buildFoUserPrompt(gmRay({ stats: DOWN, goalOpen: true }))
  assert.match(open, /has a season goal that is still open/)
  assert.ok(!open.includes('No season goal is in play'))
  // the rule is gm_ray's: another line with no goal fact is not told about goals
  const hold = makeBrief(fxInput('hold', 'ray', 'full', { facts: {}, playerText: null }))
  assert.ok(hold !== null)
  assert.ok(!buildFoUserPrompt(hold).includes('No season goal is in play'))
})

void test('gm_ray: a goal with no goal in the facts, a third sentence and a number that is not his own are refused', () => {
  const real = "I've heard you, Sully. Bring me the case for the goal and I'll listen to it."
  assert.ok(codes(real, { stats: DOWN }).includes('goal_not_in_facts'))
  assert.ok(codes(real, {}).includes('goal_not_in_facts'))
  assert.ok(
    codes('He scores goals, Sully. I see it.', { stats: DOWN }).includes('goal_not_in_facts'),
  )
  // a met, a missed or an open goal is goal context: the word is allowed
  for (const facts of [
    { stats: DOWN, goalEffect: 'up' },
    { stats: DOWN, goalEffect: 'down' },
    { stats: DOWN, goalOpen: true },
  ] as FoFacts[]) {
    assert.ok(!codes('I see it, Sully. The goal counts.', facts).includes('goal_not_in_facts'))
  }
  assert.deepEqual(codes('I see it, Sully. The down year is in my number.', { stats: DOWN }), [])
  assert.ok(
    codes('I see it, Sully. It is in my number. He will see it soon.', { stats: DOWN }).includes(
      'too_many_sentences',
    ),
  )
  // only his own numbers: the stats of the facts pass, any other number does not
  assert.deepEqual(
    codes('I see it, Sully: 1.0 points a game against 1.8 for his career.', { stats: DOWN }),
    [],
  )
  assert.ok(codes('I see it, Sully. He had 30 points.', { stats: DOWN }).length > 0)
  assert.ok(codes('I see it, Sully. I can do $4M.', { stats: DOWN }).includes('money_not_allowed'))
  assert.ok(codes('I see it, Sully. He is at 1.0.', {}).length > 0, 'no stats: no number at all')
  // the goal rule is gm_ray's only
  const hold = makeBrief(fxInput('hold', 'ray', 'full', { facts: {}, playerText: null }))
  assert.ok(hold !== null)
  assert.ok(
    !lineProblems('The goal is a deal.', briefContext(hold)).some(
      (p) => p.code === 'goal_not_in_facts',
    ),
  )
})

void test('gm_ray: every template is one or two sentences, passes its checks, and names a goal only from the facts', () => {
  let n = 0
  for (const level of ['full', 'easy'] as const) {
    for (const stats of [undefined, DOWN, UP, LEVEL]) {
      for (const goal of [{}, { goalEffect: 'up' }, { goalEffect: 'down' }, { goalOpen: true }]) {
        const facts = { ...(stats === undefined ? {} : { stats }), ...goal } as FoFacts
        const b = makeBrief(fxInput('gm_ray', 'ray', level, { facts, playerText: null }))
        assert.ok(b !== null)
        const variants = templateVariants(b)
        assert.ok(variants.length > 0)
        for (const v of variants) {
          n++
          assert.deepEqual(
            lineProblems(v, briefContext(b)).map((p) => p.code),
            [],
            v,
          )
          assert.ok(v.split(/(?<=[.!?])\s+/).length <= 2, v)
          assert.equal(/\bgoal/i.test(v), Object.keys(goal).length > 0, v)
          assert.ok(
            !/goal you|for you\b|\byour\b/i.test(v),
            `Ray speaks to Sully about the player: ${v}`,
          )
          assert.ok(!/\$|\d/.test(v), v)
        }
      }
    }
  }
  assert.ok(n >= 64, String(n))
})

void test('the opening: a model line of Ray about a goal is replaced when the player has no goal', async () => {
  const rig = makeRig()
  rig.model.line = (user) =>
    /^Character: Ray/m.test(user) && user.includes('Answer Sully Price')
      ? "I've heard you, Sully. Bring me the case for the goal and I'll listen to it."
      : null
  await openTalk(rig)
  const [, , r1] = rig.ops.posts
  assert.equal(r1?.bot, 'ray')
  assert.ok(!/\bgoal/i.test(r1.msg.content), r1.msg.content)
  assert.match(r1.msg.content, /Sully/)
})

void test('the opening passes the goal facts: an open goal is named, no goal is not', async () => {
  const goalRow = (status: string) => ({ status }) as never
  const withOpen = makeRig({ store: { goals: [goalRow('active')] } })
  await openTalk(withOpen)
  assert.equal(lastDecision(withOpen).why?.goalOpen, true)
  assert.match(withOpen.ops.posts[2]?.msg.content ?? '', /\bgoal\b/)
  const none = makeRig()
  await openTalk(none)
  assert.equal(lastDecision(none).why?.goalOpen, undefined)
  assert.ok(!/\bgoal/i.test(none.ops.posts[2]?.msg.content ?? ''))
})
