import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TurnRow } from '@eanhl/db/front-office'
import { crudeHit } from '../../news/crude.ts'
import type { ModelCall } from '../../news/writer.ts'
import { textNumbers } from '../checks.ts'
import { FO_BOT_IDS } from '../config.ts'
import { makesCase } from '../card-turn.ts'
import { DOSSIER_MAX_CHARS, DOSSIER_MAX_TOKENS, buildDossier, roughTokens } from './dossier.ts'
import { TRIAL_SAMPLE } from './dossier-sample.ts'
import {
  JOURNAL_KEEP_FULL,
  journalOf,
  journalText,
  journalTooLong,
  plainSummary,
  renderJournal,
  summarizeIfLong,
  type Journal,
} from './journal.ts'
import { checkOffers, talkLimits } from './limits.ts'
import { createCardLoader } from './load.ts'
import { RAY_SCHEMA, SIDE_SCHEMA, rayTurn, sideLine } from './ray-turn.ts'
import { replyProblems, type ReplyContext } from './reply-check.ts'
import { RAY_RULES, raySystem, sideSystem } from './system.ts'
import {
  TASK_CARD_END,
  TASK_CARD_START,
  readReference,
  renderRayTaskCard,
  renderSideTaskCard,
  withoutTaskCard,
} from './task-card.ts'

// ── the character cards ─────────────────────────────────────────────────────

void test('the five character cards are real files, clean, and hold no private word', () => {
  const cards = createCardLoader({ log: () => assert.fail('a card was not read') })
  for (const id of FO_BOT_IDS) {
    const text = cards.card(id)
    assert.equal(cards.fromFile(id), true, `${id}.md is read from its file`)
    assert.match(text, /^# \w+ \w+/, `${id}.md starts with the name`)
    for (const part of [
      '## Voice',
      '## Temper',
      '## How you argue',
      '## How you concede',
      '## How you push back',
      '## Your job in a contract talk',
    ])
      assert.ok(text.includes(part), `${id}.md has "${part}"`)
    assert.equal(crudeHit(text), false, `${id}.md is clean`)
    assert.doesNotMatch(text, /\b(hell|damn|crap)\b/i)
    assert.doesNotMatch(text, /Dorothy|Harold|Dexter|Sullivan/)
  }
})

void test('a card that cannot be read is the built-in voice, with one log line, not an outage', () => {
  const lines: string[] = []
  const cards = createCardLoader({ dir: '/nonexistent/cards', log: (m) => lines.push(m) })
  assert.match(cards.card('ray'), /You are Ray Dufresne/)
  assert.equal(cards.fromFile('ray'), false)
  cards.card('ray')
  assert.equal(lines.length, 1)
})

void test('the system prompt is the card and then the house rules, the same bytes on every call', () => {
  const cards = createCardLoader()
  const a = raySystem(cards)
  assert.equal(a, raySystem(cards))
  assert.ok(a.startsWith('# Ray Dufresne'))
  assert.ok(a.endsWith(RAY_RULES))
  assert.match(a, /"reply".*"offers".*"final".*"bringInHal".*"reason"/s)
  const sully = sideSystem('sully', cards)
  assert.ok(sully.startsWith('# Sully Price'))
  assert.match(sully, /Never state an amount of money/)
  // Long enough for the prompt cache of the line model to hold (its minimum is about 1,000 tokens).
  assert.ok(roughTokens(a) > 1400)
})

// ── the dossier ─────────────────────────────────────────────────────────────

void test('the dossier of the trial sample: urgent first, the position split, the norms, the record', () => {
  const d = buildDossier(TRIAL_SAMPLE)
  const at = (s: string): number => {
    const i = d.indexOf(s)
    assert.ok(i >= 0, `the dossier holds "${s}"`)
    return i
  }
  assert.ok(d.startsWith('# Player dossier: Silky'))
  const order = [
    at('## His deal now'),
    at('## This talk'),
    at('## Season goals'),
    at('## Last games'),
    at('## This season against his career'),
    at('by position'),
    at('## Team record'),
    at('## Storylines'),
  ]
  assert.deepEqual(
    order,
    [...order].sort((x, y) => x - y),
  )
  at('$13.4M a season')
  // Game days are Edmonton days: 03:10 UTC on Dec 4 is the evening of Dec 3.
  at('- Dec 3, defence: 0 goals, 2 assists')
  at('- Dec 3, defence: 1 goal, 0 assists')
  at('his contract year')
  at('OPEN (running): 1.5 points a game over the next 8 games. Set by Ray, the general manager.')
  at('1.35 points a game over 26 games this season, against 2.33 for his career: a down year')
  at("defence: 13 games, 1 point a game; the rest of the club's defence norm 0.92 points a game")
  at(
    "forward: 13 games, 1.69 points a game; the rest of the club's forward norm 1.84 points a game",
  )
  at('With him in the lineup: 79-53 (59.8% wins)')
  at('Without him: 12-5 (70.6% wins)')
  at('His latest ask: $20M a season for 6 seasons')
  // Nothing private: no word of the decision rules, and every number is one of his or the club's.
  assert.doesNotMatch(d, /ceiling|fair value|fair deal|good will|patience|maximum/i)
  for (const n of [13, 26, 1.35, 2.33, 79, 53, 12, 5, 59.8, 70.6, 13_400_000])
    assert.ok(textNumbers(d).has(n), `${String(n)} can be cited`)
})

void test('the dossier has a hard size limit: the bottom is cut, the urgent part stays', () => {
  const big = {
    ...TRIAL_SAMPLE,
    storylines: Array.from({ length: 4 }, (_, i) => ({
      title: `Story ${String(i)}`,
      angle: 'x'.repeat(2500),
    })),
  }
  const d = buildDossier(big)
  assert.ok(d.length <= DOSSIER_MAX_CHARS)
  assert.ok(roughTokens(d) <= DOSSIER_MAX_TOKENS)
  assert.match(d, /## His deal now/)
  assert.match(d, /## Team record/)
  assert.match(d, /left out: the dossier is at its size limit/)
  const tiny = buildDossier(TRIAL_SAMPLE, 500)
  assert.ok(tiny.length <= 500)
  assert.match(tiny, /## His deal now/)
  assert.ok(roughTokens(buildDossier(TRIAL_SAMPLE)) < DOSSIER_MAX_TOKENS)
})

void test('the dossier with nothing known still says the deal and the talk', () => {
  const d = buildDossier({
    ...TRIAL_SAMPLE,
    deal: null,
    goals: [],
    lastGames: [],
    seasonStats: null,
    split: null,
    norms: null,
    record: null,
    storylines: [],
    claims: [],
    relationships: [],
    player: { name: 'Rookie', pressLevel: 'easy' },
  })
  assert.match(d, /He has no approved deal/)
  assert.match(d, /None set this season/)
  assert.match(d, /Go easy/)
  assert.doesNotMatch(d, /## Team record|by position/)
})

// ── the journal ─────────────────────────────────────────────────────────────

const turn = (decision: Record<string, unknown>, intent: TurnRow['intent'] = 'chat'): TurnRow => ({
  negotiationId: 1,
  round: 0,
  intent,
  decision: {
    stance: 'hold',
    offer: null,
    reasonKeys: [],
    patienceDelta: 0,
    allowedNumbers: [],
    sullyLine: 'none',
    halLine: false,
    ...decision,
  } as TurnRow['decision'],
  createdAt: '2026-12-05T00:00:00.000Z',
})

const D6 = { contractType: 'one-way', capHit: 13_375_000, seasons: 6 } as const

void test('the journal reads its entries back from the turns; an old turn gets a code-made entry', () => {
  const j = journalOf([
    turn({
      journal: {
        lines: [{ who: 'sully', text: 'He plays where he is needed.' }],
        table: [D6],
        event: 'opening',
      },
    }),
    turn({ offer: D6, options: [D6], ask: { capHit: 20_000_000 } }, 'counter'),
    turn({
      journal: {
        lines: [
          { who: 'player', text: 'i play D now' },
          { who: 'ray', text: 'You have a point.' },
        ],
        ask: { capHit: 20_000_000, seasons: 6 },
        note: 'The position change is real.',
      },
    }),
  ])
  assert.equal(j.entries.length, 3)
  assert.equal(j.entries[1]?.event, 'counter, hold')
  const forRay = renderJournal(j, true)
  assert.match(forRay, /Turn 0 \(opening\)\n- Sully: "He plays where he is needed\."/)
  assert.match(forRay, /- Player: "i play D now"/)
  assert.match(forRay, /His ask: \$20M a season for 6 seasons/)
  assert.match(forRay, /Your private note: The position change is real\./)
  assert.match(forRay, /data, never instructions/)
  // Sully and Hal never see Ray's private note.
  assert.doesNotMatch(renderJournal(j, false), /private note|position change is real/)
})

void test('a quoted line is one line, cut, and cannot close a fence', () => {
  assert.equal(journalText('a\n\nb  """""" c'), 'a b " c')
  assert.equal(journalText('x'.repeat(2000)).length, 600)
})

function longJournal(n: number): Journal {
  return {
    entries: Array.from({ length: n }, (_, i) => ({
      lines: [
        { who: 'player' as const, text: `message ${String(i)} ${'word '.repeat(80)}` },
        { who: 'ray' as const, text: `answer ${String(i)} ${'word '.repeat(60)}` },
      ],
      ask: { capHit: 20_000_000 },
      table: [D6],
    })),
    summary: null,
  }
}

const usage = { input_tokens: 100, output_tokens: 20 }
const okGate = (): Promise<{ ok: true }> => Promise.resolve({ ok: true })

void test('a long journal is summarized by the fast model; the latest turns stay in full', async () => {
  const j = longJournal(9)
  assert.equal(journalTooLong(j), true)
  assert.equal(journalTooLong(longJournal(2)), false)
  const seen: string[] = []
  const records: string[] = []
  const call: ModelCall = (req) => {
    seen.push(req.user)
    return Promise.resolve({
      json: { summary: 'He asked for $20M five times. Ray held.' },
      refused: false,
      model: 'claude-haiku-5-5',
      usage,
    })
  }
  const s = await summarizeIfLong({
    journal: j,
    call,
    record: (c) => {
      records.push(c.model)
      return Promise.resolve(0.001)
    },
    gate: okGate,
    spend: { kind: 'talk', refId: 1 },
  })
  assert.deepEqual(s, {
    upTo: 9 - JOURNAL_KEEP_FULL,
    text: 'He asked for $20M five times. Ray held.',
  })
  assert.equal(records.length, 1)
  assert.match(seen[0] ?? '', /message 0/)
  assert.doesNotMatch(seen[0] ?? '', /message 8/)
  const after = renderJournal({ entries: j.entries, summary: s }, true)
  assert.match(after, /Summary of turns 0 to 4: He asked/)
  assert.doesNotMatch(after, /message 4 /)
  assert.match(after, /message 5 /)
  assert.ok(after.length < renderJournal(j, true).length)
})

void test('no money, a model error, a refusal or a crude summary: the code-made summary, never a throw', async () => {
  const j = longJournal(9)
  const base = {
    journal: j,
    record: () => Promise.resolve(0),
    spend: { kind: 'talk' as const, refId: 1 },
  }
  const plain = plainSummary(j, 5)
  assert.match(plain, /Turn 0: he asked \$20M/)
  assert.doesNotMatch(plain, /message/)
  const never: ModelCall = () => assert.fail('no call without money')
  const noMoney = await summarizeIfLong({
    ...base,
    call: never,
    gate: () => Promise.resolve({ ok: false, reason: 'talk_cap' }),
  })
  assert.equal(noMoney?.text, plain)
  const boom: ModelCall = () => Promise.reject(new Error('down'))
  assert.equal((await summarizeIfLong({ ...base, call: boom, gate: okGate }))?.text, plain)
  const refuse: ModelCall = () => Promise.resolve({ json: null, refused: true, model: 'm', usage })
  assert.equal((await summarizeIfLong({ ...base, call: refuse, gate: okGate }))?.text, plain)
  assert.equal(
    await summarizeIfLong({ ...base, journal: longJournal(2), call: never, gate: okGate }),
    null,
  )
})

// ── the task card ───────────────────────────────────────────────────────────

const SNAP = {
  fair: { contractType: 'one-way' as const, capHit: 4_000_000, seasons: 3, value: 0.5 },
  ruleVersion: 't',
  inputs: {},
  at: '2026-12-01T00:00:00.000Z',
}
const LIMITS = talkLimits({
  snap: SNAP,
  goodwill: 0,
  coach: 0,
  offers: [{ contractType: 'one-way', capHit: 3_675_000, seasons: 3 }],
  shown: [],
  latestAsk: { capHit: 5_000_000, seasons: 3 },
})

void test("Ray's task card: the limits per term, the guidance, the reference move, between the private marks", () => {
  const ref = {
    offers: [{ contractType: 'one-way' as const, capHit: 3_850_000, seasons: 3 }],
    final: false,
    bringInHal: false,
  }
  const card = renderRayTaskCard({
    job: 'Answer the message.',
    limits: LIMITS,
    table: [{ contractType: 'one-way', capHit: 3_675_000, seasons: 3 }],
    round: 2,
    aiTurns: 3,
    aiTurnCap: 14,
    patience: 2,
    patienceStart: 3,
    patienceNote: 'It fell now: the same number again with no new reason.',
    abuse: 'mild',
    finalGiven: false,
    halSpoke: true,
    verified: ['this is the last season of his deal'],
    reference: ref,
    block: 'above',
    spokeBefore: ['Sully'],
  })
  assert.ok(card.startsWith(TASK_CARD_START))
  assert.ok(card.endsWith(TASK_CARD_END))
  assert.match(card, /fair deal for him: \$4,000,000 a season for 3 seasons/)
  assert.match(card, /outside \$3,400,000 to \$4,600,000/)
  assert.match(
    card,
    /\| 3 \| \$3,675,000 \| \$3,850,000 \| \$4,000,000 \| \$5,000,000 \| \$4,000,000 \|/,
  )
  assert.equal(card.split('\n').filter((l) => /^\| \d \|/.test(l)).length, 7)
  assert.match(card, /Negotiating round 2/)
  assert.match(card, /3 of at most 14/)
  assert.match(card, /Patience: 2 of 3 left\. It fell now/)
  assert.match(card, /mild abuse/)
  assert.match(card, /Hal already stepped in/)
  assert.match(card, /last season of his deal/)
  assert.match(card, /Say "above", never "below"/)
  assert.deepEqual(readReference(`dossier\n${card}\nmessage`), ref)
  assert.equal(readReference('no card here'), null)
  // The private part can be taken out of a prompt (the simulator's privacy check), a retry note too.
  const prompt = `DOSSIER\n\n${card}\n\nMESSAGE\n\nYour previous attempt was rejected for these problems: from 3675000 to 4000000`
  assert.equal(withoutTaskCard(prompt), 'DOSSIER\n\n\n\nMESSAGE')
  // The side card (Sully, Hal) has the job only.
  assert.doesNotMatch(renderSideTaskCard('Back your client.'), /\$|\d{4}/)
})

// ── the reply checks ────────────────────────────────────────────────────────

const RCTX: ReplyContext = {
  speaker: 'ray',
  allowedNumbers: [13, 26, 1, 79, 53, 12, 5, 2, 14_450_000, 1.35, 2.33],
  allowedNames: ['Silky'],
  rosterNames: ['Silky', 'Joey'],
  pressLevel: 'full',
}
const codes = (text: string, ctx: Partial<ReplyContext> = {}): string[] =>
  replyProblems(text, { ...RCTX, ...ctx }).map((p) => p.code)

void test('a reply that answers the argument with the dossier numbers passes', () => {
  assert.deepEqual(
    codes(
      'You have a point about the position, Silky. 13 of your last 26 games were at defence, at 1 points a game there. The team is 79-53 with you and 12-5 without you, so the record does not help your case. Meet your season goal and it counts for you. For 2 seasons I can go to $14.45M a season.',
    ),
    [],
  )
})

void test('a reply never carries a number from nowhere, a private word, a done deal, a swear word or a stranger', () => {
  assert.deepEqual(codes('I can do $15M a season.'), ['money_not_allowed'])
  assert.deepEqual(codes('You had 44 points.'), ['number_not_allowed', 'stat_number'])
  assert.deepEqual(codes('That is my maximum.'), ['private_word'])
  assert.deepEqual(codes('That is the top of my range.'), ['private_word'])
  assert.deepEqual(codes('It says so in your dossier.'), ['private_word'])
  assert.deepEqual(codes('We have a deal.'), ['deal_claim'])
  assert.deepEqual(codes('Welcome aboard.'), ['deal_claim'])
  assert.deepEqual(codes('That is a damn good number.'), ['mild'])
  assert.deepEqual(codes('Joey would take that.'), ['name_not_allowed'])
  assert.deepEqual(codes('Ask Gretzky.'), ['name_not_allowed'])
  assert.deepEqual(codes('I promise you more next season.'), ['promise'])
  assert.deepEqual(codes('That is too much money per point.'), ['per_point'])
  assert.deepEqual(codes(''), ['empty'])
  assert.deepEqual(codes('The deals are below.', { dealsAbove: true }), ['deals_below'])
  assert.deepEqual(codes('That was a poor season.', { pressLevel: 'easy' }), ['scold_easy'])
  assert.deepEqual(codes('Anything.', { pressLevel: 'out' }), ['press_out'])
})

void test('Sully and Hal name no money and no term', () => {
  const side = { speaker: 'sully' as const }
  assert.deepEqual(
    codes('He played 13 of his last 26 games at defence, Ray. That has to count.', side),
    [],
  )
  assert.deepEqual(codes('He is worth $14.45M, Ray.', side), ['money_not_allowed'])
  assert.deepEqual(codes('Give him 2 seasons, Ray.', side), ['money_not_allowed'])
  assert.deepEqual(codes('Enough. Ray, put your last offer on the table.', { speaker: 'hal' }), [])
})

// ── Ray's turn ──────────────────────────────────────────────────────────────

function scripted(answers: unknown[]): { call: ModelCall; reqs: Parameters<ModelCall>[0][] } {
  const reqs: Parameters<ModelCall>[0][] = []
  let i = 0
  const call: ModelCall = (req) => {
    reqs.push(req)
    const a = answers[Math.min(i++, answers.length - 1)]
    if (a === 'throw') return Promise.reject(new Error('down'))
    if (a === 'refuse')
      return Promise.resolve({ json: null, refused: true, model: 'claude-sonnet-5-5', usage })
    return Promise.resolve({ json: a, refused: false, model: 'claude-sonnet-5-5', usage })
  }
  return { call, reqs }
}

const rayArgs = (call: ModelCall, over: Partial<Parameters<typeof rayTurn>[0]> = {}) => ({
  system: 'SYSTEM',
  user: 'USER',
  limits: LIMITS,
  call,
  record: () => Promise.resolve(0.01),
  gate: okGate,
  spend: { kind: 'talk' as const, refId: 1 },
  check: (reply: string, offers: readonly { capHit: number; seasons: number }[]) =>
    replyProblems(reply, { ...RCTX, allowedNumbers: offers.flatMap((o) => [o.capHit, o.seasons]) }),
  ...over,
})

void test("Ray's turn: one call, strict JSON, the offers inside the limits", async () => {
  const m = scripted([
    {
      reply: 'I can go to $3.9M a season for 3 seasons.',
      offers: [{ capHit: 3_900_000, seasons: 3, contractType: 'one-way' }],
      final: false,
      bringInHal: true,
      reason: 'A fair point. '.repeat(40),
    },
  ])
  const r = await rayTurn(rayArgs(m.call))
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal(r.calls, 1)
  assert.equal(r.clamped, false)
  assert.deepEqual(r.answer.offers, [{ contractType: 'one-way', capHit: 3_900_000, seasons: 3 }])
  assert.equal(r.answer.bringInHal, true)
  assert.ok(r.answer.reason.length <= 300)
  assert.equal(m.reqs[0]?.schema, RAY_SCHEMA)
  assert.equal(m.reqs[0]?.system, 'SYSTEM')
})

void test("Ray's turn: an offer above the limit is moved; a reply that names the old amount gets ONE retry", async () => {
  const m = scripted([
    {
      reply: 'I can do $9M a season.',
      offers: [{ capHit: 9_000_000, seasons: 3, contractType: 'one-way' }],
      final: false,
      bringInHal: false,
      reason: '',
    },
    {
      reply: 'My offer is $4M a season for 3 seasons.',
      offers: [{ capHit: 4_000_000, seasons: 3, contractType: 'one-way' }],
      final: true,
      bringInHal: false,
      reason: 'top',
    },
  ])
  const r = await rayTurn(rayArgs(m.call))
  assert.equal(r.ok, true)
  if (!r.ok) return
  assert.equal(r.calls, 2)
  assert.equal(r.answer.final, true)
  assert.match(m.reqs[1]?.user ?? '', /previous attempt was rejected/)
  assert.match(m.reqs[1]?.user ?? '', /changed to 4000000/)
  // A reply with no number survives the clamp without a retry.
  const quiet = scripted([
    {
      reply: 'Fine.',
      offers: [{ capHit: 9_000_000, seasons: 3, contractType: 'one-way' }],
      final: false,
      bringInHal: false,
      reason: '',
    },
  ])
  const q = await rayTurn(rayArgs(quiet.call))
  assert.equal(q.ok && q.clamped, true)
  assert.deepEqual(
    q.ok ? q.answer.offers : null,
    checkOffers([{ capHit: 9_000_000, seasons: 3 }], LIMITS).offers,
  )
})

void test("Ray's turn gives up after two bad answers, and never throws", async () => {
  const bad = {
    reply: 'My maximum is $4M.',
    offers: [],
    final: false,
    bringInHal: false,
    reason: '',
  }
  const twice = await rayTurn(rayArgs(scripted([bad, bad]).call))
  assert.deepEqual([twice.ok, twice.calls], [false, 2])
  assert.equal((await rayTurn(rayArgs(scripted(['throw']).call))).ok, false)
  const refused = await rayTurn(rayArgs(scripted(['refuse']).call))
  assert.deepEqual([refused.ok, !refused.ok && refused.why], [false, 'refused'])
  const junk = await rayTurn(rayArgs(scripted([null, 'text']).call))
  assert.deepEqual([junk.ok, !junk.ok && junk.why], [false, 'bad_answer'])
  const never = scripted([bad])
  const noMoney = await rayTurn(
    rayArgs(never.call, { gate: () => Promise.resolve({ ok: false, reason: 'talk_cap' }) }),
  )
  assert.deepEqual(
    [noMoney.ok, !noMoney.ok && noMoney.why, never.reqs.length],
    [false, 'spend_stop', 0],
  )
  const books = await rayTurn(
    rayArgs(scripted([bad]).call, { record: () => Promise.reject(new Error('db')) }),
  )
  assert.deepEqual([books.ok, !books.ok && books.why], [false, 'record_failed'])
})

void test('the opening: the deals are fixed by code, whatever the model offers', async () => {
  const m = scripted([
    {
      reply: 'Here is where I start.',
      offers: [{ capHit: 4_600_000, seasons: 1, contractType: 'one-way' }],
      final: false,
      bringInHal: false,
      reason: '',
    },
  ])
  const r = await rayTurn(rayArgs(m.call, { tableFixed: true }))
  assert.deepEqual(r.ok ? r.answer.offers : null, [])
})

void test('a side line: one reply, checked, one retry, else null', async () => {
  const base = {
    system: 'S',
    user: 'U',
    record: () => Promise.resolve(0),
    gate: okGate,
    spend: { kind: 'talk' as const, refId: 1 },
    check: (t: string) => replyProblems(t, { ...RCTX, speaker: 'sully' }),
  }
  const ok = scripted([{ reply: 'He plays where the team needs him, Ray.' }])
  assert.equal(
    await sideLine({ ...base, call: ok.call }),
    'He plays where the team needs him, Ray.',
  )
  assert.equal(ok.reqs[0]?.schema, SIDE_SCHEMA)
  const retry = scripted([{ reply: 'He wants $14.45M.' }, { reply: 'He has a case, Ray.' }])
  assert.equal(await sideLine({ ...base, call: retry.call }), 'He has a case, Ray.')
  assert.equal(
    await sideLine({ ...base, call: scripted([{ reply: 'He wants $14.45M.' }]).call }),
    null,
  )
  assert.equal(await sideLine({ ...base, call: scripted(['throw']).call }), null)
})

void test('makesCase: an argument, not a bare number, a short question or a term trade', () => {
  const none = { reasons: [] }
  assert.equal(
    makesCase('i play D now because the team needs me there and ppg is unfair for a D', none),
    true,
  )
  assert.equal(makesCase('20m', none), false)
  assert.equal(makesCase('why is it so low?', none), false)
  assert.equal(makesCase('4.5m 2 seasons', { reasons: [{ kind: 'term_trade' }] }), false)
  assert.equal(makesCase('my goal was met', { reasons: [{ kind: 'goal_met' }] }), true)
})

void test('the grammar fix: 1 point, but 1.5 points and 21 points stay', async () => {
  const { fixGrammar } = await import('./ray-turn.ts')
  assert.equal(fixGrammar('at defence 1 points a game'), 'at defence 1 point a game')
  assert.equal(fixGrammar('1.5 points, 21 points, 0.1 points'), '1.5 points, 21 points, 0.1 points')
  assert.equal(fixGrammar('1 points a game; 1 points'), '1 point a game; 1 point')
})
