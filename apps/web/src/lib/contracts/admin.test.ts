/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { ContractRow } from '@eanhl/db/queries'
import { buildAdminRows, openProposalCount, sortAdminRows, type AdminMember } from './admin.ts'
import type { TitleLine } from './history.ts'
import { proposeAll, type ProposalInput } from './proposal.ts'
import { buildCalendarFromTitles, seasonIndexOf, type SeasonCalendar } from './seasons.ts'
import type { SeasonClock } from './view.ts'

const base = buildCalendarFromTitles(
  [22, 23, 24, 25, 26, 27].map((o, i) => ({
    id: i + 1,
    name: `NHL ${String(o)}`,
    releaseOrder: o,
    launchedAt: null,
  })),
)
const cal: SeasonCalendar = { seasons: base.seasons.map((s, i) => ({ ...s, id: 1000 + i })) }
const sid = (order: number, n: number) => 1000 + seasonIndexOf(cal, order, n)!
const clock: SeasonClock = {
  calendar: cal,
  currentIndex: seasonIndexOf(cal, 27, 2)!,
  currentLabel: 'Season 2, NHL 27',
}

const line = (gp: number, points: number): TitleLine[] => [
  {
    titleOrder: 26,
    skaterGp: gp,
    points,
    goalieGp: 0,
    goalieWins: null,
    savePct: null,
    position: null,
    source: 'ea',
  },
]
const inputs: ProposalInput[] = [
  { playerId: 1, lines: line(600, 1400) },
  { playerId: 2, lines: [] },
  { playerId: 3, lines: line(80, 120) },
]
const members: AdminMember[] = [
  { playerId: 1, name: 'Silky', jerseyNumber: 10 },
  { playerId: 2, name: 'Beev', jerseyNumber: 14 },
  { playerId: 3, name: 'Raz', jerseyNumber: null },
]

function deal(over: Partial<ContractRow>): ContractRow {
  return {
    id: 1,
    playerId: 1,
    aiName: null,
    aiJersey: null,
    aiSide: null,
    aiPosition: null,
    isAi: false,
    signedSeasonId: sid(27, 1),
    contractType: 'one-way',
    capHit: 5_000_000,
    lengthYears: 3,
    signedTitleId: 6,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    status: 'approved',
    proposedBy: 'site',
    why: 'because',
    explanation: null,
    gmNote: 'a private note',
    createdAt: new Date('2026-11-28T20:00:00Z'),
    approvedAt: new Date('2026-11-28T20:00:00Z'),
    replacedAt: null,
    ...over,
  }
}

void test("every member has a row with the rule's proposal and its why", () => {
  const rows = buildAdminRows({ members, deals: [], inputs, proposals: proposeAll(inputs), clock })
  assert.equal(rows.length, 3)
  for (const r of rows) {
    assert.equal(r.status, 'waiting')
    assert.equal(r.current, null)
    assert.equal(r.proposal.saved, false)
    assert.ok(r.proposal.why.length > 0)
  }
  assert.match(
    rows[0]!.proposal.why,
    /Whole known history: 2\.33 points per game over 600 skater games/,
  )
  assert.equal(rows[1]!.proposal.contractType, 'entry-level')
  assert.equal(rows[0]!.proposal.signedLabel, 'Season 2, NHL 27')
  assert.equal(rows[0]!.knownGames, 600)
})

void test('status: approved, contract year, free agent, and an open proposal', () => {
  const rows = buildAdminRows({
    members,
    deals: [
      deal({ id: 10, playerId: 1 }), // 3 seasons from Season 1, NHL 27: 2 left now
      deal({ id: 11, playerId: 2, lengthYears: 1 }), // 1 season from Season 1, NHL 27: over now
      deal({ id: 12, playerId: 3 }),
      deal({ id: 13, playerId: 3, status: 'proposed', approvedAt: null, capHit: 2_000_000 }),
    ],
    inputs,
    proposals: proposeAll(inputs),
    clock,
  })
  const by = Object.fromEntries(rows.map((r) => [r.playerId, r])) as Record<
    number,
    (typeof rows)[number] | undefined
  >
  assert.equal(by[1]?.status, 'approved')
  assert.equal(by[1]?.current?.yearsLeft, 2)
  assert.equal(by[1]?.current?.endsLabel, 'Season 3, NHL 27')
  assert.equal(by[2]?.status, 'free-agent')
  assert.equal(by[2]?.current?.state, 'free-agent')
  assert.equal(by[3]?.status, 'proposal-open')
  // The stored proposal is what the page shows (and what "Approve" acts on).
  assert.equal(by[3]?.proposal.saved, true)
  assert.equal(by[3]?.proposal.capHit, 2_000_000)
  // The admin row keeps the GM note (admin page only).
  assert.equal(by[1]?.current?.gmNote, 'a private note')
  assert.equal(openProposalCount(rows), 1)
})

void test('an AI skater (no player row) gets a row from its own deals; no fresh proposal is made', () => {
  const ai: AdminMember = {
    playerId: null,
    name: 'Gill',
    jerseyNumber: null,
    position: 'RW',
    isAi: true,
  }
  const rows = buildAdminRows({
    members: [ai],
    deals: [
      deal({
        id: 20,
        playerId: null,
        aiName: 'Gill',
        isAi: true,
        status: 'proposed',
        approvedAt: null,
        contractType: 'two-way',
        capHit: 850_000,
        lengthYears: 1,
        signedSeasonId: sid(27, 2),
      }),
      deal({ id: 21, playerId: 5, status: 'proposed' }),
    ],
    inputs: [],
    proposals: new Map(),
    clock,
  })
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.playerId, null)
  assert.equal(rows[0]?.position, 'RW')
  assert.equal(rows[0]?.status, 'waiting')
  assert.equal(rows[0]?.proposal.saved, true)
  assert.equal(rows[0]?.proposal.capHit, 850_000)
  assert.equal(openProposalCount(rows), 1)
})

void test('history: replaced deals that were once approved, newest first, at most 4', () => {
  const replaced = (id: number, approved: boolean) =>
    deal({
      id,
      playerId: 1,
      status: 'replaced',
      approvedAt: approved ? new Date('2026-01-01T00:00:00Z') : null,
      replacedAt: new Date('2026-02-01T00:00:00Z'),
    })
  const rows = buildAdminRows({
    members: [members[0]!],
    deals: [
      replaced(9, true),
      replaced(8, false),
      replaced(7, true),
      replaced(6, true),
      replaced(5, true),
      replaced(4, true),
    ],
    inputs,
    proposals: proposeAll(inputs),
    clock,
  })
  assert.deepEqual(
    rows[0]?.history.map((h) => h.id),
    [9, 7, 6, 5],
  )
  assert.equal(rows[0]?.historyTotal, 5)
})

void test('rows that need the GM come first, then A to Z', () => {
  const rows = buildAdminRows({
    members,
    deals: [deal({ id: 10, playerId: 1 })],
    inputs,
    proposals: proposeAll(inputs),
    clock,
  })
  assert.deepEqual(
    sortAdminRows(rows).map((r) => r.gamertag),
    ['Beev', 'Raz', 'Silky'],
  )
})

void test('the admin rows carry the in-depth explanation of the proposal, the deal and the history', () => {
  const rows = buildAdminRows({
    members: [members[0]!],
    deals: [
      deal({ id: 30, playerId: 1, explanation: 'Current reason.' }),
      deal({
        id: 31,
        playerId: 1,
        status: 'proposed',
        approvedAt: null,
        explanation: 'Proposal reason.',
      }),
      deal({ id: 32, playerId: 1, status: 'replaced', explanation: 'Old reason.' }),
    ],
    inputs,
    proposals: proposeAll(inputs),
    clock,
  })
  assert.equal(rows[0]?.current?.explanation, 'Current reason.')
  assert.equal(rows[0]?.proposal.explanation, 'Proposal reason.')
  assert.equal(rows[0]?.history[0]?.explanation, 'Old reason.')
  // No stored proposal: the rule's fresh one carries its own explanation (empty without a clock).
  const fresh = buildAdminRows({
    members: [members[0]!],
    deals: [],
    inputs,
    proposals: proposeAll(inputs, { calendar: cal, currentIndex: clock.currentIndex }),
    clock,
  })
  assert.match(fresh[0]?.proposal.explanation ?? '', /the site's proposal for a new deal/)
})
