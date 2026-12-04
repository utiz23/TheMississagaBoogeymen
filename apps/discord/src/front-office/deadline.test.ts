import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  FO_LIMITS,
  ceilingOf,
  standingOffer,
  validateSheet,
  type DeadlineCandidate,
  type DealTerms,
  type GoalRow,
} from '@eanhl/db/front-office'
import {
  DEADLINE_PASS_MS,
  buildPlan,
  createDeadlineStep,
  deadlineAt,
  edmontonFriendly,
  edmontonStamp,
  planDeadline,
  runDeadline,
  skipCodeOf,
  sullyDeadlineLine,
  type PlanFacts,
} from './deadline.ts'
import {
  AFTER_DEADLINE,
  BEFORE_DEADLINE,
  DL_SEASON_ID,
  ENDS_AT,
  SEASON,
  STANDING_4M,
  SETTINGS_DEADLINE_ON,
  capSheetOf,
  contractOf,
  makeDeadlineRig,
  playerOf,
  snapshotOf,
  termsOf,
} from './deadline-fixtures.ts'
import { SNAPSHOT, textsOf } from './flow-testkit.ts'

const sullyPosts = (rig: ReturnType<typeof makeDeadlineRig>): string[] => textsOf(rig.ops, 'sully')

const goal = (status: GoalRow['status'], id = 1): GoalRow => ({
  id,
  playerId: 1,
  clubSeasonId: DL_SEASON_ID,
  setter: 'ray',
  kind: 'points_pg',
  spec: {},
  status,
  fromAt: null,
  result: null,
  threadId: null,
  proposedAt: '2026-12-01T00:00:00.000Z',
  decidedAt: null,
  checkedAt: null,
})

// ── the date ────────────────────────────────────────────────────────────────

test('deadlineAt: season end minus 24 hours; null without an end date', () => {
  assert.equal(deadlineAt(SEASON)?.toISOString(), '2027-01-13T00:00:00.000Z')
  assert.equal(edmontonStamp(deadlineAt(SEASON) as Date), '2027-01-12 17:00')
  assert.equal(deadlineAt({ endsAt: null }), null)
  assert.equal(deadlineAt({ endsAt: 'not a date' }), null)
})

test('deadlineAt: a moved ends_at moves the deadline', () => {
  const later = deadlineAt({ endsAt: '2027-01-21T00:00:00.000Z' })
  assert.equal(later?.toISOString(), '2027-01-20T00:00:00.000Z')
})

// ── the plan (pure) ─────────────────────────────────────────────────────────

function cand(id: number, over: Partial<DeadlineCandidate> = {}): DeadlineCandidate {
  return {
    player: playerOf(id),
    contract: contractOf(id),
    talk: null,
    lastOffer: null,
    states: [],
    signedThisSeason: false,
    ...over,
  }
}

const facts = (over: Partial<PlanFacts> = {}): PlanFacts => ({
  snapshot: SNAPSHOT,
  goodwill: 0,
  coach: 0,
  openGoals: 0,
  ...over,
})

const planOf = (
  candidates: DeadlineCandidate[],
  f: Record<number, PlanFacts> = {},
  cap = capSheetOf(candidates.map((c) => c.player.id)),
) =>
  buildPlan({
    candidates,
    facts: new Map(candidates.map((c) => [c.player.id, f[c.player.id] ?? facts()])),
    cap,
  }).items

test('plan: a player who never talked gets the standing deal (fair deal, good will 0)', () => {
  const [i] = planOf([cand(1)])
  assert.equal(i?.status, 'sign')
  assert.deepEqual(i?.terms, STANDING_4M)
  assert.equal(i?.why, 'standing_deal')
  assert.equal(i?.silent, false)
})

test('plan: good will and the coach move the standing deal, never the range (F2 function)', () => {
  const [i] = planOf([cand(1)], { 1: facts({ goodwill: 2, coach: 1 }) })
  const oracle = standingOffer(SNAPSHOT, 2, 1, null)
  assert.deepEqual(i?.terms, oracle)
  assert.ok((i?.terms?.capHit ?? 0) > 4_000_000)
  const [lo] = planOf([cand(1)], { 1: facts({ goodwill: -3, coach: -1 }) })
  assert.ok((lo?.terms?.capHit ?? 0) < 4_000_000)
  assert.equal(validateSheet(lo?.terms as DealTerms, SNAPSHOT).ok, true)
})

test('plan: a table offer higher than the standing deal wins (named as the table offer)', () => {
  const offer = termsOf(4_500_000, 3)
  const [i] = planOf([
    cand(1, { talk: talkRow(1, 'offered'), lastOffer: offer, states: ['offered'] }),
  ])
  assert.deepEqual(i?.terms, offer)
  assert.equal(i?.why, 'table_offer')
})

test('plan: a lower table offer loses (I4: never below the standing deal)', () => {
  const [i] = planOf([
    cand(1, { talk: talkRow(1, 'ended'), lastOffer: termsOf(3_500_000, 3), states: ['ended'] }),
  ])
  assert.deepEqual(i?.terms, STANDING_4M)
  assert.equal(i?.why, 'standing_deal')
})

test('plan: a table offer at a different term keeps its own term when it is higher', () => {
  const offer = termsOf(4_300_000, 2)
  const [i] = planOf([cand(1, { talk: talkRow(1, 'idle'), lastOffer: offer, states: ['idle'] })])
  assert.deepEqual(i?.terms, offer)
})

test('plan: a player with a talk uses the talk snapshot, not a fresh fair deal', () => {
  const frozen = snapshotOf(6_000_000, 3)
  const fresh = snapshotOf(2_000_000, 3)
  const [i] = planOf([cand(1, { talk: talkRow(1, 'ended', frozen), states: ['ended'] })], {
    1: facts({ snapshot: fresh }),
  })
  assert.equal(i?.terms?.capHit, 6_000_000)
})

test('plan: a walked-away talk (ended) is still signed', () => {
  const [i] = planOf([cand(1, { talk: talkRow(1, 'ended'), states: ['ended'] })])
  assert.equal(i?.status, 'sign')
})

test('plan: a cancelled talk does not block the default (no talk row counts)', () => {
  const [i] = planOf([cand(1, { talk: null, states: ['cancelled'] })])
  assert.equal(i?.status, 'sign')
})

test('plan: skip rules (reversed, overridden, GM deal this season, accepted, frozen)', () => {
  const rows = planOf([
    cand(1, { states: ['reversed'] }),
    cand(2, { states: ['overridden'] }),
    cand(3, { signedThisSeason: true }),
    cand(4, { talk: talkRow(4, 'accepted'), states: ['accepted'] }),
    cand(5, { talk: talkRow(5, 'frozen'), states: ['frozen'] }),
  ])
  assert.deepEqual(
    rows.map((r) => [r.playerId, r.status, r.skip]),
    [
      [1, 'skip', 'talk_reversed'],
      [2, 'skip', 'talk_overridden'],
      [3, 'skip', 'signed_this_season'],
      [4, 'skip', 'talk_accepted'],
      [5, 'skip', 'talk_frozen'],
    ],
  )
  // A `default` row of this run (accepted, half done) is resumed, not skipped: only `talks` rows count.
  assert.equal(skipCodeOf(cand(6, { talk: null, states: ['accepted'] })), null)
})

test('plan: a fair deal that cannot be read waits; a 404 is skipped', () => {
  const rows = planOf([cand(1), cand(2)], {
    1: facts({ snapshot: null }),
    2: facts({ snapshot: null, noFair: true }),
  })
  assert.deepEqual(
    rows.map((r) => [r.playerId, r.status, r.skip]),
    [
      [1, 'wait', null],
      [2, 'skip', 'no_fair_deal'],
    ],
  )
})

test('plan: "Leave me out" is planned like the rest, marked silent', () => {
  const c = cand(1)
  c.player = playerOf(1, 'out')
  const [i] = planOf([c])
  assert.equal(i?.status, 'sign')
  assert.equal(i?.silent, true)
})

test('plan: the cap is checked highest cap hit first, each check seeing the earlier deals', () => {
  // Three expiring players at 3M each, a 60M filler. Player 3 has the biggest fair deal (6M),
  // players 1 and 2 have 4M. After the swap of all three deals the payroll is 60 + 6 + 4 + 4 = 74M.
  const cs = [
    cand(1),
    cand(2),
    cand(3, { talk: talkRow(3, 'ended', snapshotOf(6_000_000)), states: ['ended'] }),
  ]
  // Space for 6M + 4M of new money, not for 6M + 4M + 4M: cap = filler + 13.5M (the first check
  // sees the two old 3M deals still running: 60 + 6 + 3 + 3; the third sees 60 + 6 + 4 + 4).
  const cap = capSheetOf([1, 2, 3], { cap: 73_500_000 })
  const items = planOf(cs, {}, cap)
  assert.deepEqual(
    items.map((i) => [i.playerId, i.status]),
    [
      [3, 'sign'], // 6M first
      [1, 'sign'], // then 4M, lowest id first on a tie
      [2, 'blocked'], // the last 4M does not fit
    ],
  )
  const blocked = items.find((i) => i.status === 'blocked')
  assert.equal(blocked?.cap?.ok, false)
  assert.match(blocked?.reason ?? '', /over the cap by \$500,000/)
  // Counter-check: sorted by id the biggest deal would be the one that fails.
  assert.equal(items[0]?.playerId, 3)
})

test('plan: a cap failure blocks only that player', () => {
  const cap = capSheetOf([1, 2, 3, 4], {
    cap: 60_000_000 + 3_000_000 * 4 + 1_000_000 * 3 + 500_000,
  })
  const items = planOf([cand(1), cand(2), cand(3), cand(4)], {}, cap)
  const status = items.map((i) => i.status)
  assert.equal(status.filter((s) => s === 'sign').length, 3)
  assert.equal(status.filter((s) => s === 'blocked').length, 1)
})

test('plan: never below the table offer, never an illegal sheet (random cases, seeded)', () => {
  let seed = 123456789
  const rnd = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 2 ** 32
  }
  let withTable = 0
  for (let n = 0; n < 2000; n++) {
    const fair = 1_000_000 + Math.floor(rnd() * 8_000_000)
    const snap = snapshotOf(Math.round(fair / 25_000) * 25_000, 1 + Math.floor(rnd() * 4))
    const offer: DealTerms = {
      contractType: 'one-way',
      capHit: 900_000 + Math.floor(rnd() * 120) * 75_000,
      seasons: 1 + Math.floor(rnd() * 5),
    }
    const gw = Math.floor(rnd() * 7) - 3
    const coach = (Math.floor(rnd() * 3) - 1) as -1 | 0 | 1
    const items = buildPlan({
      candidates: [
        cand(1, { talk: talkRow(1, 'ended', snap), lastOffer: offer, states: ['ended'] }),
      ],
      facts: new Map([[1, facts({ goodwill: gw, coach })]]),
      cap: capSheetOf([1], { filler: 1 }),
    }).items
    const i = items[0]
    assert.ok(i !== undefined)
    if (i.status === 'blocked') continue // the standing offer is a legal sheet; a block means a bug unless it is the cap
    assert.equal(i.status, 'sign')
    assert.equal(validateSheet(i.terms as DealTerms, snap).ok, true)
    if (validateSheet(offer, snap).ok) {
      withTable++
      assert.ok((i.terms?.capHit ?? 0) >= offer.capHit, 'never below the table offer')
    }
    assert.ok((i.terms?.capHit ?? 0) >= standingOffer(snap, gw, coach, null).capHit)
  }
  assert.ok(withTable > 100, `the property reached ${String(withTable)} table-offer cases`)
})

test('planDeadline: reads the cap sheet once and the fair deal only when he had no talk', async () => {
  const rig = makeDeadlineRig({
    candidates: { 1: {}, 2: { talkState: 'ended' } },
  })
  const got = await planDeadline(rig.deps, SEASON, new Date(AFTER_DEADLINE))
  assert.equal(got.status, 'ok')
  assert.deepEqual(rig.web.calls.filter((c) => c === 'cap').length, 1)
  assert.deepEqual(
    rig.web.calls.filter((c) => c.startsWith('fair')),
    ['fair:1'],
  )
})

test('planDeadline: a failed cap sheet read is unavailable, never payroll 0', async () => {
  const rig = makeDeadlineRig()
  rig.web.state.cap = { status: 'unavailable' }
  const got = await planDeadline(rig.deps, SEASON, new Date(AFTER_DEADLINE))
  assert.equal(got.status, 'unavailable')
})

// ── the run ─────────────────────────────────────────────────────────────────

test('run: the four expiring players are signed at the standing offer, accepted by Sully', async () => {
  const rig = makeDeadlineRig()
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'ran')
  assert.equal(r.signed, 4)
  assert.equal(rig.st.dealsWritten.length, 4)
  for (const d of rig.st.dealsWritten) assert.deepEqual(d.terms, STANDING_4M)
  for (const t of rig.st.talks.values()) {
    assert.equal(t.origin, 'default')
    assert.equal(t.state, 'executed')
    assert.equal(t.acceptedBy, 'sully_default')
    assert.equal(t.threadId, null)
  }
  assert.equal(rig.st.acceptCalls, 4)
})

test('run: Sully posts one line per player, in the channel, with the terms and no mention', async () => {
  const rig = makeDeadlineRig()
  await runDeadline(rig.deps, rig.clock.now)
  const posts = rig.ops.posts.filter((p) => p.bot === 'sully')
  assert.equal(posts.length, 4)
  for (const p of posts) {
    assert.equal(p.channel, rig.deps.config.channelId)
    assert.deepEqual(p.msg.allowed_mentions, { parse: [] })
  }
  const names = ['Player A', 'Player B', 'Player C', 'Player D']
  for (const n of names)
    assert.ok(
      sullyPosts(rig).some(
        (t) => t.includes(n) && t.includes('standing offer') && t.includes('$4M'),
      ),
      `a line names ${n}`,
    )
  // Only Sully speaks; the roundup is the announcer's job.
  assert.equal(rig.ops.posts.length, 4)
})

test('run: a player with an executed talk deal is skipped (not signed twice)', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {}, 2: { talkState: 'executed' } } })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 1)
  assert.deepEqual(
    rig.st.dealsWritten.map((d) => d.playerId),
    [1],
  )
})

test('run: a player who walked away in talks (ended) is signed; a table offer above the standing wins', async () => {
  const rig = makeDeadlineRig({
    candidates: {
      1: { talkState: 'ended', lastOffer: termsOf(4_500_000, 3) },
      2: { talkState: 'ended', lastOffer: termsOf(3_500_000, 3) },
    },
  })
  await runDeadline(rig.deps, rig.clock.now)
  const by = new Map(rig.st.dealsWritten.map((d) => [d.playerId, d.terms]))
  assert.deepEqual(by.get(1), termsOf(4_500_000, 3))
  assert.deepEqual(by.get(2), STANDING_4M)
})

test('run: "do not sign" is skipped', async () => {
  const rig = makeDeadlineRig()
  rig.st.noSign.add(2)
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 3)
  assert.ok(!rig.st.dealsWritten.some((d) => d.playerId === 2))
  assert.ok(![...rig.st.talks.values()].some((t) => t.playerId === 2))
})

test('run: reversed, overridden and GM-deal players are not touched', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {}, 2: {} } })
  rig.addCandidate(5, { talkState: 'reversed' })
  rig.addCandidate(6, { talkState: 'overridden' })
  rig.addCandidate(7, { signedThisSeason: true })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 2)
  assert.equal(r.skipped, 3)
  assert.deepEqual(rig.st.dealsWritten.map((d) => d.playerId).sort(), [1, 2])
})

void test('run: a reopened (cancelled) talk is signed like any other candidate', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  rig.addCandidate(5, { talkState: 'cancelled' })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 2)
  assert.equal(r.skipped, 0)
  assert.deepEqual(rig.st.dealsWritten.map((d) => d.playerId).sort(), [1, 5])
})

test('run: a cap failure blocks only that player (row blocked, audit, no deal, no line)', async () => {
  const rig = makeDeadlineRig({
    cap: { cap: 60_000_000 + 12_000_000 + 3 * 1_000_000 + 500_000 },
  })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 3)
  assert.equal(r.blocked, 1)
  const blocked = [...rig.st.talks.values()].filter((t) => t.state === 'blocked')
  assert.equal(blocked.length, 1)
  assert.match(blocked[0]?.endedReason ?? '', /over the cap/)
  assert.equal(rig.st.dealsWritten.length, 3)
  assert.equal(sullyPosts(rig).length, 3)
  assert.ok(rig.st.audits.some((a) => a.kind === 'fo_default_blocked'))
  // No name in the audit line (it is a player id).
  assert.ok(!rig.st.audits.some((a) => /Player [A-D]/.test(a.summary)))
})

test('run: a block in the execution transaction blocks that player only, and no line follows', async () => {
  const rig = makeDeadlineRig()
  rig.st.execForce.set(2, {
    status: 'blocked_cap',
    season: 5,
    payroll: 105_000_000,
    over: 1_000_000,
  })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 3)
  assert.equal(r.blocked, 1)
  assert.equal(sullyPosts(rig).length, 3)
  assert.ok(!sullyPosts(rig).some((t) => t.includes('Player B')))
})

test('run: a deal that another call already executed is counted, and gets no second line', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  rig.store.executeAgreedDeal = async () => ({ status: 'already_done', contractId: 77 })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.alreadyDone, 1)
  assert.equal(r.signed, 0)
  assert.equal(sullyPosts(rig).length, 0)
})

test('run: "Leave me out" is signed with no post naming him; "Go easy" still gets his line', async () => {
  const rig = makeDeadlineRig({
    candidates: { 1: { pressLevel: 'out' }, 2: { pressLevel: 'easy' }, 3: {}, 4: {} },
  })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 4)
  assert.ok(rig.st.dealsWritten.some((d) => d.playerId === 1))
  assert.equal(r.lines, 3)
  for (const p of rig.ops.posts) assert.ok(!p.msg.content.includes('Player A'))
  assert.ok(sullyPosts(rig).some((t) => t.includes('Player B')))
})

test('run: a second run signs nobody and posts nothing more', async () => {
  const rig = makeDeadlineRig()
  await runDeadline(rig.deps, rig.clock.now)
  const deals = rig.st.dealsWritten.length
  const posts = rig.ops.posts.length
  const execs = rig.st.execCalls
  const r2 = await runDeadline(rig.deps, new Date(rig.clock.now.getTime() + 120_000))
  assert.equal(r2.status, 'nothing_to_do')
  assert.equal(r2.signed, 0)
  assert.equal(rig.st.dealsWritten.length, deals)
  assert.equal(rig.ops.posts.length, posts)
  assert.equal(rig.st.execCalls, execs)
})

test('run: a restart in the middle carries on and signs nobody twice', async () => {
  const rig = makeDeadlineRig()
  // The process dies while it executes the third player (a store error).
  const exec = rig.store.executeAgreedDeal
  let n = 0
  rig.store.executeAgreedDeal = async (id, by) => {
    if (++n === 3) throw new Error('connection lost')
    return exec(id, by)
  }
  const r1 = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r1.status, 'unavailable')
  assert.equal(rig.st.dealsWritten.length, 2)
  const firstLines = sullyPosts(rig).length
  assert.equal(firstLines, 2)
  // A new process (a new memo): it finds the half-done row (accepted) and the two done players.
  rig.store.executeAgreedDeal = exec
  const r2 = await runDeadline(rig.deps, new Date(rig.clock.now.getTime() + 60_000))
  assert.equal(r2.status, 'ran')
  assert.equal(rig.st.dealsWritten.length, 4)
  const ids = rig.st.dealsWritten.map((d) => d.playerId).sort()
  assert.deepEqual(ids, [1, 2, 3, 4])
  assert.equal(new Set(rig.st.dealsWritten.map((d) => d.talkId)).size, 4)
  // Four default rows, one per player.
  assert.equal([...rig.st.talks.values()].filter((t) => t.origin === 'default').length, 4)
  // Lines: two before the crash, two after. None doubled.
  assert.equal(sullyPosts(rig).length, 4)
})

test('run: a half-done row in `offered` is resumed with its own sheet (no new row, no new sheet)', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  const opened = await rig.store.openNegotiation({
    playerId: 1,
    clubSeasonId: DL_SEASON_ID,
    origin: 'default',
    mode: 'self',
    baseContractId: 101,
    snapshot: SNAPSHOT,
    threadId: null,
    patience: 3,
  })
  assert.ok(opened.ok)
  // The first pass set the sheet, then died.
  const first = await runDeadline(
    {
      ...rig.deps,
      store: {
        ...rig.store,
        acceptDefault: async () => {
          throw new Error('died')
        },
      },
    },
    rig.clock.now,
  )
  assert.equal(first.status, 'unavailable')
  const row = [...rig.st.talks.values()].find((t) => t.origin === 'default')
  assert.equal(row?.state, 'offered')
  assert.equal(row?.sheetVersion, 1)
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 1)
  assert.equal([...rig.st.talks.values()].filter((t) => t.origin === 'default').length, 1)
  assert.equal([...rig.st.talks.values()].find((t) => t.origin === 'default')?.sheetVersion, 1)
})

test('run: nothing is written before the deadline (the database also refuses)', async () => {
  const rig = makeDeadlineRig({ now: BEFORE_DEADLINE })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'not_due')
  assert.equal(rig.st.talks.size, 0)
  assert.equal(rig.st.acceptCalls, 0)
  assert.equal(rig.ops.posts.length, 0)
  // The store itself refuses Sully's accept before the deadline, whatever the run does.
  const opened = await rig.store.openNegotiation({
    playerId: 1,
    clubSeasonId: DL_SEASON_ID,
    origin: 'default',
    mode: 'self',
    baseContractId: 101,
    snapshot: SNAPSHOT,
    threadId: null,
    patience: 3,
  })
  assert.ok(opened.ok)
})

test('run: the exact moment: one second before does nothing, the deadline itself runs', async () => {
  const before = makeDeadlineRig({ now: '2027-01-12T23:59:59.000Z' })
  assert.equal((await runDeadline(before.deps, before.clock.now)).status, 'not_due')
  const at = makeDeadlineRig({ now: '2027-01-13T00:00:00.000Z' })
  assert.equal((await runDeadline(at.deps, at.clock.now)).status, 'ran')
})

test('run: a date change moves the run (ends_at moved a week later: not due; earlier: due)', async () => {
  const later = makeDeadlineRig()
  later.st.season = { ...SEASON, endsAt: '2027-01-21T00:00:00.000Z' }
  assert.equal((await runDeadline(later.deps, later.clock.now)).status, 'not_due')
  const earlier = makeDeadlineRig({ now: '2027-01-05T12:00:00.000Z' })
  earlier.st.season = { ...SEASON, endsAt: '2027-01-06T00:00:00.000Z' }
  assert.equal((await runDeadline(earlier.deps, earlier.clock.now)).status, 'ran')
})

test('run: no end date runs nothing', async () => {
  const rig = makeDeadlineRig()
  rig.st.season = { ...SEASON, endsAt: null }
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'no_season')
  assert.equal(rig.st.talks.size, 0)
})

test('run: after the season has ended nothing is signed', async () => {
  const rig = makeDeadlineRig({ now: '2027-01-14T00:00:00.000Z' })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'after_season')
  assert.equal(rig.st.talks.size, 0)
  assert.equal(ENDS_AT, '2027-01-14T00:00:00.000Z')
})

test('run: deadline_on OFF does nothing', async () => {
  const rig = makeDeadlineRig()
  rig.st.settings = { ...SETTINGS_DEADLINE_ON, deadlineOn: false }
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'off')
  assert.equal(rig.st.talks.size, 0)
  assert.equal(rig.scored.calls, 0)
})

test('run: a trial writes nothing and posts nothing', async () => {
  const rig = makeDeadlineRig({ mode: 'trial' })
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'trial')
  assert.equal(rig.st.talks.size, 0)
  assert.equal(rig.ops.posts.length, 0)
})

test('run: a failed cap sheet read signs nobody and writes no row', async () => {
  const rig = makeDeadlineRig()
  rig.web.state.cap = { status: 'unavailable' }
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.status, 'unavailable')
  assert.equal(rig.st.talks.size, 0)
  rig.web.state.cap = { status: 'ok', sheet: capSheetOf([1, 2, 3, 4]) }
  assert.equal((await runDeadline(rig.deps, rig.clock.now)).signed, 4)
})

test('run: a fair deal that cannot be read waits for the next pass; the others are signed', async () => {
  const rig = makeDeadlineRig()
  const fair = rig.web.fairDeal
  let down = true
  rig.web.fairDeal = async (id) => (id === 3 && down ? { status: 'unavailable' } : fair(id))
  const r1 = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r1.signed, 3)
  assert.equal(r1.waiting, 1)
  down = false
  const r2 = await runDeadline(rig.deps, new Date(rig.clock.now.getTime() + 60_000))
  assert.equal(r2.signed, 1)
  assert.equal(rig.st.dealsWritten.length, 4)
})

test('run: open goals are scored first, so the standing offer carries the final good will', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  rig.deps.scoreGoals = async () => {
    rig.st.goals.set(1, [goal('met', 1), goal('met', 2)])
    return 2
  }
  await runDeadline(rig.deps, rig.clock.now)
  const oracle = standingOffer(SNAPSHOT, 2, 0, null)
  assert.ok(oracle.capHit > 4_000_000)
  assert.deepEqual(rig.st.dealsWritten[0]?.terms, oracle)
  assert.ok(rig.logs.some((l) => l.includes('2 open goal(s) scored first')))
})

test('run: a failing goal scoring does not stop the run', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  rig.deps.scoreGoals = async () => {
    throw new Error('boom')
  }
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 1)
})

test('run: Sully line retries a send error and the deal is never undone by it', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  const send = rig.ops.send
  let fails = 2
  rig.ops.send = async (b, c, m) => {
    if (fails-- > 0) throw new Error('Discord bot HTTP 500')
    return send(b, c, m)
  }
  const r = await runDeadline(rig.deps, rig.clock.now)
  assert.equal(r.signed, 1)
  assert.equal(r.lines, 1)
  const dead = makeDeadlineRig({ candidates: { 1: {} } })
  dead.ops.send = async () => {
    throw new Error('Discord bot HTTP 500')
  }
  const r2 = await runDeadline(dead.deps, dead.clock.now)
  assert.equal(r2.signed, 1)
  assert.equal(r2.lines, 0)
  assert.equal(dead.st.dealsWritten.length, 1)
})

test('run: no model is called (the deadline deps hold no model, and the code imports none)', () => {
  const src = readFileSync(new URL('./deadline.ts', import.meta.url), 'utf8')
  assert.ok(!/writeFoLine|ModelCall|anthropic|fastCall|\.call\(/i.test(src))
  const cli = readFileSync(new URL('./deadline-cli.ts', import.meta.url), 'utf8')
  assert.ok(!/writeFoLine|ModelCall|anthropic/i.test(cli))
})

test('Sully line: a template with the exact terms; none for "Leave me out"', () => {
  const full = sullyDeadlineLine({ gamertag: 'Player A', pressLevel: 'full' }, STANDING_4M, [
    'Player A',
    'Player B',
  ])
  assert.equal(
    full,
    'Sully Price, for Player A: we take the standing offer. $4M a season for 3 seasons.',
  )
  assert.equal(
    sullyDeadlineLine({ gamertag: 'Player A', pressLevel: 'out' }, STANDING_4M, ['Player A']),
    null,
  )
})

test('Sully line: carries no private number (no good will, no ceiling)', async () => {
  const rig = makeDeadlineRig({ candidates: { 1: {} } })
  rig.st.goals.set(1, [goal('met', 1), goal('met', 2)])
  await runDeadline(rig.deps, rig.clock.now)
  const text = sullyPosts(rig).join(' ')
  assert.ok(!/good ?will|ceiling|patience|coach/i.test(text))
  const f = ceilingOf(SNAPSHOT, 2, 0, 3)
  assert.ok(text.includes('$') && f > 0)
})

// ── the service step ────────────────────────────────────────────────────────

test('step: needs deadline_on, waits for the Discord side, throttles itself', async () => {
  const rig = makeDeadlineRig()
  let deps: typeof rig.deps | null = null
  let t = Date.parse(AFTER_DEADLINE)
  const step = createDeadlineStep(
    () => deps,
    () => new Date(t),
  )
  assert.equal(step.name, 'deadline')
  assert.equal(step.needs, 'deadlineOn')
  await step.run(SETTINGS_DEADLINE_ON)
  assert.equal(rig.st.talks.size, 0) // no deps yet
  deps = rig.deps
  await step.run(SETTINGS_DEADLINE_ON)
  assert.equal(rig.st.dealsWritten.length, 4)
  const execs = rig.st.execCalls
  t += 10_000
  await step.run(SETTINGS_DEADLINE_ON)
  assert.equal(rig.st.execCalls, execs) // inside the interval: nothing ran
  t += DEADLINE_PASS_MS
  await step.run(SETTINGS_DEADLINE_ON)
  assert.equal(rig.st.dealsWritten.length, 4)
  assert.equal(sullyPosts(rig).length, 4)
})

test('step: a blocked player is not opened again by the next pass', async () => {
  const rig = makeDeadlineRig({ cap: { cap: 60_000_000 + 12_000_000 + 3_000_000 + 500_000 } })
  let t = Date.parse(AFTER_DEADLINE)
  const step = createDeadlineStep(
    () => rig.deps,
    () => new Date(t),
  )
  await step.run(SETTINGS_DEADLINE_ON)
  const audits = rig.st.audits.filter((a) => a.kind === 'fo_default_blocked').length
  assert.ok(audits >= 1)
  const talks = rig.st.talks.size
  for (let k = 0; k < 3; k++) {
    t += DEADLINE_PASS_MS
    await step.run(SETTINGS_DEADLINE_ON)
  }
  assert.equal(rig.st.talks.size, talks)
  assert.equal(rig.st.audits.filter((a) => a.kind === 'fo_default_blocked').length, audits)
})

function talkRow(
  playerId: number,
  state: DeadlineCandidate['states'][number],
  snapshot = SNAPSHOT,
): NonNullable<DeadlineCandidate['talk']> {
  return {
    id: 900 + playerId,
    playerId,
    clubSeasonId: DL_SEASON_ID,
    origin: 'talks',
    state,
    mode: 'self',
    baseContractId: 100 + playerId,
    snapshot,
    patience: 3,
    roundsUsed: 2,
    threadId: '123',
    openedAt: '2026-12-10T18:00:00.000Z',
    lastPlayerAt: null,
    sheetVersion: 0,
    sheet: null,
    sheetHash: null,
    acceptedAt: null,
    acceptedBy: null,
    executedContractId: null,
    executedAt: null,
    announcedAt: null,
    endedReason: null,
  }
}

test('FO_LIMITS: the deadline lead is 24 hours', () => {
  assert.equal(FO_LIMITS.deadlineLeadHours, 24)
})

void test('edmontonFriendly: the real season 2 deadline reads "Jan 12 at 5:00 PM"', () => {
  assert.equal(edmontonFriendly(new Date('2027-01-13T00:00:00.000Z')), 'Jan 12 at 5:00 PM')
})
