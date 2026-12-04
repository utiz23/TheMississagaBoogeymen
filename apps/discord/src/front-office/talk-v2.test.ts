import test from 'node:test'
import assert from 'node:assert/strict'
import type { CountedGame, NegotiationRow, Snapshot } from '@eanhl/db/front-office'
import { routeFoCustomId, type FoRoute } from './gateway.ts'
import { PICK_CAP_TEXT, PICK_SAME_TEXT, PICK_SHEET_TEXT, STALE_TEXT, DONE_TEXT } from './flow.ts'
import {
  MATE_DISCORD,
  PLAYER_DISCORD,
  SNAPSHOT,
  capSheet,
  makeRig,
  type Rig,
} from './flow-testkit.ts'
import { foldTurns, pickedOption, type StoredDecision } from './turn.ts'

// Talk v2 (2026-12-04): the opening exchange, two deals on every offer post, picks by button and by
// words, the why-lines and the push. Fair $4M x 3 (the testkit's snapshot): the opening is $3.675M x 3
// and the second deal is $3.75M x 2.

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
async function say(rig: Rig, text: string, userId = PLAYER_DISCORD): Promise<void> {
  await rig.rt.message(
    { store: rig.store, ops: rig.ops, log: rig.deps.log, now: rig.deps.now },
    rig.deps.config,
    { talk: cur(rig), userId, text, settings: rig.st.settings },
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
const sheetPosts = (rig: Rig) => rig.ops.posts.filter((p) => firstButton(p).startsWith('fo:accept'))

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
function acceptRoute(rig: Rig): Extract<FoRoute, { kind: 'accept' }> {
  const p = sheetPosts(rig).at(-1)
  assert.ok(p !== undefined, 'a term sheet')
  const row = p.msg.components?.[0] as { components: { custom_id: string }[] }
  const route = routeFoCustomId(row.components[0]?.custom_id ?? '')
  assert.ok(route?.kind === 'accept')
  return route
}

const SKATER: Snapshot = {
  ...SNAPSHOT,
  inputs: { noHistory: false, role: 'skater', group: 'F', ppg: 1.9, games: 480 },
}
const games = (n: number, goals: number, assists: number): CountedGame[] =>
  Array.from({ length: n }, (_, i) => ({
    playedAt: `2026-11-${String(20 + (i % 9)).padStart(2, '0')}T20:00:00.000Z`,
    goals,
    assists,
    pim: 0,
    position: 'F' as const,
    saves: 0,
    shotsAgainst: 0,
  }))

void test('the opening: Sully, Ray, Sully, then Ray posts the two deals with a button each', async () => {
  const rig = makeRig()
  await openTalk(rig)
  const bots = rig.ops.posts.map((p) => p.bot)
  assert.deepEqual(
    bots,
    ['ray', 'sully', 'ray', 'sully', 'ray'],
    'root, three exchange lines, offer',
  )
  const [, s1, r1, s2, offer] = rig.ops.posts
  for (const p of [s1, r1, s2]) {
    assert.ok(p !== undefined)
    assert.ok(!/\$|\d/.test(p.msg.content), `the exchange names no number: ${p.msg.content}`)
    assert.equal(p.msg.components, undefined)
  }
  assert.ok(offer !== undefined)
  assert.match(
    offer.msg.content,
    /Your deals:\n1\. one-way, \$3\.675M a season, 3 seasons\n2\. one-way, \$3\.75M a season, 2 seasons$/,
  )
  const d = lastDecision(rig)
  assert.deepEqual(d.options, [
    { contractType: 'one-way', capHit: 3_675_000, seasons: 3 },
    { contractType: 'one-way', capHit: 3_750_000, seasons: 2 },
  ])
  assert.equal(pickRoute(rig, 3).seq, 1)
  assert.equal(pickRoute(rig, 2).talkId, cur(rig).id)
  // nothing is signed and no sheet exists yet
  assert.equal(cur(rig).sheetVersion, 0)
  assert.equal(rig.st.dealsWritten.length, 0)
})

void test('the opening exchange uses the player own numbers: a down year is conceded, never a promise', async () => {
  const rig = makeRig({ store: { games: games(20, 1, 0) }, web: undefined })
  rig.web.state.fair = { status: 'ok', snapshot: SKATER }
  await openTalk(rig)
  const d = lastDecision(rig)
  assert.deepEqual(d.why?.stats, { kind: 'ppg', now: 1, games: 20, usual: 1.9, direction: 'down' })
  const [, s1, r1, , offer] = rig.ops.posts
  assert.match(s1?.msg.content ?? '', /1\.0 points a game this season against 1\.9 for his career/)
  assert.match(s1?.msg.content ?? '', /down year|lower/i)
  assert.match(r1?.msg.content ?? '', /down year/)
  assert.match(
    offer?.msg.content ?? '',
    /Your points a game are lower this season, 1\.0 against 1\.9 for your career/,
  )
  assert.match(offer?.msg.content ?? '', /A shorter deal pays more a season\./)
  for (const p of [s1, r1]) assert.ok(!/promis|guarantee|\$/.test(p?.msg.content ?? ''))
})

void test('too few games this season: no stat line, no number in the exchange', async () => {
  const rig = makeRig({ store: { games: games(3, 2, 2) } })
  rig.web.state.fair = { status: 'ok', snapshot: SKATER }
  await openTalk(rig)
  assert.equal(lastDecision(rig).why?.stats, undefined)
  assert.ok(
    !rig.ops.posts
      .map((p) => p.msg.content)
      .join('\n')
      .includes('points a game'),
  )
})

void test('a new block (a deal changed) carries two deals, the buttons of the old post go stale, and the turn stores both', async () => {
  const rig = makeRig()
  await openTalk(rig)
  // a term that is not on the table: the offer is priced for it, so the deals change
  rig.model.intent = intentOf({ '5 seasons then': ask(0, { seasons: 5 }) })
  await say(rig, '5 seasons then')
  assert.equal(lastDecision(rig).stance, 'hold')
  assert.equal(lastDecision(rig).offer?.seasons, 5)
  assert.equal(lastDecision(rig).options?.length, 2)
  assert.equal(offerPosts(rig).length, 2, 'the opening post and this one')
  assert.equal(pickRoute(rig, 5, -1).seq, 2)
  // the button of the opening post is stale now
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2, 0))
  assert.equal(r.text, STALE_TEXT)
  const hist = foldTurns(rig.st.turns)
  assert.equal(hist.optionPosts, 2)
  assert.deepEqual(
    hist.shown.map((o) => o.seasons),
    [2, 2],
  )
})

void test('Take 2 seasons: a code-made term sheet for exactly that deal, then Accept writes exactly it', async () => {
  const rig = makeRig()
  await openTalk(rig)
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2))
  assert.equal(r.text, PICK_SHEET_TEXT)
  assert.equal(cur(rig).state, 'offered')
  assert.equal(cur(rig).sheetVersion, 1)
  assert.deepEqual(cur(rig).sheet?.terms, {
    contractType: 'one-way',
    capHit: 3_750_000,
    seasons: 2,
  })
  assert.equal(rig.st.dealsWritten.length, 0, 'a pick binds nothing')
  const t = rig.st.turns.at(-1)
  assert.equal(t?.intent, 'accept_attempt')
  assert.equal(cur(rig).roundsUsed, 0, 'a button costs no round')
  // the same pick again is not a new sheet
  const again = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2))
  assert.equal(again.text, PICK_SAME_TEXT)
  assert.equal(cur(rig).sheetVersion, 1)
  const acc = await rig.rt.handlers.onAccept(rig.ctx(), acceptRoute(rig))
  assert.equal(acc.text, DONE_TEXT)
  assert.deepEqual(rig.st.dealsWritten[0]?.terms, {
    contractType: 'one-way',
    capHit: 3_750_000,
    seasons: 2,
  })
})

void test('Take the other deal while a sheet is open: a new sheet version, the old Accept is dead', async () => {
  const rig = makeRig()
  await openTalk(rig)
  await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 2))
  const old = acceptRoute(rig)
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 3))
  assert.equal(r.text, PICK_SHEET_TEXT)
  assert.equal(cur(rig).sheetVersion, 2)
  assert.equal(cur(rig).sheet?.terms.seasons, 3)
  const stale = await rig.rt.handlers.onAccept(rig.ctx(), old)
  assert.equal(stale.text, STALE_TEXT)
  assert.equal(rig.st.dealsWritten.length, 0)
})

void test('a pick from another user, a bad seasons number or a closed talk changes nothing', async () => {
  const rig = makeRig()
  await openTalk(rig)
  const route = pickRoute(rig, 2)
  const mate = await rig.rt.handlers.onPick(rig.ctx(MATE_DISCORD), route)
  assert.equal(mate.text, STALE_TEXT)
  // a term the post did not show
  const forged = await rig.rt.handlers.onPick(rig.ctx(), { ...route, seasons: 5 })
  assert.equal(forged.text, STALE_TEXT)
  assert.equal(cur(rig).sheetVersion, 0)
  await rig.store.updateNegotiation(cur(rig).id, { state: 'ended', endedReason: 'walked' })
  const closed = await rig.rt.handlers.onPick(rig.ctx(), route)
  assert.equal(closed.text, STALE_TEXT)
  assert.equal(rig.st.dealsWritten.length, 0)
})

void test('Take N seasons runs the cap check first: Dot posts the numbers and no sheet is made', async () => {
  const big = capSheet()
  big.deals.push({
    ownerKey: 'ai:rest',
    playerId: null,
    name: 'Rest Of Club',
    isAi: true,
    contractType: 'one-way',
    capHit: 94_600_000,
    lengthYears: 1,
    signedIndex: 5,
    yearsLeft: 1,
  })
  const rig = makeRig({
    web: { fair: { status: 'ok', snapshot: SNAPSHOT }, cap: { status: 'ok', sheet: big } },
  })
  await openTalk(rig)
  const r = await rig.rt.handlers.onPick(rig.ctx(), pickRoute(rig, 3))
  assert.equal(r.text, PICK_CAP_TEXT)
  assert.equal(cur(rig).sheetVersion, 0)
  assert.ok(rig.ops.posts.some((p) => p.bot === 'dot'))
})

void test('typed pick: "I\'ll take the 2 years" makes the sheet for the 2-season deal only', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    "ok I'll take the 2 years": {
      kind: 'accept_attempt',
      capHit: 0,
      seasons: 2,
      reasons: [],
      asksAbout: 'none',
    },
  })
  await say(rig, "ok I'll take the 2 years")
  assert.equal(cur(rig).state, 'offered')
  assert.deepEqual(cur(rig).sheet?.terms, {
    contractType: 'one-way',
    capHit: 3_750_000,
    seasons: 2,
  })
  assert.equal(rig.st.dealsWritten.length, 0, 'words bind nothing')
})

void test('typed pick of a term Ray did not offer is no pick and makes no sheet (fix round)', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    'take it for 5 seasons': {
      kind: 'accept_attempt',
      capHit: 0,
      seasons: 5,
      reasons: [],
      asksAbout: 'none',
    },
  })
  await say(rig, 'take it for 5 seasons')
  assert.equal(cur(rig).sheet, null)
  assert.equal(cur(rig).state, 'open')
  const line = rig.ops.posts.filter((p) => p.bot === 'ray').at(-1)?.msg.content ?? ''
  assert.match(line, /That term isn't on the table\./)
})

void test('pickedOption: only a listed term, and only on an accept or a plain take-word without money', () => {
  const opts = [
    { contractType: 'one-way' as const, capHit: 3_675_000, seasons: 3 },
    { contractType: 'one-way' as const, capHit: 3_750_000, seasons: 2 },
  ]
  const accept = (seasons: number) => ({
    kind: 'accept_attempt' as const,
    terms: { seasons },
    reasons: [],
  })
  assert.deepEqual(pickedOption(accept(2), 'ok the 2 years', opts), opts[1])
  assert.equal(pickedOption(accept(4), 'ok the 4 years', opts), null)
  assert.equal(pickedOption(accept(2), 'x', null), null)
  const ask2 = { kind: 'ask' as const, terms: { seasons: 2 }, reasons: [] }
  assert.deepEqual(pickedOption(ask2, "I'll take 2 seasons", opts), opts[1])
  assert.equal(pickedOption(ask2, 'can I get 2 seasons?', opts), null)
  assert.equal(pickedOption(ask2, '2 seasons', opts), null)
  const withMoney = { kind: 'ask' as const, terms: { seasons: 2, capHit: 4_000_000 }, reasons: [] }
  assert.equal(pickedOption(withMoney, "I'll take 2 seasons at 4m", opts), null)
})

void test('a second option Ray showed is a floor: asking for that term later never gets less', async () => {
  const rig = makeRig()
  await openTalk(rig)
  // an ask with money goes to the ladder at the asked term (a term alone is answered with the deal)
  rig.model.intent = intentOf({ '2 seasons at 3.7m': ask(3_700_000, { seasons: 2 }) })
  await say(rig, '2 seasons at 3.7m')
  const d = lastDecision(rig)
  assert.ok(d.offer !== null)
  assert.equal(d.offer.seasons, 2)
  assert.ok(d.offer.capHit >= 3_750_000, String(d.offer.capHit))
})

void test('the push: a repeated out-of-reach ask warns that Hal is next, then the last word with Hal', async () => {
  const rig = makeRig()
  await openTalk(rig)
  rig.model.intent = intentOf({
    '5m': ask(5_000_000),
    '5.5m': ask(5_500_000),
    '6m': ask(6_000_000),
  })
  await say(rig, '5m') // the first wild ask is free
  assert.equal(cur(rig).patience, 3)
  await say(rig, '5.5m') // a later wild ask costs 1: patience 2, a warning
  assert.equal(cur(rig).patience, 2)
  assert.equal(lastDecision(rig).patienceWhy, 'wild')
  const rayWarn = rig.ops.posts.filter((p) => p.bot === 'ray').at(-1)?.msg.content ?? ''
  assert.match(rayWarn, /one more like it brings in Hal/)
  assert.ok(!/patience|range|ceiling/i.test(rayWarn))
  assert.equal(rig.ops.posts.filter((p) => p.bot === 'hal').length, 0)
  await say(rig, '6m') // patience 1: the last word, and Hal steps in
  assert.equal(cur(rig).patience, 1)
  const rayLast = rig.ops.posts.filter((p) => p.bot === 'ray').at(-1)?.msg.content ?? ''
  assert.match(rayLast, /not on the table/)
  assert.equal(rig.ops.posts.filter((p) => p.bot === 'hal').length, 1)
})

void test('asking why gets the reasons: his numbers this season against his career', async () => {
  const rig = makeRig({ store: { games: games(20, 1, 1) } })
  rig.web.state.fair = { status: 'ok', snapshot: SKATER }
  await openTalk(rig)
  rig.model.intent = intentOf({
    'why is it that?': { kind: 'question', capHit: 0, seasons: 0, reasons: [], asksAbout: 'other' },
  })
  await say(rig, 'why is it that?')
  const line = rig.ops.posts.filter((p) => p.bot === 'ray').at(-1)?.msg.content ?? ''
  assert.match(line, /2\.0 against 1\.9|level with your career pace, 2\.0 points a game/)
})

void test('a move names the reason that moved it', async () => {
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
  const line = rig.ops.posts.filter((p) => p.bot === 'ray').at(-1)?.msg.content ?? ''
  assert.match(line, /contract year/)
  assert.equal(lastDecision(rig).options?.length, 2)
})
