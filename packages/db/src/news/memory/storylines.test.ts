import test from 'node:test'
import assert from 'node:assert/strict'
import { deriveStorylines, reconcileStorylines, type DeriveContext } from './storylines.js'
import type { MemoryEvent, MemoryStoryline, StorylineDraft } from './types.js'

const NOW = new Date('2026-11-20T18:00:00Z') // night 2026-11-20
const DAY = 24 * 60 * 60 * 1000
const ago = (days: number): Date => new Date(NOW.getTime() - days * DAY)

let nextId = 1
function ev(over: Partial<MemoryEvent> & Pick<MemoryEvent, 'kind' | 'dedupeKey'>): MemoryEvent {
  return {
    id: nextId++,
    source: 'game_data',
    trust: 'fact',
    occurredAt: ago(1),
    night: null,
    matchId: null,
    gameTitleId: 3,
    subjectPlayerIds: [],
    subjectClub: false,
    subjectReporter: null,
    summary: 'summary',
    data: {},
    importance: 3,
    expiresAt: null,
    ...over,
  }
}

function ctx(over: Partial<DeriveContext> = {}): DeriveContext {
  return {
    now: NOW,
    currentSeasonIndex: 2,
    currentSeasonEndsAt: new Date('2027-01-31T00:00:00Z'),
    approvedContractIds: new Set<number>(),
    clubGameTimes: [],
    gmPin: null,
    ...over,
  }
}

const absence = (daysAgo: number, matchId = 500, pid = 11): MemoryEvent =>
  ev({
    kind: 'absence_started',
    dedupeKey: `absence_started:${pid}:${matchId}`,
    occurredAt: ago(daysAgo),
    matchId,
    subjectPlayerIds: [pid],
    summary: 'Player A has not played since 2026-11-01',
    data: { lastMatchId: matchId, lastNight: '2026-11-01' },
  })

const back = (daysAgo: number, matchId = 600, pid = 11): MemoryEvent =>
  ev({
    kind: 'return_game',
    dedupeKey: `return_game:${pid}:${matchId}`,
    occurredAt: ago(daysAgo),
    matchId,
    subjectPlayerIds: [pid],
    summary: 'Player A is back after 12 days away',
    data: { returnMatchId: matchId, previousMatchId: 500, gapDays: 12, clubGamesMissed: 3 },
  })

function asRows(drafts: StorylineDraft[]): MemoryStoryline[] {
  return drafts.map((d, i) => {
    const { eventKeys: _eventKeys, ...rest } = d
    return {
      ...rest,
      id: i + 1,
      eventIds: [],
      resolvedAt: d.status === 'resolved' ? NOW : null,
      closedByGm: false,
      gmPriority: 0,
    }
  })
}

void test('absence without a return is open with the right key and building', () => {
  const out = deriveStorylines([absence(12)], ctx())
  assert.equal(out.length, 1)
  const s = out[0]!
  assert.equal(s.dedupeKey, 'absence:11:500')
  assert.equal(s.kind, 'absence')
  assert.equal(s.status, 'building')
  assert.deepEqual(s.subjectPlayerIds, [11])
  assert.equal(s.ageOutAt?.toISOString(), '2027-03-02T00:00:00.000Z') // season end + 30 days
  assert.deepEqual(s.eventKeys, ['absence_started:11:500'])
  assert.ok(s.title.length >= 1 && s.title.length <= 80)
})

void test('absence is peaking at 21 nights and building at 20', () => {
  assert.equal(deriveStorylines([absence(21)], ctx())[0]!.status, 'peaking')
  assert.equal(deriveStorylines([absence(20)], ctx())[0]!.status, 'building')
})

void test('absence ageOutAt is null when the season end is unknown', () => {
  const out = deriveStorylines([absence(12)], ctx({ currentSeasonEndsAt: null }))
  assert.equal(out[0]!.ageOutAt, null)
})

void test('absence is not derived once the season-end window has passed', () => {
  const out = deriveStorylines([absence(40)], ctx({ currentSeasonEndsAt: ago(31) }))
  assert.deepEqual(out, [])
})

void test('an older absence of the same player is superseded by a newer one', () => {
  const out = deriveStorylines([absence(40, 400), absence(12, 500)], ctx())
  assert.deepEqual(
    out.map((s) => s.dedupeKey),
    ['absence:11:500'],
  )
})

void test('absence with a later return resolves and a return arc opens', () => {
  const events = [absence(20), back(2)]
  const out = deriveStorylines(events, ctx())
  assert.deepEqual(
    out.map((s) => s.dedupeKey),
    ['return:11:600'],
  )
  assert.equal(out[0]!.kind, 'return')
  assert.equal(out[0]!.status, 'peaking')
  // reconcile resolves the existing open absence row (no matching draft)
  const open = asRows(deriveStorylines([absence(20)], ctx()))
  const plan = reconcileStorylines(open, out, NOW)
  assert.deepEqual(
    plan.resolve.map((r) => r.dedupeKey),
    ['absence:11:500'],
  )
  assert.equal(plan.resolve[0]!.resolvedAt.getTime(), NOW.getTime())
  assert.equal(plan.resolve[0]!.ageOutAt?.getTime(), NOW.getTime() + 7 * DAY)
  assert.deepEqual(
    plan.upserts.map((d) => d.dedupeKey),
    ['return:11:600'],
  )
})

void test('return arc ageOutAt is the 5th later club game and null with 4 games', () => {
  const g = (d: number): Date => ago(d)
  const five = [g(1.5), g(1.2), g(1), g(0.8), g(0.6)] // all after the return at ago(2)
  // 5th game is still in the future relative to a "now" before it: use a late now-free check
  const early = ctx({ now: new Date(ago(2).getTime() + (3 * DAY) / 2), clubGameTimes: [] })
  assert.equal(deriveStorylines([back(2)], early)[0]!.ageOutAt, null)
  const four = ctx({ clubGameTimes: five.slice(0, 4) })
  assert.equal(deriveStorylines([back(2)], four)[0]!.ageOutAt, null)
  const future = [g(1.5), g(1.2), g(1), g(0.8), new Date(NOW.getTime() + DAY)]
  const withFifth = deriveStorylines([back(2)], ctx({ clubGameTimes: future }))
  assert.equal(withFifth[0]!.ageOutAt?.getTime(), future[4]!.getTime())
})

void test('a return arc whose 5th game is already past is not created', () => {
  const games = [ago(9), ago(8), ago(7), ago(6), ago(5)]
  assert.deepEqual(deriveStorylines([back(10)], ctx({ clubGameTimes: games })), [])
})

function finals(daysAgo: number | null): MemoryEvent[] {
  const started = ev({
    kind: 'club_finals_run_started',
    dedupeKey: 'finals_started:3:4',
    occurredAt: ago((daysAgo ?? 1) + 1),
    subjectClub: true,
    data: { attempt: 4 },
  })
  const won2 = ev({
    kind: 'club_finals_round_won',
    dedupeKey: 'finals_round_won:3:4:2',
    occurredAt: ago((daysAgo ?? 1) + 0.5),
    subjectClub: true,
    data: { round: 2 },
  })
  if (daysAgo === null) return [started, won2]
  return [
    started,
    won2,
    ev({
      kind: 'club_finals_eliminated',
      dedupeKey: 'finals_eliminated:3:4',
      occurredAt: ago(daysAgo),
      subjectClub: true,
      importance: 5,
      data: { round: 4 },
    }),
  ]
}

void test('Club Finals run in progress is building, peaking from round 3', () => {
  const out = deriveStorylines(finals(null), ctx())
  assert.equal(out.length, 1)
  assert.equal(out[0]!.dedupeKey, 'club_finals:3:4')
  assert.equal(out[0]!.status, 'peaking') // won round 2, so in round 3
  assert.equal(out[0]!.ageOutAt, null)
  const early = finals(null).slice(0, 1)
  assert.equal(deriveStorylines(early, ctx())[0]!.status, 'building')
})

void test('Club Finals eliminated 3 days ago is resolved with ageOutAt = event + 14 days', () => {
  const events = finals(3)
  const out = deriveStorylines(events, ctx())
  assert.equal(out[0]!.status, 'resolved')
  assert.equal(out[0]!.ageOutAt?.getTime(), ago(3).getTime() + 14 * DAY)
  assert.equal(out[0]!.importance, 5)
})

void test('Club Finals eliminated 20 days ago creates nothing', () => {
  assert.deepEqual(deriveStorylines(finals(20), ctx()), [])
})

void test('an open Club Finals row with a newly eliminated draft is closed, not re-upserted', () => {
  const open = asRows(deriveStorylines(finals(null), ctx()))
  const plan = reconcileStorylines(open, deriveStorylines(finals(3), ctx()), NOW)
  assert.deepEqual(plan.upserts, [])
  assert.equal(plan.resolve.length, 1)
  assert.equal(plan.resolve[0]!.ageOutAt?.getTime(), ago(3).getTime() + 14 * DAY)
})

const cy = (seasonIndex = 2, contractId = 70): MemoryEvent =>
  ev({
    kind: 'contract_year',
    source: 'contract',
    dedupeKey: `contract_year:11:${contractId}:${seasonIndex}`,
    occurredAt: ago(30),
    subjectPlayerIds: [11],
    importance: 2,
    data: { contractId, seasonIndex, seasonEndsAt: '2027-01-31T00:00:00.000Z' },
  })

void test('contract year is open while the deal is approved and the season matches', () => {
  const out = deriveStorylines([cy()], ctx({ approvedContractIds: new Set([70]) }))
  assert.equal(out.length, 1)
  assert.equal(out[0]!.dedupeKey, 'contract_year:11:70')
  assert.equal(out[0]!.status, 'building')
  assert.equal(out[0]!.ageOutAt?.toISOString(), '2027-01-31T00:00:00.000Z')
})

void test('contract year resolves when the deal leaves the approved set or the season moves on', () => {
  const open = asRows(deriveStorylines([cy()], ctx({ approvedContractIds: new Set([70]) })))
  const gone = deriveStorylines([cy()], ctx({ approvedContractIds: new Set<number>() }))
  assert.deepEqual(gone, [])
  assert.deepEqual(
    reconcileStorylines(open, gone, NOW).resolve.map((r) => r.dedupeKey),
    ['contract_year:11:70'],
  )
  const moved = deriveStorylines(
    [cy()],
    ctx({ approvedContractIds: new Set([70]), currentSeasonIndex: 3 }),
  )
  assert.deepEqual(moved, [])
})

const feud = (daysAgo: number, importance: 3 | 4 = 3): MemoryEvent =>
  ev({
    kind: 'feud_started',
    source: 'relationship',
    dedupeKey: `feud_started:11:barlow:n${daysAgo}`,
    occurredAt: ago(daysAgo),
    subjectPlayerIds: [11],
    subjectReporter: 'barlow',
    importance,
    data: { level: importance === 4 ? 'war' : 'feud' },
  })
const healed = (daysAgo: number): MemoryEvent =>
  ev({
    kind: 'feud_healed',
    source: 'relationship',
    dedupeKey: `feud_healed:11:barlow:n${daysAgo}`,
    occurredAt: ago(daysAgo),
    subjectPlayerIds: [11],
    subjectReporter: 'barlow',
    importance: 2,
  })

void test('feud opens (war is peaking, feud is building) and heals to resolved', () => {
  const war = deriveStorylines([feud(5, 4)], ctx())
  assert.equal(war[0]!.dedupeKey, 'feud:11:barlow')
  assert.equal(war[0]!.status, 'peaking')
  assert.equal(war[0]!.subjectReporter, 'barlow')
  assert.equal(deriveStorylines([feud(5, 3)], ctx())[0]!.status, 'building')
  const done = deriveStorylines([feud(8), healed(2)], ctx())
  assert.equal(done[0]!.status, 'resolved')
  assert.equal(done[0]!.ageOutAt?.getTime(), ago(2).getTime() + 7 * DAY)
})

void test('a feud that reopens after a heal is open again', () => {
  const out = deriveStorylines([feud(20), healed(12), feud(3)], ctx())
  assert.equal(out.length, 1)
  assert.notEqual(out[0]!.status, 'resolved')
})

void test('a feud healed more than 7 days ago creates nothing', () => {
  assert.deepEqual(deriveStorylines([feud(30), healed(9)], ctx()), [])
})

void test('the GM pin is mirrored as a gm storyline, and gone when unpinned', () => {
  const pin = { id: 9, title: 'Win the cup', angle: 'Push for it', pinnedAt: ago(4) }
  const out = deriveStorylines([], ctx({ gmPin: pin }))
  assert.equal(out.length, 1)
  assert.equal(out[0]!.dedupeKey, 'gm:pin:9')
  assert.equal(out[0]!.kind, 'gm')
  assert.equal(out[0]!.importance, 5)
  assert.equal(out[0]!.subjectClub, true)
  assert.equal(out[0]!.title, 'Win the cup')
  assert.equal(out[0]!.angle, 'Push for it')
  const open = asRows(out)
  const plan = reconcileStorylines(open, deriveStorylines([], ctx()), NOW)
  assert.deepEqual(
    plan.resolve.map((r) => r.dedupeKey),
    ['gm:pin:9'],
  )
})

void test('derive is deterministic and holds no now-dependent numbers', () => {
  const events = [absence(12), cy(), ...finals(3), feud(5)]
  const c = ctx({ approvedContractIds: new Set([70]) })
  assert.deepEqual(deriveStorylines(events, c), deriveStorylines([...events].reverse(), c))
})

void test('reconcile: a closedByGm row is never upserted or resolved', () => {
  const drafts = deriveStorylines([absence(12)], ctx())
  const rows = asRows(drafts).map((r) => ({ ...r, closedByGm: true, title: 'edited by gm' }))
  assert.deepEqual(reconcileStorylines(rows, drafts, NOW), { upserts: [], resolve: [] })
  assert.deepEqual(reconcileStorylines(rows, [], NOW), { upserts: [], resolve: [] })
})

void test('reconcile: new keys are upserted, and a second pass is an empty plan', () => {
  const events = [absence(12), cy(), ...finals(3), feud(5)]
  const drafts = deriveStorylines(events, ctx({ approvedContractIds: new Set([70]) }))
  const first = reconcileStorylines([], drafts, NOW)
  assert.equal(first.upserts.length, drafts.length)
  const applied = asRows(first.upserts)
  assert.deepEqual(reconcileStorylines(applied, drafts, NOW), { upserts: [], resolve: [] })
})

void test('reconcile: a resolved row is not resolved again, and keeps no longer-out end date', () => {
  const rows = asRows(deriveStorylines([absence(12)], ctx())).map((r) => ({
    ...r,
    status: 'resolved' as const,
    resolvedAt: ago(1),
  }))
  assert.deepEqual(reconcileStorylines(rows, [], NOW), { upserts: [], resolve: [] })
  const open = asRows(deriveStorylines([absence(12)], ctx())).map((r) => ({
    ...r,
    ageOutAt: new Date(NOW.getTime() + 2 * DAY),
  }))
  const plan = reconcileStorylines(open, [], NOW)
  assert.equal(plan.resolve[0]!.ageOutAt?.getTime(), NOW.getTime() + 2 * DAY)
})

void test('reconcile: a changed draft (status moved to peaking) is upserted', () => {
  const before = deriveStorylines([absence(20)], ctx())
  const after = deriveStorylines([absence(21)], ctx())
  const plan = reconcileStorylines(asRows(before), after, NOW)
  assert.equal(plan.upserts.length, 1)
  assert.equal(plan.upserts[0]!.status, 'peaking')
})

void test('reconcile: a feud that reopens on a resolved row is upserted (reopened)', () => {
  const done = asRows(deriveStorylines([feud(8), healed(2)], ctx()))
  const reopened = deriveStorylines([feud(8), healed(2), feud(1)], ctx())
  const plan = reconcileStorylines(done, reopened, NOW)
  assert.equal(plan.upserts.length, 1)
  assert.notEqual(plan.upserts[0]!.status, 'resolved')
})

void test('a closed Club Finals attempt is resolved with outcome closed, not peaking', () => {
  const closedAt = ago(10)
  const events = [
    ev({
      kind: 'club_finals_run_started',
      dedupeKey: 'finals_started:7:3',
      occurredAt: ago(15),
      subjectClub: true,
      data: { attempt: 3 },
    }),
    ev({
      kind: 'club_finals_round_won',
      dedupeKey: 'finals_round_won:7:3:1',
      occurredAt: ago(14.5),
      subjectClub: true,
      data: { round: 1 },
    }),
    ev({
      kind: 'club_finals_round_won',
      dedupeKey: 'finals_round_won:7:3:2',
      occurredAt: ago(14),
      subjectClub: true,
      data: { round: 2 },
    }),
    ev({
      kind: 'club_finals_eliminated',
      dedupeKey: 'finals_closed:7:3',
      occurredAt: closedAt,
      subjectClub: true,
      importance: 4,
      data: { attempt: 3, round: 2, outcome: 'closed' },
    }),
  ]
  const out = deriveStorylines(events, ctx())
  assert.equal(out.length, 1)
  const s = out[0]!
  assert.equal(s.dedupeKey, 'club_finals:7:3')
  assert.equal(s.status, 'resolved')
  assert.equal(s.data['outcome'], 'closed')
  assert.equal(s.data['round'], 2)
  assert.equal(s.ageOutAt?.getTime(), closedAt.getTime() + 14 * DAY)
  assert.match(s.title, /closed/)
  assert.doesNotMatch(s.title, /eliminated|round 3/)
  // the open "peaking" row of the same attempt is resolved, not left open
  const open = asRows(deriveStorylines(events.slice(0, 3), ctx()))
  assert.equal(open[0]!.status, 'peaking')
  const plan = reconcileStorylines(open, out, NOW)
  assert.deepEqual(plan.upserts, [])
  assert.equal(plan.resolve.length, 1)
})

void test('a Club Finals attempt closed more than 14 days ago creates nothing', () => {
  const events = [
    ev({
      kind: 'club_finals_eliminated',
      dedupeKey: 'finals_closed:7:3',
      occurredAt: ago(20),
      subjectClub: true,
      data: { attempt: 3, round: 2, outcome: 'closed' },
    }),
  ]
  assert.deepEqual(deriveStorylines(events, ctx()), [])
})

// ---- claim_contradicted (memory step 2, C6) ----

const claimEv = (
  over: Partial<MemoryEvent> & { data?: Record<string, unknown> } = {},
): MemoryEvent => {
  const { data, ...rest } = over
  return ev({
    kind: 'claim',
    source: 'press_answer',
    trust: 'contradicted',
    dedupeKey: 'claim:scrum:41:0',
    occurredAt: ago(5),
    subjectPlayerIds: [11],
    importance: 3,
    summary: 'Player A says he plays defence now',
    data: {
      statement: 'he plays defence now',
      check: { kind: 'position', group: 'D' },
      sourceKind: 'scrum',
      answerId: 41,
      index: 0,
      reporter: null,
      result: 'contradicted',
      checkedAt: ago(2).toISOString(),
      contradictedAt: ago(2).toISOString(),
      evidence: { kind: 'position', claimed: 'D', played: ['F', 'F'] },
      ...data,
    },
    ...rest,
  })
}

void test('a contradicted claim gives one claim_contradicted draft with the planned keys', () => {
  const out = deriveStorylines([claimEv()], ctx())
  assert.equal(out.length, 1)
  const s = out[0]!
  assert.equal(s.dedupeKey, 'claim_contradicted:claim:scrum:41:0')
  assert.equal(s.kind, 'claim_contradicted')
  assert.equal(s.status, 'building')
  assert.equal(s.importance, 3)
  assert.deepEqual(s.subjectPlayerIds, [11])
  assert.equal(s.subjectClub, false)
  assert.equal(s.subjectReporter, null)
  assert.equal(s.openedAt.getTime(), ago(2).getTime())
  assert.equal(s.lastEventAt.getTime(), ago(2).getTime())
  assert.equal(s.ageOutAt?.getTime(), ago(2).getTime() + 14 * DAY)
  assert.deepEqual(s.data, {
    statement: 'he plays defence now',
    claimKey: 'claim:scrum:41:0',
    evidence: { kind: 'position', claimed: 'D', played: ['F', 'F'] },
  })
  assert.deepEqual(s.eventKeys, ['claim:scrum:41:0'])
  assert.ok(s.title.length >= 1 && s.title.length <= 80)
})

void test('contradictedAt falls back to occurredAt when the claim data has none', () => {
  const out = deriveStorylines([claimEv({ data: { contradictedAt: null } })], ctx())
  assert.equal(out[0]!.openedAt.getTime(), ago(5).getTime())
  assert.equal(out[0]!.ageOutAt?.getTime(), ago(5).getTime() + 14 * DAY)
})

void test('claims that are not contradicted, expired or malformed give no storyline', () => {
  for (const trust of ['claim', 'confirmed', 'rejected', 'fact'] as const) {
    assert.deepEqual(deriveStorylines([claimEv({ trust })], ctx()), [], trust)
  }
  // 14 days after contradictedAt is over
  const old = claimEv({ data: { contradictedAt: ago(15).toISOString() } })
  assert.deepEqual(deriveStorylines([old], ctx()), [])
  // the event itself expired
  assert.deepEqual(deriveStorylines([claimEv({ expiresAt: ago(1) })], ctx()), [])
  // no or two subject players
  assert.deepEqual(deriveStorylines([claimEv({ subjectPlayerIds: [] })], ctx()), [])
  assert.deepEqual(deriveStorylines([claimEv({ subjectPlayerIds: [11, 12] })], ctx()), [])
  // bad data shape
  assert.deepEqual(deriveStorylines([claimEv({ data: { statement: 5 } })], ctx()), [])
})

void test('deriveStorylines gives identical claim drafts on a second run', () => {
  const events = [claimEv(), absence(12)]
  assert.deepEqual(deriveStorylines(events, ctx()), deriveStorylines(events, ctx()))
})

void test('reconcile resolves the stored claim storyline once the claim is no longer contradicted', () => {
  const rows = asRows(deriveStorylines([claimEv()], ctx()))
  assert.equal(rows[0]!.kind, 'claim_contradicted')
  // unchanged: empty plan
  const same = reconcileStorylines(rows, deriveStorylines([claimEv()], ctx()), NOW)
  assert.deepEqual(same, { upserts: [], resolve: [] })
  // the GM rejected it: no draft any more
  const plan = reconcileStorylines(
    rows,
    deriveStorylines([claimEv({ trust: 'rejected' })], ctx()),
    NOW,
  )
  assert.deepEqual(plan.upserts, [])
  assert.equal(plan.resolve.length, 1)
  assert.equal(plan.resolve[0]!.dedupeKey, 'claim_contradicted:claim:scrum:41:0')
  assert.equal(plan.resolve[0]!.resolvedAt.getTime(), NOW.getTime())
})

// ── story editor (0099): lore, new members, fact conflicts ─────────────────────

function factEv(over: Partial<MemoryEvent> & { data?: Record<string, unknown> } = {}): MemoryEvent {
  const { data, ...rest } = over
  return ev({
    kind: 'story_fact',
    dedupeKey: 'story:m1:11:suspended',
    source: 'chel_chat',
    trust: 'fact',
    occurredAt: ago(2),
    night: '2026-11-18',
    gameTitleId: null,
    subjectPlayerIds: [11],
    summary: 'Ray suspended Stick for one game',
    importance: 4,
    expiresAt: new Date(ago(2).getTime() + 30 * DAY),
    data: {
      item: 'story_fact',
      status: 'suspended',
      start: ago(2).toISOString(),
      end: { type: 'open' },
      why: 'Ray posted the suspension',
      sources: ['m1'],
      lastSourceAt: ago(2).toISOString(),
      characters: [],
      link: 'https://discord.com/channels/1/2/m1',
      ...data,
    },
    ...rest,
  })
}

void test('an open fact is a lore storyline until its end', () => {
  const out = deriveStorylines([factEv()], ctx())
  assert.equal(out.length, 1)
  const s = out[0]!
  assert.equal(s.kind, 'lore')
  assert.equal(s.dedupeKey, 'lore:story:m1:11:suspended')
  assert.equal(s.importance, 4)
  assert.deepEqual(s.subjectPlayerIds, [11])
  assert.equal(s.openedAt.getTime(), ago(2).getTime())
  // open end: the default age-out, 14 days
  assert.equal(s.ageOutAt?.getTime(), ago(2).getTime() + 14 * DAY)
  assert.deepEqual(s.eventKeys, ['story:m1:11:suspended'])
  assert.equal(s.data['status'], 'suspended')
  assert.equal(s.data['critical'], true)
  assert.ok(s.title.length >= 1 && s.title.length <= 80)

  // a date end: the fact's own end
  const dated = deriveStorylines(
    [factEv({ data: { end: { type: 'date', date: '2026-11-25' } } })],
    ctx(),
  )[0]!
  assert.equal(dated.ageOutAt?.toISOString(), '2026-11-25T07:00:00.000Z')

  // importance 4 for suspended, sent_down, captain, signed; else 3; critical only for "out" kinds
  for (const [status, imp, critical] of [
    ['sent_down', 4, true],
    ['captain', 4, false],
    ['signed', 4, false],
    ['injured', 3, true],
    ['released', 3, true],
    ['reinstated', 3, false],
    ['other', 3, false],
  ] as const) {
    const d = deriveStorylines([factEv({ data: { status } })], ctx())[0]!
    assert.equal(d.importance, imp, status)
    assert.equal(d.data['critical'], critical, status)
  }

  // past its 14 days, or undone/ended (expiresAt reached), or rejected: no storyline
  const old = factEv({ occurredAt: ago(15), data: { lastSourceAt: ago(15).toISOString() } })
  assert.deepEqual(deriveStorylines([old], ctx()), [])
  // a newer source keeps it going: 14 days after the newest source
  const repeated = factEv({ occurredAt: ago(15), data: { lastSourceAt: ago(3).toISOString() } })
  const r = deriveStorylines([repeated], ctx())[0]!
  assert.equal(r.ageOutAt?.getTime(), ago(3).getTime() + 14 * DAY)
  assert.equal(r.lastEventAt.getTime(), ago(3).getTime())
  assert.deepEqual(deriveStorylines([factEv({ expiresAt: ago(0.1) })], ctx()), [])
  assert.deepEqual(deriveStorylines([factEv({ trust: 'rejected' })], ctx()), [])
  // the same events twice give the same drafts
  assert.deepEqual(deriveStorylines([factEv()], ctx()), deriveStorylines([factEv()], ctx()))
})

void test('an ended fact resolves', () => {
  // the 12-22 Joey path: a fact is a lore storyline, then the editor ends it (expiresAt now)
  const rows = asRows(deriveStorylines([factEv()], ctx()))
  assert.equal(rows[0]!.kind, 'lore')
  const ended = factEv({ expiresAt: new Date(NOW.getTime() - 60 * 1000) })
  const plan = reconcileStorylines(rows, deriveStorylines([ended], ctx()), NOW)
  assert.deepEqual(plan.upserts, [])
  assert.equal(plan.resolve.length, 1)
  assert.equal(plan.resolve[0]!.dedupeKey, 'lore:story:m1:11:suspended')
  // a second reconcile of the resolved row changes nothing
  const resolvedRows = rows.map((r) => ({ ...r, status: 'resolved' as const, resolvedAt: NOW }))
  assert.deepEqual(reconcileStorylines(resolvedRows, deriveStorylines([ended], ctx()), NOW), {
    upserts: [],
    resolve: [],
  })
})

void test('member_joined and fact_conflict make 7-day storylines', () => {
  const joined = ev({
    kind: 'member_joined',
    dedupeKey: 'member_joined:nhl27:21',
    occurredAt: ago(1),
    night: '2026-11-19',
    subjectPlayerIds: [21],
    summary: 'fafafooey99 joined the club (nhl27)',
    data: { titleSlug: 'nhl27', name: 'fafafooey99', chelRole: null },
    importance: 4,
    expiresAt: new Date(ago(1).getTime() + 7 * DAY),
  })
  const conflict = ev({
    kind: 'fact_conflict',
    dedupeKey: 'fact_conflict:77:2026-11-19',
    occurredAt: ago(1),
    night: '2026-11-19',
    subjectPlayerIds: [11],
    summary: "Played on 2026-11-19 while suspended in the club's story: Ray suspended Stick",
    data: {
      factEventId: 77,
      factKey: 'story:m1:11:suspended',
      status: 'suspended',
      night: '2026-11-19',
      playerIds: [11],
    },
    importance: 4,
    expiresAt: new Date(ago(1).getTime() + 7 * DAY),
  })
  const out = deriveStorylines([joined, conflict], ctx())
  assert.deepEqual(
    out.map((s) => [s.dedupeKey, s.kind, s.importance]),
    [
      ['fact_conflict:77:2026-11-19', 'fact_conflict', 4],
      ['new_member:nhl27:21', 'new_member', 4],
    ],
  )
  for (const s of out) assert.equal(s.ageOutAt?.getTime(), ago(1).getTime() + 7 * DAY)
  assert.equal(out[0]!.data['critical'], true)
  assert.deepEqual(out[0]!.subjectPlayerIds, [11])
  assert.deepEqual(out[1]!.subjectPlayerIds, [21])

  // after 7 days: gone, and reconcile resolves the stored rows (the three kinds are resolvable)
  const later = ctx({ now: new Date(NOW.getTime() + 7 * DAY) })
  assert.deepEqual(deriveStorylines([joined, conflict], later), [])
  const lore = asRows(deriveStorylines([factEv()], ctx()))
  const rows = [...asRows(out), ...lore.map((r) => ({ ...r, id: 9 }))]
  const plan = reconcileStorylines(rows, [], NOW)
  assert.deepEqual(plan.resolve.map((r) => r.dedupeKey).sort(), [
    'fact_conflict:77:2026-11-19',
    'lore:story:m1:11:suspended',
    'new_member:nhl27:21',
  ])
})
