import test from 'node:test'
import assert from 'node:assert/strict'
import type { ContractRow } from '@eanhl/db/queries'
import { buildAdminRows, sortAdminRows } from './admin.ts'
import { proposeAll, type ProposalInput } from './proposal.ts'
import type { TitleClock } from './view.ts'

const clock: TitleClock = { titleOrders: [26, 27, 28], currentOrder: 28, currentName: 'NHL 28' }

const inputs: ProposalInput[] = [
  { playerId: 1, totalGames: 129, titleGames: 61, avgScore: 9.8, role: 'skater' },
  { playerId: 2, totalGames: 22, titleGames: 22, avgScore: 7.1, role: 'skater' },
  { playerId: 3, totalGames: 80, titleGames: 30, avgScore: 6.0, role: 'skater' },
]
const members = [
  { id: 1, gamertag: 'Silky', jerseyNumber: 10 },
  { id: 2, gamertag: 'Beev', jerseyNumber: 14 },
  { id: 3, gamertag: 'Raz', jerseyNumber: null },
]

function deal(over: Partial<ContractRow>): ContractRow {
  return {
    id: 1,
    playerId: 1,
    contractType: 'one-way',
    capHit: 5_000_000,
    lengthYears: 3,
    signedTitleId: 3,
    signedTitleName: 'NHL 27',
    signedTitleOrder: 27,
    status: 'approved',
    proposedBy: 'site',
    why: 'because',
    gmNote: 'a private note',
    createdAt: new Date('2026-11-28T20:00:00Z'),
    approvedAt: new Date('2026-11-28T20:00:00Z'),
    replacedAt: null,
    ...over,
  }
}

void test("every current member has a row with the rule's proposal and its why", () => {
  const rows = buildAdminRows({
    members,
    deals: [],
    inputs,
    proposals: proposeAll(inputs, 'NHL 28'),
    clock,
  })
  assert.equal(rows.length, 3)
  for (const r of rows) {
    assert.equal(r.status, 'waiting')
    assert.equal(r.current, null)
    assert.equal(r.proposal.saved, false)
    assert.ok(r.proposal.why.length > 0)
  }
  assert.match(rows[0]!.proposal.why, /Rank 1 of 3 by average game score in NHL 28/)
})

void test('status: approved, contract year, free agent, and an open proposal', () => {
  const rows = buildAdminRows({
    members,
    deals: [
      deal({ id: 10, playerId: 1 }), // signed 27 for 3: 2 left at 28 -> approved
      deal({ id: 11, playerId: 2, lengthYears: 1 }), // signed 27 for 1 -> free agent at 28
      deal({ id: 12, playerId: 3 }),
      deal({ id: 13, playerId: 3, status: 'proposed', approvedAt: null, capHit: 2_000_000 }),
    ],
    inputs,
    proposals: proposeAll(inputs, 'NHL 28'),
    clock,
  })
  const by = Object.fromEntries(rows.map((r) => [r.playerId, r]))
  assert.equal(by[1]?.status, 'approved')
  assert.equal(by[1]?.current?.yearsLeft, 2)
  assert.equal(by[2]?.status, 'free-agent')
  assert.equal(by[2]?.current?.state, 'free-agent')
  assert.equal(by[3]?.status, 'proposal-open')
  // The stored proposal is what the page shows (and what "Approve" acts on).
  assert.equal(by[3]?.proposal.saved, true)
  assert.equal(by[3]?.proposal.capHit, 2_000_000)
  // The admin row keeps the GM note (admin page only).
  assert.equal(by[1]?.current?.gmNote, 'a private note')
})

void test('history: replaced deals that were once approved, newest first, at most 3', () => {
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
    ],
    inputs,
    proposals: proposeAll(inputs, 'NHL 28'),
    clock,
  })
  assert.deepEqual(
    rows[0]?.history.map((h) => h.id),
    [9, 7, 6],
  )
})

void test('rows that need the GM come first, then A to Z', () => {
  const rows = buildAdminRows({
    members,
    deals: [deal({ id: 10, playerId: 1 })],
    inputs,
    proposals: proposeAll(inputs, 'NHL 28'),
    clock,
  })
  assert.deepEqual(
    sortAdminRows(rows).map((r) => r.gamertag),
    ['Beev', 'Raz', 'Silky'],
  )
})
