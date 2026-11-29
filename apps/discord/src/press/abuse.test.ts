import test from 'node:test'
import assert from 'node:assert/strict'
import { REPORTER_IDS } from '@eanhl/db/news'
import type { NewNewsItem } from '@eanhl/db/queries'
import {
  CONDEMNATION_SCHEMA,
  condemnationProblems,
  condemnationWriter,
  harmEchoProblems,
  incidentNote,
} from '../news/condemnation.ts'
import { oct12Response } from '../news/test-fixtures.ts'
import type { ModelCall } from '../news/writer.ts'
import { ABUSE_REPEAT_LIMIT, abuseTier, gradeInsult } from './abuse.ts'
import { onAddressedMessage, noteChannelBotMessage } from './addressed.ts'
import {
  OFFLIMITS_LOG,
  SCREEN_SYSTEM,
  screenText,
  type MessageScreen,
  type ScreenVerdict,
} from './hard-lines.ts'
import { withReplyStore } from './replies-fakes.ts'
import { NOW, USER_A, USER_B, config, itemRow, setup } from './test-fakes.ts'
import {
  WIRE_REPLY_RULES,
  WIRE_REPLY_SCHEMA,
  onWireReply,
  wireReplyChosen,
  wireReplyProblems,
} from './wire-replies.ts'

/**
 * Abuse reactions (operator 2026-11-29). Abuse aimed at a reporter CHARACTER is graded in three
 * tiers (banter, harsh, over the line); slurs, hate and harm against REAL people stay silent.
 * Every message here is made up. A slur is decoded at run time so no slur sits in this file.
 */

const SLUR = Buffer.from('bjFnZ2Vy', 'base64').toString('utf8')
/** The made-up tier-3 message: a harm wish at a reporter, never repeated by any output. */
const WISH = 'i hope your flight goes down tonight and you die'
const HARSH = 'you are a pathetic little clown, mercer, nobody wants your garbage'
const BANTER = 'sybau dex'
const NIGHT_KEY = '2026-10-12'

const verdict = (
  insult: ScreenVerdict['insult'],
  target: ScreenVerdict['target'],
): ScreenVerdict => ({
  offLimits: false,
  insult,
  praise: 'none',
  target,
})
const OFF: ScreenVerdict = { offLimits: true, insult: 'none', praise: 'none', target: null }

const COOL = 'Noted, Skater A. That did not land.'
const OUTRAGE = 'That is unacceptable. I will not engage with it.'
const PIECE = {
  headline: 'Abhorrent behaviour toward Dex Mercer will not be tolerated',
  dek: 'Skater A crossed a line with a colleague, and the desk will not look away.',
  paragraphs: [
    'The desk condemns the abuse that Skater A sent Dex Mercer in the press channel. It was unacceptable and abhorrent.',
    'Such behaviour has no place in this room. The desk expects better.',
  ],
}

/** The fake model: scripted reply text per call, one condemnation piece; every review passes. */
function model(replyText: string) {
  const reqs: Parameters<ModelCall>[0][] = []
  const call: ModelCall = (req) => {
    reqs.push(req)
    const json =
      req.purpose === 'review'
        ? { ok: true, problems: [] }
        : req.schema === WIRE_REPLY_SCHEMA
          ? { answer: true, text: replyText }
          : req.schema === CONDEMNATION_SCHEMA
            ? PIECE
            : undefined
    if (json === undefined) return Promise.reject(new Error('fake model: nothing scripted'))
    return Promise.resolve({
      json,
      refused: false,
      model: 'claude-opus-5-5',
      usage: { input_tokens: 10, output_tokens: 5 },
    })
  }
  return { call, reqs }
}

function world(screen: MessageScreen, replyText = OUTRAGE) {
  const m = model(replyText)
  const t = setup({ model: m.call, response: oct12Response('game'), screen })
  const rows = withReplyStore(t.store)
  const items: NewNewsItem[] = []
  Object.assign(t.store, {
    insertNewsItem: (item: NewNewsItem) => {
      items.push(item)
      return Promise.resolve(900 + items.length)
    },
  })
  const cfg = { ...config('live'), typedAnswers: true, wireReplies: true }
  return { t, rows, items, cfg, m }
}

let nextItem = 20
/** A post by Dex Mercer; `chosen` picks the seeded half for USER_A (id search). */
function post(w: ReturnType<typeof world>, chosen: boolean, userId = USER_A): string {
  let id = nextItem
  while (wireReplyChosen(id, userId) !== chosen) id++
  nextItem = id + 1
  w.t.store.items.push(itemRow({ id, reporter: 'mercer', body: 'Skater A had 2 goals.' }))
  return `msg-${String(id)}`
}

let msg = 0
const reply = (w: ReturnType<typeof world>, target: string, text: string, userId = USER_A) =>
  onWireReply(w.t.deps, w.cfg, {
    userId,
    messageId: `m-${String(++msg)}`,
    targetMessageId: target,
    text,
  })

const writeReqs = (w: ReturnType<typeof world>) =>
  w.m.reqs.filter((r) => r.purpose === 'write' && r.schema === WIRE_REPLY_SCHEMA)

// ── Tier 1: banter ──────────────────────────────────────────────────────────

void test('tier 1, banter: answered as before (seeded half), no abuse line, no article, small drop', async () => {
  const w = world(
    () => Promise.resolve(verdict('mild', 'mercer')),
    'Bold talk from a man on 2 goals.',
  )
  // Not in the seeded half: no reply, but the relationship still moves.
  await reply(w, post(w, false), BANTER)
  assert.equal(w.t.sent.length, 0)
  await reply(w, post(w, true), BANTER)
  assert.equal(w.t.sent.length, 1)
  const req = writeReqs(w)[0]!
  assert.doesNotMatch(req.user, /Harsh abuse:|Over the line:/)
  assert.equal(w.items.length, 0)
  assert.equal(abuseTier('mild'), undefined)
  // Two mild insults to Mercer (disposition critic -1: -1 x 1.25 each).
  assert.equal(w.t.store.relRows.find((r) => r.reporter === 'mercer')!.points, -2.5)
})

// ── Tier 2: harsh ───────────────────────────────────────────────────────────

void test('tier 2, harsh: a cooler reply (still the seeded half), the reporter is told, no article, a bigger drop', async () => {
  const w = world(() => Promise.resolve(verdict('strong', 'mercer')), COOL)
  await reply(w, post(w, false), HARSH)
  assert.equal(w.t.sent.length, 0, 'not chosen: no reply')
  await reply(w, post(w, true), HARSH)
  assert.equal(w.t.sent.length, 1)
  assert.equal(w.t.sent[0]!.msg.content, COOL)
  const req = writeReqs(w)[0]!
  assert.match(req.user, /Harsh abuse:/)
  assert.doesNotMatch(req.user, /Over the line:/)
  assert.match(req.system, /13\. Abuse aimed at you/)
  assert.equal(w.items.length, 0)
  // Strong insult -3, critic x1.25 = -3.75 per message.
  assert.equal(w.t.store.relRows.find((r) => r.reporter === 'mercer')!.points, -7.5)
  assert.equal(abuseTier('strong'), 'strong')
})

// ── Tier 3: over the line ───────────────────────────────────────────────────

void test('tier 3, over the line: one condemnation reply even outside the seeded half; one article; the relationship drops hard', async () => {
  const w = world(() => Promise.resolve(verdict('severe', 'mercer')))
  await reply(w, post(w, false), WISH)
  assert.equal(w.t.sent.length, 1, 'always answered once')
  assert.equal(w.t.sent[0]!.msg.content, OUTRAGE)
  const req = writeReqs(w)[0]!
  assert.match(req.user, /Over the line:/)
  assert.match(req.user, /"answer" must be true/)
  // The reply writer sees the message as fenced data; the article writer never sees it.
  const articleReq = w.m.reqs.find(
    (r) => r.schema === CONDEMNATION_SCHEMA && r.purpose === 'write',
  )!
  assert.ok(!articleReq.user.includes(WISH) && !articleReq.system.includes(WISH))
  assert.doesNotMatch(articleReq.user, /flight|die\b/)
  // One article: by Barlow (Mercer was the target), a unique per-member-and-night slug, goes out now.
  assert.equal(w.items.length, 1)
  const item = w.items[0]!
  assert.equal(item.kind, 'article')
  assert.equal(item.reporter, condemnationWriter('mercer'))
  assert.equal(item.reporter, 'barlow')
  assert.equal(item.slug, `conduct-${NIGHT_KEY}-p1`)
  assert.equal(item.headline, PIECE.headline)
  assert.ok(item.sendAfter instanceof Date)
  assert.equal(item.isTest, false)
  assert.deepEqual(item.mentions, [{ name: 'Skater A', playerId: 1 }])
  assert.ok(!JSON.stringify(item).includes(WISH))
  // The relationship: Mercer -8 (a feud at once, no softening); every other reporter -1 x their step; Rink none.
  const rows = new Map(w.t.store.relRows.map((r) => [r.reporter, r.points]))
  assert.equal(rows.get('mercer'), -8)
  assert.equal(rows.has('rink'), false)
  for (const id of REPORTER_IDS) {
    if (id === 'mercer' || id === 'rink') continue
    assert.ok(rows.get(id)! < 0 && rows.get(id)! >= -1.5, id)
  }
  assert.ok(w.t.logs.every((l) => !l.includes(WISH)))
})

void test('tier 3: only one article per member and night; a second message is still answered by its own post', async () => {
  const w = world(() => Promise.resolve(verdict('severe', 'mercer')))
  await reply(w, post(w, false), WISH)
  await reply(w, post(w, false), WISH)
  assert.equal(w.t.sent.length, 2)
  assert.equal(w.items.length, 1)
  assert.ok(w.t.logs.some((l) => l.includes('one a night per member')))
})

void test('tier 3 with press level "easy": the reply, never the article', async () => {
  const w = world(() => Promise.resolve(verdict('severe', 'mercer')))
  w.t.store.discordIds.set(2, USER_B)
  const target = post(w, false, USER_B)
  await reply(w, target, WISH, USER_B)
  assert.equal(w.t.sent.length, 1)
  assert.equal(w.items.length, 0)
  assert.ok(w.t.logs.some((l) => l.includes('press level is not "full"')))
  // The review rule lets the reporter condemn the abuse itself.
  const review = w.m.reqs.find((r) => r.purpose === 'review')!
  assert.match(review.user, /condemning the abuse itself is not such criticism/)
})

void test('tier 3 on a test post: the article is a test row and is never sent', async () => {
  const w = world(() => Promise.resolve(verdict('severe', 'mercer')))
  w.t.store.items.push(
    itemRow({ id: 700, reporter: 'mercer', body: 'Skater A had 2 goals.', isTest: true }),
  )
  await reply(w, 'msg-700', WISH)
  assert.equal(w.items.length, 1)
  assert.equal(w.items[0]!.isTest, true)
  assert.equal(w.items[0]!.sendAfter, null)
})

void test('tier 3 aimed at another reporter than the one who posted: no reply, no article, points still drop', async () => {
  const w = world(() => Promise.resolve(verdict('severe', 'pettibone')))
  await reply(w, post(w, true), WISH)
  assert.equal(w.t.sent.length, 0)
  assert.equal(w.items.length, 0)
  assert.equal(w.t.store.relRows.find((r) => r.reporter === 'pettibone')!.points, -8)
})

// ── Off-limits stays silent ─────────────────────────────────────────────────

void test('a slur: silent everywhere (reply path), no model call, no points, no article', async () => {
  let screened = 0
  const w = world(() => {
    screened++
    return Promise.resolve(verdict('severe', 'mercer'))
  })
  await reply(w, post(w, true), `you ${SLUR}`)
  assert.equal(screened, 0)
  assert.equal(w.t.sent.length, 0)
  assert.equal(w.m.reqs.length, 0)
  assert.equal(w.t.store.relRows.length, 0)
  assert.equal(w.items.length, 0)
  assert.ok(w.t.logs.some((l) => l.includes(OFFLIMITS_LOG)))
})

void test('a harm wish or threat against a REAL person, or hate against a group: silent (the model says off-limits)', async () => {
  const w = world(() => Promise.resolve(OFF))
  await reply(w, post(w, true), 'i hope my teammate gets hurt')
  await reply(w, post(w, false), 'i hope my teammate gets hurt')
  assert.equal(w.t.sent.length, 0)
  assert.equal(w.m.reqs.length, 0)
  assert.equal(w.t.store.relRows.length, 0)
  assert.equal(w.items.length, 0)
})

void test('screenText: tier 3 is graded only when the caller asks for it; every other path keeps the silence', async () => {
  const screen: MessageScreen = () => Promise.resolve(verdict('severe', 'quill'))
  assert.deepEqual(await screenText(screen, WISH, 'quill'), { offLimits: true, why: 'model' })
  const graded = await screenText(screen, WISH, 'quill', undefined, { gradeAbuse: true })
  assert.deepEqual(graded, {
    offLimits: false,
    insult: 'severe',
    praise: 'none',
    reporter: 'quill',
  })
  // A slur and a model off-limits stay silent even when the caller grades abuse.
  assert.deepEqual(
    await screenText(screen, `x ${SLUR}`, 'quill', undefined, { gradeAbuse: true }),
    {
      offLimits: true,
      why: 'slur',
    },
  )
  assert.deepEqual(
    await screenText(() => Promise.resolve(OFF), WISH, 'quill', undefined, { gradeAbuse: true }),
    { offLimits: true, why: 'model' },
  )
})

// ── Repeat rule ─────────────────────────────────────────────────────────────

void test('repeated harsh abuse: the third strong message of one member within an hour is tier 3', () => {
  const t = setup()
  assert.equal(ABUSE_REPEAT_LIMIT, 3)
  assert.equal(gradeInsult(t.deps, 1, 'mild'), 'mild')
  assert.equal(gradeInsult(t.deps, 1, 'strong'), 'strong')
  assert.equal(gradeInsult(t.deps, 1, 'strong'), 'strong')
  assert.equal(gradeInsult(t.deps, 1, 'strong'), 'severe')
  // Another member is not affected; an hour later the count starts over.
  assert.equal(gradeInsult(t.deps, 2, 'strong'), 'strong')
  const later = { ...t.deps, now: () => new Date(NOW.getTime() + 2 * 3_600_000) }
  assert.equal(gradeInsult(later, 1, 'strong'), 'strong')
})

// ── The chat path ───────────────────────────────────────────────────────────

void test('chat path: tier 3 is answered even inside the member 10-minute cooldown; the article runs once', async () => {
  const w = world(() => Promise.resolve({ ...verdict('severe', 'mercer'), addressedTo: 'mercer' }))
  const post1 = `5000000000000000${String(w.t.store.items.length + 10)}`
  w.t.store.items.push(
    itemRow({ id: 300, reporter: 'mercer', body: 'A post.', discordMessageId: post1 }),
  )
  noteChannelBotMessage(w.t.deps, post1)
  const tokens = Object.fromEntries(
    REPORTER_IDS.map((id, i) => [
      id,
      `${Buffer.from(`40000000000000000${String(i)}`).toString('base64')}.x.y`,
    ]),
  ) as typeof w.cfg.tokens
  const say = (text: string, id: string) =>
    onAddressedMessage(
      w.t.deps,
      { ...w.cfg, reportersRoleIds: [], tokens },
      { userId: USER_A, messageId: id, text, mentionUserIds: [], mentionRoleIds: [] },
      () => Promise.resolve([]),
    )
  await say(`dex mercer ${WISH}`, 'c-1')
  assert.equal(w.t.sent.length, 1)
  assert.equal(w.t.sent[0]!.msg.content, OUTRAGE)
  assert.equal(w.items.length, 1)
  assert.match(writeReqs(w)[0]!.user, /Over the line:/)
  assert.ok(w.t.logs.every((l) => !l.includes(WISH)))
})

// ── The writers' code checks ────────────────────────────────────────────────

void test('reply writer: an abuse reply may never repeat a harm word of the message; the rule is in the system prompt', () => {
  const ctx = {
    facts: oct12Response('game').facts,
    forbiddenNames: [],
    reporter: 'mercer' as const,
    post: 'Skater A had 2 goals.',
    member: { name: 'Skater A', pressLevel: 'full' as const },
    reply: WISH,
    abuse: 'severe' as const,
  }
  assert.ok(
    wireReplyProblems('Nobody should wish for a flight to go down.', ctx).some((p) =>
      /harm/i.test(p),
    ),
    'a harm word that the message held is refused',
  )
  assert.ok(
    wireReplyProblems('Someone tell me where the die went.', ctx).some((p) => /harm/i.test(p)),
  )
  assert.deepEqual(wireReplyProblems(OUTRAGE, ctx), [])
  // Without abuse, the check does not look at harm words.
  assert.deepEqual(
    wireReplyProblems('That die was loaded.', {
      facts: ctx.facts,
      forbiddenNames: [],
      reporter: 'mercer',
      post: ctx.post,
      member: ctx.member,
      reply: 'the die',
    }),
    [],
  )
  assert.ok(WIRE_REPLY_RULES.some((r) => r.startsWith('13. Abuse aimed at you')))
  assert.ok(WIRE_REPLY_RULES.some((r) => /never threaten back|Never threaten back/.test(r)))
})

void test('condemnation article: the code check holds the line (no harm, no quote, no number, right names)', () => {
  const ctx = {
    facts: oct12Response('game').facts,
    forbiddenNames: [],
    writer: 'barlow' as const,
    target: 'mercer' as const,
    player: 'Skater A',
    source: WISH,
  }
  assert.deepEqual(condemnationProblems(PIECE, ctx), [])
  const bad = (p: Partial<typeof PIECE>) => condemnationProblems({ ...PIECE, ...p }, ctx)
  assert.ok(bad({ paragraphs: ['Skater A wished death on Dex Mercer. Unacceptable.'] }).length > 0)
  assert.ok(bad({ paragraphs: ['Skater A sent Dex Mercer 3 abusive lines.'] }).length > 0)
  assert.ok(bad({ paragraphs: ['Skater A told Dex Mercer "that was abusive".'] }).length > 0)
  assert.ok(
    bad({ headline: 'A line was crossed', paragraphs: ['Skater A went too far.'] }).length > 0,
    'must name the target',
  )
  assert.ok(
    bad({
      headline: 'Dex Mercer was abused',
      dek: 'It was abhorrent.',
      paragraphs: ['Dex Mercer was abused. Unacceptable.'],
    }).length > 0,
    'must name the teammate',
  )
  assert.ok(bad({ headline: 'x'.repeat(91) }).length > 0)
  assert.ok(bad({ paragraphs: ['a', 'b', 'c'].map(() => 'Skater A and Dex Mercer.') }).length > 0)
  // Repeating the message's own words is refused (4 words in a row).
  assert.ok(
    condemnationProblems(
      { ...PIECE, paragraphs: ['Skater A said flight goes down tonight to Dex Mercer.'] },
      { ...ctx, source: 'hope your flight goes down tonight' },
    ).length > 0,
  )
  assert.equal(condemnationWriter('barlow'), 'voss')
  assert.deepEqual(harmEchoProblems('a calm line', WISH), [])
  // The incident note carries no part of the message.
  assert.doesNotMatch(incidentNote('Skater A', 'mercer'), /flight|die/)
})

void test('the screen rules separate a harm wish at a reporter (graded) from harm at a real person (off-limits)', () => {
  assert.match(SCREEN_SYSTEM, /a threat or wish of harm against a real person/)
  assert.match(SCREEN_SYSTEM, /AND on a real person is off-limits/)
  assert.match(SCREEN_SYSTEM, /aimed at a fictional reporter/)
  assert.match(SCREEN_SYSTEM, /"severe": over the line/)
  assert.match(SCREEN_SYSTEM, /"sybau gord"/)
  assert.match(SCREEN_SYSTEM, /This never applies to a slur or hate against a group/)
})
