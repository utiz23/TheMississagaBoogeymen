import test from 'node:test'
import assert from 'node:assert/strict'
import type { AnnounceRow, FoSettings } from '@eanhl/db/front-office'
import type { BotMessage } from '../bot-rest.ts'
import type { Usage } from '../news/cost.ts'
import type { ModelCall } from '../news/writer.ts'
import { WebhookOutcomeUnknownError } from '../webhook.ts'
import {
  ANNOUNCE_MAX_ATTEMPTS,
  ANNOUNCE_MAX_QUEUE,
  announceSteps,
  createAnnouncer,
  type AnnounceDeps,
} from './announce.ts'
import type { AnnounceStore, ChangeRow } from './announce-store.ts'

type Req = Parameters<ModelCall>[0]

const CHANNEL = '111111111111111111'
const THREAD = '222222222222222222'
const USAGE: Usage = { input_tokens: 1000, output_tokens: 100 }

const ON: FoSettings = {
  talksOn: true,
  goalsOn: true,
  deadlineOn: true,
  talkCapUsd: 1.25,
  monthCapUsd: 10,
  roundCap: 8,
}
const OFF = { ...ON, talksOn: false, goalsOn: false, deadlineOn: false }

const row = (over: Partial<AnnounceRow> = {}): AnnounceRow => ({
  id: 1,
  playerId: 10,
  clubSeasonId: 1,
  origin: 'talks',
  mode: 'self',
  executedContractId: 100,
  executedAt: '2027-01-05T18:00:00.000Z',
  acceptedBy: 'player',
  threadId: THREAD,
  announcedAt: '2027-01-05T18:00:05.000Z',
  deal: { contractType: 'one-way', capHit: 4_000_000, lengthYears: 3, signedSeasonId: 1 },
  gamertag: 'gt_player_a',
  name: 'Player A',
  pressLevel: 'full',
  ...over,
})

const change = (over: Partial<ChangeRow> = {}): ChangeRow => ({
  id: 5,
  playerId: 10,
  kind: 'overridden',
  threadId: THREAD,
  gamertag: 'gt_player_a',
  name: 'Player A',
  pressLevel: 'full',
  deal: { contractType: 'one-way', capHit: 5_500_000, lengthYears: 2 },
  ...over,
})

interface Sent {
  who: string
  to: string
  content: string
}

interface Rig {
  deps: AnnounceDeps
  sent: Sent[]
  logs: string[]
  audits: { kind: string; target: string; summary: string }[]
  reqs: Req[]
  recorded: unknown[]
  clock: { t: number }
  /** Rows the next claims return. */
  rows: AnnounceRow[]
  changes: ChangeRow[]
  claims: { n: number }
  fail: { ray: number; hal: number; barlow: number; unknown: boolean; claim: boolean }
  model: { down: boolean; barlowText: (req: Req) => string }
}

/** The text of every Barlow request's sheet names the players; the fake model reads them back. */
function barlowText(req: Req): string {
  const names = [...req.user.matchAll(/"name":"([^"]+)"/g)].map((m) => m[1] ?? '')
  const caps = [...req.user.matchAll(/"capText":"([^"]+)"/g)].map((m) => m[1] ?? '')
  const types = [...req.user.matchAll(/"typeText":"([^"]+)"/g)].map((m) => m[1] ?? '')
  const terms = [...req.user.matchAll(/"termText":"([^"]+)"/g)].map((m) => m[1] ?? '')
  const lines = names.map(
    (n, i) => `${n}: ${types[i] ?? ''}, ${caps[i] ?? ''} a season, ${terms[i] ?? ''}.`,
  )
  return names.length === 1
    ? `The front office negotiated it and the player accepted. ${lines[0] ?? ''}`
    : `The front office signed its deadline deals. ${lines.join(' ')}`
}

function rig(opts: { store?: Partial<AnnounceStore>; rosterNames?: string[] } = {}): Rig {
  const sent: Sent[] = []
  const logs: string[] = []
  const audits: Rig['audits'] = []
  const reqs: Req[] = []
  const recorded: unknown[] = []
  const clock = { t: Date.parse('2027-01-05T18:01:00.000Z') }
  const claims = { n: 0 }
  const r: Rig = {
    deps: undefined as unknown as AnnounceDeps,
    sent,
    logs,
    audits,
    reqs,
    recorded,
    clock,
    rows: [],
    changes: [],
    claims,
    fail: { ray: 0, hal: 0, barlow: 0, unknown: false, claim: false },
    model: { down: false, barlowText },
  }
  const store: AnnounceStore = {
    claimAnnouncements: async (limit) => {
      claims.n++
      if (r.fail.claim) throw new Error('db down')
      return r.rows.splice(0, limit)
    },
    claimChanges: async (limit) => r.changes.splice(0, limit),
    recordSpend: async (s) => {
      recorded.push(s)
    },
    recordNewsUsage: async (u) => {
      recorded.push(u)
    },
    getSettings: async () => ON,
    spentOnRef: async () => 0,
    spentSince: async () => 0,
    newsMonthSpend: async () => ({ usd: 0, limitUsd: 100 }),
    audit: async (e) => {
      audits.push(e)
    },
    ...opts.store,
  }
  const call: ModelCall = async (req) => {
    reqs.push(req)
    if (r.model.down) throw new Error('model down')
    const json =
      req.purpose === 'review'
        ? { ok: true, problems: [] }
        : req.system.includes('SIGNING WRITE-UP RULES')
          ? { post: r.model.barlowText(req) }
          : { line: lineFor(req) }
    return { json, refused: false, model: 'claude-sonnet-5-5', usage: USAGE }
  }
  r.deps = {
    store,
    ops: {
      send: async (bot, to, msg: BotMessage) => {
        const k = bot === 'ray' ? 'ray' : 'hal'
        if (r.fail[k] > 0) {
          r.fail[k]--
          throw new Error('Discord bot HTTP 500')
        }
        sent.push({ who: bot, to, content: msg.content })
        return 'm1'
      },
    },
    sendBarlow: async (to, msg) => {
      if (r.fail.barlow > 0) {
        r.fail.barlow--
        if (r.fail.unknown) throw new WebhookOutcomeUnknownError('outcome unknown')
        throw new Error('Discord bot HTTP 500')
      }
      sent.push({ who: 'barlow', to, content: msg.content })
      return 'm2'
    },
    channelId: CHANNEL,
    call,
    ...(opts.rosterNames === undefined ? {} : { rosterNames: async () => opts.rosterNames ?? [] }),
    log: (m) => logs.push(m),
    now: () => new Date(clock.t),
    roundupQuietMs: 60_000,
    backoffMs: 60_000,
  }
  return r
}

/** What the fake model writes for a Ray, Hal or undo line, read back from the prompt. */
function lineFor(req: Req): string {
  const user = req.user
  const name = /Player: "([^"]+)"/.exec(user)?.[1] ?? 'Player A'
  if (/Character: Hal Brennan/.test(user))
    return `A toast to ${name}. The club is built on players like this.`
  const money = /Signed deal: (\w+-way), (\$[\d.]+[MK]) a season, (\d+) seasons?/.exec(user)
  if (money !== null)
    return `${name} is signed: ${money[2] ?? ''} a season for ${money[3] ?? ''} seasons.`
  return `${name} is signed.`
}

const advance = (r: Rig, ms: number): void => {
  r.clock.t += ms
}

void test('an executed talk deal is announced once: Ray in the thread, Barlow in the channel; a second pass posts nothing', async () => {
  const r = rig()
  r.rows.push(row())
  const a = createAnnouncer(r.deps)
  await a.run(ON)
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => [s.who, s.to]),
    [
      ['ray', THREAD],
      ['barlow', CHANNEL],
    ],
  )
  assert.match(r.sent[0]?.content ?? '', /Player A is signed: \$4M a season for 3 seasons/)
  // the model line ends with the closing sentence, added by code (the Barlow write-up has none)
  assert.match(r.sent[0]?.content ?? '', /The deal is live and these talks are closed\.$/)
  assert.doesNotMatch(r.sent[1]?.content ?? '', /talks are closed/)
  assert.match(r.sent[1]?.content ?? '', /Player A: One-way, \$4M a season, 3 seasons/)
  assert.equal(a.pending(), 0)
  assert.equal(r.claims.n, 2)
})

void test('names: Ray, Hal and Barlow, an undo and an override use the site name; the gamertag is in no prompt and no post', async () => {
  const r = rig()
  const a = createAnnouncer(r.deps)
  r.rows.push(
    row({
      deal: { contractType: 'one-way', capHit: 12_000_000, lengthYears: 3, signedSeasonId: 1 },
    }),
  )
  r.changes.push(change({ id: 5 }), change({ id: 6, kind: 'reversed', deal: null }))
  await a.run(ON)
  await a.run(ON)
  assert.ok(r.sent.length >= 4)
  assert.ok(r.sent.some((s) => s.who === 'hal'))
  assert.ok(r.sent.some((s) => s.who === 'barlow'))
  for (const s of r.sent) {
    assert.ok(!s.content.includes('gt_player_a'), `${s.who}: ${s.content}`)
    assert.ok(s.content.includes('Player A'), `${s.who}: ${s.content}`)
  }
  for (const q of r.reqs) assert.ok(!`${q.system}\n${q.user}`.includes('gt_player_a'))
})

void test('the claim is made before the post and nothing is posted for a row that is not claimed', async () => {
  const order: string[] = []
  const r = rig()
  const claim = r.deps.store.claimAnnouncements
  r.deps.store.claimAnnouncements = async (n) => {
    order.push('claim')
    r.rows.push(row())
    return claim(n)
  }
  const send = r.deps.ops.send
  r.deps.ops.send = async (...args) => {
    order.push('send')
    return send(...args)
  }
  const a = createAnnouncer(r.deps)
  await a.run(ON)
  assert.equal(order[0], 'claim')
  assert.ok(order.includes('send'))
  const empty = rig()
  await createAnnouncer(empty.deps).run(ON)
  assert.equal(empty.sent.length, 0, 'no claimed row, no post')
})

void test('a talk with no thread is announced in the channel', async () => {
  const r = rig()
  r.rows.push(row({ threadId: null }))
  await createAnnouncer(r.deps).run(ON)
  assert.equal(r.sent[0]?.to, CHANNEL)
})

void test('Hal toasts a deal of $10M or more once, in the thread; a smaller deal gets no toast', async () => {
  const big = rig()
  big.rows.push(
    row({
      deal: { contractType: 'one-way', capHit: 10_000_000, lengthYears: 2, signedSeasonId: 1 },
    }),
  )
  await createAnnouncer(big.deps).run(ON)
  assert.deepEqual(
    big.sent.map((s) => [s.who, s.to]),
    [
      ['ray', THREAD],
      ['hal', THREAD],
      ['barlow', CHANNEL],
    ],
  )
  const small = rig()
  small.rows.push(
    row({
      deal: { contractType: 'one-way', capHit: 9_975_000, lengthYears: 2, signedSeasonId: 1 },
    }),
  )
  await createAnnouncer(small.deps).run(ON)
  assert.ok(!small.sent.some((s) => s.who === 'hal'))
})

void test('"Leave me out": nothing is posted for a talk deal, an undo or an override, and no log line names him', async () => {
  const r = rig()
  r.rows.push(row({ pressLevel: 'out', gamertag: 'Hidden Hank' }))
  r.changes.push(change({ kind: 'reversed', pressLevel: 'out', gamertag: 'Hidden Hank' }))
  r.changes.push(change({ id: 6, pressLevel: 'out', gamertag: 'Hidden Hank' }))
  await createAnnouncer(r.deps).run(ON)
  assert.equal(r.sent.length, 0)
  assert.equal(r.reqs.length, 0, 'no model call about him')
  assert.ok(!r.logs.join('\n').includes('Hidden Hank'))
})

void test('"Go easy" is announced like anyone else; the level reaches the line brief', async () => {
  const r = rig()
  r.rows.push(row({ pressLevel: 'easy' }))
  await createAnnouncer(r.deps).run(ON)
  assert.equal(r.sent.length, 2)
  const rayReq = r.reqs.find((q) => q.purpose === 'write' && /Character: Ray/.test(q.user))
  assert.match(rayReq?.user ?? '', /treated gently/)
})

void test('the switches: talk work waits while talks_on is OFF and posts when it comes on; nothing is lost', async () => {
  const r = rig()
  r.rows.push(row())
  const a = createAnnouncer(r.deps)
  await a.run({ ...OFF, deadlineOn: true })
  assert.equal(r.sent.length, 0)
  assert.equal(a.pending(), 1)
  await a.run(ON)
  assert.equal(r.sent.length, 2)
})

void test('an undo is announced by Ray with a fixed line and no model call; it names no terms', async () => {
  const r = rig()
  r.changes.push(change({ kind: 'reversed', deal: null }))
  await createAnnouncer(r.deps).run(ON)
  assert.deepEqual(
    r.sent.map((s) => [s.who, s.to]),
    [['ray', THREAD]],
  )
  assert.match(r.sent[0]?.content ?? '', /put Player A's earlier deal back in place/)
  assert.match(r.sent[0]?.content ?? '', /These talks are closed for this season\.$/)
  assert.equal(r.reqs.length, 0)
})

void test('an override is announced by Ray with the new terms; the operator reason is in no prompt and no post', async () => {
  const r = rig()
  const withReason = {
    ...change(),
    overrideNote: 'SENTINEL-REASON-77',
    ended_reason: 'SENTINEL-ENDED',
  }
  r.changes.push(withReason)
  await createAnnouncer(r.deps).run(ON)
  assert.equal(r.sent.length, 1)
  assert.equal(r.sent[0]?.who, 'ray')
  assert.match(r.sent[0]?.content ?? '', /\$5\.5M/)
  assert.match(r.sent[0]?.content ?? '', /The new deal is live and these talks are closed\.$/)
  const everything = JSON.stringify([r.reqs, r.sent, r.recorded, r.logs])
  assert.ok(!everything.includes('SENTINEL'), 'no private value anywhere')
  // an override line is not Barlow's write-up: the GM edit has no negotiated talk to write up
  assert.ok(!r.sent.some((s) => s.who === 'barlow'))
})

void test('an override with no deal on record posts nothing', async () => {
  const r = rig()
  r.changes.push(change({ deal: null }))
  await createAnnouncer(r.deps).run(ON)
  assert.equal(r.sent.length, 0)
})

void test('default deals: no single posts; ONE roundup after a quiet minute names every deal with its exact terms', async () => {
  const r = rig()
  const a = createAnnouncer(r.deps)
  r.rows.push(
    row({
      id: 1,
      origin: 'default',
      acceptedBy: 'sully_default',
      gamertag: 'gt_player_a',
      name: 'Player A',
      threadId: null,
      deal: { contractType: 'one-way', capHit: 4_250_000, lengthYears: 3, signedSeasonId: 1 },
    }),
    row({
      id: 2,
      origin: 'default',
      acceptedBy: 'sully_default',
      gamertag: 'gt_player_b',
      name: 'Player B',
      threadId: null,
      deal: { contractType: 'two-way', capHit: 850_000, lengthYears: 1, signedSeasonId: 1 },
    }),
  )
  await a.run(ON)
  assert.equal(r.sent.length, 0, 'not yet: more may come')
  advance(r, 15_000)
  r.rows.push(
    row({
      id: 3,
      origin: 'default',
      acceptedBy: 'sully_default',
      gamertag: 'gt_player_c',
      name: 'Player C',
      threadId: null,
      deal: { contractType: 'one-way', capHit: 12_000_000, lengthYears: 5, signedSeasonId: 1 },
    }),
    row({
      id: 4,
      origin: 'default',
      acceptedBy: 'sully_default',
      gamertag: 'gt_player_d',
      name: 'Player D',
      threadId: null,
      deal: { contractType: 'one-way', capHit: 6_500_000, lengthYears: 2, signedSeasonId: 1 },
    }),
  )
  await a.run(ON)
  advance(r, 59_000)
  await a.run(ON)
  assert.equal(r.sent.length, 0, 'the quiet minute counts from the last deal')
  advance(r, 2_000)
  await a.run(ON)
  await a.run(ON)
  assert.equal(r.sent.length, 1)
  assert.equal(r.sent[0]?.who, 'barlow')
  assert.equal(r.sent[0]?.to, CHANNEL)
  const text = r.sent[0]?.content ?? ''
  for (const part of [
    'Player A: One-way, $4.25M a season, 3 seasons',
    'Player B: 2-way deal, $850K a season, 1 season',
    'Player C: One-way, $12M a season, 5 seasons',
    'Player D: One-way, $6.5M a season, 2 seasons',
  ]) {
    assert.ok(text.includes(part), part)
  }
  const prompt = r.reqs.find((q) => q.purpose === 'write')?.user ?? ''
  assert.match(prompt, /"frontOffice":false/, 'four deals never collapse into one line')
  assert.ok(
    !/model|range|ceiling|snapshot/i.test(JSON.stringify(prompt.match(/\{[\s\S]*\}/)?.[0] ?? '')),
  )
})

void test('the roundup leaves out a "Leave me out" player and is not posted at all when every default deal is his', async () => {
  const r = rig()
  r.rows.push(
    row({ id: 1, origin: 'default', gamertag: 'Hidden Hank', pressLevel: 'out', threadId: null }),
    row({
      id: 2,
      origin: 'default',
      gamertag: 'gt_player_b',
      name: 'Player B',
      threadId: null,
      deal: { contractType: 'two-way', capHit: 850_000, lengthYears: 1, signedSeasonId: 1 },
    }),
  )
  const a = createAnnouncer(r.deps)
  await a.run(ON)
  advance(r, 61_000)
  await a.run(ON)
  assert.equal(r.sent.length, 1)
  assert.ok(!r.sent[0]?.content.includes('Hidden Hank'))
  assert.ok(!JSON.stringify(r.reqs).includes('Hidden Hank'))

  const only = rig()
  only.rows.push(
    row({ id: 1, origin: 'default', gamertag: 'Hidden Hank', pressLevel: 'out', threadId: null }),
  )
  const b = createAnnouncer(only.deps)
  await b.run(ON)
  advance(only, 61_000)
  await b.run(ON)
  assert.equal(only.sent.length, 0)
  assert.equal(b.pending(), 0)
})

void test('the roundup waits for deadline_on; talk posts do not wait for it', async () => {
  const r = rig()
  r.rows.push(row({ id: 1, origin: 'default', threadId: null }), row({ id: 2, origin: 'talks' }))
  const a = createAnnouncer(r.deps)
  const talksOnly = { ...ON, deadlineOn: false }
  await a.run(talksOnly)
  advance(r, 61_000)
  await a.run(talksOnly)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray', 'barlow'],
    'only the talk deal',
  )
  await a.run(ON)
  assert.equal(r.sent.length, 3, 'the roundup follows when deadline_on is ON')
})

void test('a failed post is retried later with a wait, only the steps not yet posted, and the written line is kept', async () => {
  const r = rig()
  r.fail.barlow = 1
  r.rows.push(row())
  const a = createAnnouncer(r.deps)
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray'],
    'Ray posted, Barlow failed',
  )
  const writes = r.reqs.filter((q) => q.purpose === 'write').length
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray'],
    'the wait has not passed',
  )
  advance(r, 61_000)
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray', 'barlow'],
    'Ray is not posted twice',
  )
  assert.equal(
    r.reqs.filter((q) => q.purpose === 'write').length,
    writes,
    'no second model call for the retry',
  )
  assert.equal(a.pending(), 0)
})

void test('after the last try the work is parked: one audit line, one log line, no more tries, no name', async () => {
  const r = rig()
  r.fail.ray = 99
  r.rows.push(row({ gamertag: 'Player A' }))
  const a = createAnnouncer(r.deps)
  for (let i = 0; i < ANNOUNCE_MAX_ATTEMPTS + 3; i++) {
    await a.run(ON)
    advance(r, 10 * 60_000)
  }
  assert.equal(r.sent.length, 0)
  assert.equal(r.audits.length, 1)
  assert.equal(r.audits[0]?.kind, 'fo_announce_parked')
  assert.match(r.audits[0]?.summary ?? '', /parked after 4 failed tries; not posted: ray, barlow/)
  assert.ok(!JSON.stringify(r.audits).includes('Player A'))
  assert.ok(r.logs.some((l) => /parked after 4 tries/.test(l)))
  assert.equal(a.pending(), 0)
  assert.equal(r.fail.ray, 99 - ANNOUNCE_MAX_ATTEMPTS, 'exactly the allowed number of tries')
})

void test('a send with an unknown outcome is never retried', async () => {
  const r = rig()
  r.fail.barlow = 1
  r.fail.unknown = true
  r.rows.push(row())
  const a = createAnnouncer(r.deps)
  await a.run(ON)
  advance(r, 10 * 60_000)
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray'],
  )
  assert.equal(a.pending(), 0)
  assert.ok(r.logs.some((l) => /outcome unknown, not retried/.test(l)))
})

void test('a failing writer falls back to templates and the posts still go out', async () => {
  const r = rig()
  r.model.down = true
  r.rows.push(row())
  await createAnnouncer(r.deps).run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray', 'barlow'],
  )
  assert.equal(
    r.sent[0]?.content,
    'We have a deal. Player A is signed at $4M a season for 3 seasons. The deal is live and these talks are closed.',
  )
  assert.equal(
    r.sent[1]?.content,
    'Signed by the front office: Player A: One-way, $4M a season, 3 seasons.',
  )
})

void test('money out (month cap spent): templates, no model call, and the announcement is not blocked', async () => {
  const r = rig({ store: { spentSince: async () => 99 } })
  r.rows.push(row())
  await createAnnouncer(r.deps).run(ON)
  assert.equal(r.reqs.length, 0)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray', 'barlow'],
  )
})

void test('model calls are recorded as announce spend with no talk id', async () => {
  const r = rig()
  r.rows.push(row())
  await createAnnouncer(r.deps).run(ON)
  const spend = r.recorded.filter((x) => (x as { kind?: string }).kind !== undefined) as {
    kind: string
    refId: number | null
  }[]
  assert.ok(spend.length >= 4, 'Ray write and review, Barlow write and review')
  assert.ok(spend.every((s) => s.kind === 'announce' && s.refId === null))
})

void test('with a one-transaction store, every model call writes both rows through recordSpendAndUsage and none through the two-statement path', async () => {
  const both: { kind: string; refId: number | null }[] = []
  const r = rig({
    store: {
      recordSpendAndUsage: (a) => {
        both.push({ kind: a.kind, refId: a.refId })
        return Promise.resolve()
      },
    },
  })
  r.rows.push(row())
  await createAnnouncer(r.deps).run(ON)
  assert.ok(both.length >= 4, 'Ray write and review, Barlow write and review')
  assert.ok(both.every((s) => s.kind === 'announce' && s.refId === null))
  assert.deepEqual(r.recorded, [], 'recordSpend and recordNewsUsage were not used')
})

void test('a claim that fails is logged and the pass goes on with the work it has', async () => {
  const r = rig()
  r.rows.push(row())
  const a = createAnnouncer(r.deps)
  r.fail.claim = true
  await a.run(ON)
  assert.ok(r.logs.some((l) => /claim failed/.test(l)))
  assert.equal(r.sent.length, 0)
  r.fail.claim = false
  await a.run(ON)
  assert.equal(r.sent.length, 2)
})

void test('the queue is bounded: while it is full no more is claimed', async () => {
  const r = rig()
  r.fail.ray = 1_000_000
  const a = createAnnouncer({ ...r.deps, maxAttempts: 1_000_000 })
  for (let i = 0; i < ANNOUNCE_MAX_QUEUE + 5; i++) r.rows.push(row({ id: i + 1 }))
  // 10 are claimed per pass
  for (let i = 0; i < 8; i++) {
    await a.run(ON)
    advance(r, 1)
  }
  assert.equal(a.pending(), ANNOUNCE_MAX_QUEUE)
  assert.ok(r.logs.some((l) => /queue is full/.test(l)))
})

void test('announceSteps: a talk step on talks_on and a deadline step on deadline_on, both calling one announcer; null before start', async () => {
  const seen: FoSettings[] = []
  const steps = announceSteps(() => ({
    run: async (s) => {
      seen.push(s)
    },
    pending: () => 0,
  }))
  assert.deepEqual(
    steps.map((s) => [s.name, s.needs]),
    [
      ['announce', 'talksOn'],
      ['announce-deadline', 'deadlineOn'],
    ],
  )
  await steps[0]?.run(ON)
  assert.equal(seen.length, 1)
  const idle = announceSteps(() => null)
  await idle[0]?.run(ON)
})

void test('Barlow sender: only the configured channel, his own token, no token in an error; no token env means no sender', async () => {
  const { createBarlowSender, barlowSenderFromEnv } = await import('./announce.ts')
  const calls: { url: string; auth: string | null }[] = []
  const fetchImpl = (async (url: string, init: RequestInit) => {
    calls.push({ url, auth: new Headers(init.headers).get('authorization') })
    return new Response(JSON.stringify({ id: 'm9' }), { status: 200 })
  }) as unknown as typeof fetch
  const send = createBarlowSender({ token: 'SECRET-TOKEN', channelId: CHANNEL, fetchImpl })
  assert.equal(await send(CHANNEL, { content: 'x', allowed_mentions: { parse: [] } }), 'm9')
  assert.equal(calls[0]?.auth, 'Bot SECRET-TOKEN')
  await assert.rejects(
    () => send(THREAD, { content: 'x', allowed_mentions: { parse: [] } }),
    (e: Error) => e.name === 'FoTargetError' && !e.message.includes('SECRET'),
  )
  assert.equal(calls.length, 1, 'a thread target sends nothing')
  assert.equal(barlowSenderFromEnv({}, CHANNEL), undefined)
  assert.equal(barlowSenderFromEnv({ FO_TOKEN_BARLOW: '  ' }, CHANNEL), undefined)
  assert.equal(typeof barlowSenderFromEnv({ FO_TOKEN_BARLOW: 't' }, CHANNEL), 'function')
})

void test('without a Barlow sender the announcer logs one line at start (also for a talk deal, which has no roundup)', async () => {
  const r = rig()
  r.deps.sendBarlow = undefined
  r.rows.push(row({ id: 1 }))
  const a = createAnnouncer(r.deps)
  assert.equal(r.logs.filter((l) => l.includes('FO_TOKEN_BARLOW')).length, 1)
  await a.run(ON)
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray'],
  )
  assert.equal(r.logs.filter((l) => l.includes('FO_TOKEN_BARLOW')).length, 1)
  const withBarlow = rig()
  createAnnouncer(withBarlow.deps)
  assert.equal(withBarlow.logs.filter((l) => l.includes('FO_TOKEN_BARLOW')).length, 0)
})

void test('without a Barlow sender Ray still announces; no write-up and no roundup, one log line', async () => {
  const r = rig()
  r.deps.sendBarlow = undefined
  r.rows.push(row({ id: 1 }))
  r.rows.push(row({ id: 2, origin: 'default', threadId: null }))
  const a = createAnnouncer(r.deps)
  await a.run(ON)
  advance(r, 61_000)
  await a.run(ON)
  assert.deepEqual(
    r.sent.map((s) => s.who),
    ['ray'],
  )
  assert.ok(r.logs.some((l) => /no Barlow token/.test(l)))
  assert.equal(a.pending(), 0)
})
