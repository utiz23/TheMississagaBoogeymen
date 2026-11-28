import test from 'node:test'
import assert from 'node:assert/strict'
import {
  approveBox,
  editApproveBox,
  proposeAgainBox,
  type ContractActionDeps,
} from './contract-actions.ts'
import type { Proposal } from '../../../lib/contracts/proposal.ts'

/** Task contracts-a: the GM actions. Fakes only: no database. */

const NOW = new Date('2026-11-28T20:00:00Z')
const TITLE = { id: 3, name: 'NHL 27' }
const FRESH: Proposal = {
  contractType: 'one-way',
  capHit: 4_600_000,
  lengthYears: 3,
  why: 'Rank 4 of 6 by average game score in NHL 27 (...)',
  rank: 4,
  ranked: 6,
}

function form(fields: Record<string, string>): FormData {
  const f = new FormData()
  for (const [k, v] of Object.entries(fields)) f.append(k, v)
  return f
}

const SEEN = { playerId: '8', contractType: 'one-way', capHit: '4600000', lengthYears: '3' }

function fakes(
  opts: {
    admin?: boolean
    member?: boolean
    title?: boolean
    stored?: 'match' | 'none' | 'other'
  } = {},
) {
  const { admin = true, member = true, title = true, stored = 'match' } = opts
  const calls: string[] = []
  const writes: { kind: string; args: Record<string, unknown> }[] = []
  let storedNow = stored
  const deps: ContractActionDeps = {
    requireAdmin: () => {
      calls.push('requireAdmin')
      return admin ? Promise.resolve({}) : Promise.reject(new Error('NEXT_REDIRECT'))
    },
    now: () => NOW,
    currentTitle: () => Promise.resolve(title ? TITLE : null),
    isMember: (playerId) => {
      calls.push(`isMember:${String(playerId)}`)
      return Promise.resolve(member)
    },
    freshProposal: () => {
      calls.push('fresh')
      return Promise.resolve(FRESH)
    },
    saveProposal: (a) => {
      calls.push('saveProposal')
      writes.push({ kind: 'saveProposal', args: a })
      storedNow = 'match'
      return Promise.resolve(1)
    },
    approveProposal: (a) => {
      calls.push('approveProposal')
      writes.push({ kind: 'approveProposal', args: a })
      if (storedNow === 'none') return Promise.resolve({ ok: false, code: 'no_proposal' } as const)
      if (storedNow === 'other') return Promise.resolve({ ok: false, code: 'changed' } as const)
      return Promise.resolve({ ok: true, id: 1 } as const)
    },
    saveGmDeal: (a) => {
      calls.push('saveGmDeal')
      writes.push({ kind: 'saveGmDeal', args: a })
      return Promise.resolve(2)
    },
  }
  return { deps, calls, writes }
}

void test('every action checks the admin first and changes nothing for a non-admin', async () => {
  for (const run of [approveBox, editApproveBox, proposeAgainBox]) {
    const f = fakes({ admin: false })
    await assert.rejects(run(form(SEEN), f.deps), /NEXT_REDIRECT/)
    assert.deepEqual(f.calls, ['requireAdmin'])
    assert.equal(f.writes.length, 0)
  }
})

void test('approve: the stored proposal the GM saw becomes the approved deal', async () => {
  const f = fakes()
  const r = await approveBox(form(SEEN), f.deps)
  assert.deepEqual(r, { ok: true, code: 'approved' })
  assert.equal(f.writes.length, 1)
  assert.deepEqual(f.writes[0]?.args, {
    playerId: 8,
    expected: { contractType: 'one-way', capHit: 4_600_000, lengthYears: 3 },
    signedTitleId: 3,
    now: NOW,
  })
})

void test('approve: a proposal that was only computed is stored first, then approved', async () => {
  const f = fakes({ stored: 'none' })
  const r = await approveBox(form(SEEN), f.deps)
  assert.deepEqual(r, { ok: true, code: 'approved' })
  assert.deepEqual(
    f.writes.map((w) => w.kind),
    ['approveProposal', 'saveProposal', 'approveProposal'],
  )
  assert.equal(f.writes[1]?.args.why, FRESH.why)
})

void test('approve: when the rule says something else now, nothing is approved', async () => {
  const f = fakes({ stored: 'none' })
  const r = await approveBox(form({ ...SEEN, capHit: '4700000' }), f.deps)
  assert.deepEqual(r, { ok: false, code: 'changed' })
  assert.ok(!f.writes.some((w) => w.kind === 'saveProposal'))
})

void test('approve: a stored proposal that changed meanwhile is refused', async () => {
  const f = fakes({ stored: 'other' })
  assert.deepEqual(await approveBox(form(SEEN), f.deps), { ok: false, code: 'changed' })
})

void test("edit and approve: the GM's own numbers, with the note, in the default title", async () => {
  const f = fakes()
  const r = await editApproveBox(
    form({
      playerId: '8',
      contractType: 'two-way',
      lengthYears: '1',
      capHit: '850,000',
      gmNote: ' New guy. ',
    }),
    f.deps,
  )
  assert.deepEqual(r, { ok: true, code: 'edited' })
  assert.deepEqual(f.writes[0], {
    kind: 'saveGmDeal',
    args: {
      playerId: 8,
      input: { contractType: 'two-way', capHit: 850_000, lengthYears: 1 },
      gmNote: 'New guy.',
      signedTitleId: 3,
      now: NOW,
    },
  })
})

void test('edit and approve: bad numbers write nothing', async () => {
  for (const bad of [
    { lengthYears: '12' },
    { capHit: '50' },
    { contractType: 'nope' },
    { gmNote: 'x'.repeat(400) },
  ]) {
    const f = fakes()
    const r = await editApproveBox(
      form({ playerId: '8', contractType: 'one-way', lengthYears: '2', capHit: '2000000', ...bad }),
      f.deps,
    )
    assert.equal(r.ok, false)
    assert.equal(r.code, 'bad_input')
    assert.equal(f.writes.length, 0)
  }
})

void test("propose again: stores the rule's fresh proposal, with its why, and approves nothing", async () => {
  const f = fakes()
  const r = await proposeAgainBox(form({ playerId: '8' }), f.deps)
  assert.deepEqual(r, { ok: true, code: 'proposed' })
  assert.deepEqual(f.writes, [
    {
      kind: 'saveProposal',
      args: {
        playerId: 8,
        input: { contractType: 'one-way', capHit: 4_600_000, lengthYears: 3 },
        why: FRESH.why,
        signedTitleId: 3,
        now: NOW,
      },
    },
  ])
})

void test('a guest or an AI goalie (not a current member) gets no deal from any action', async () => {
  for (const run of [approveBox, editApproveBox, proposeAgainBox]) {
    const f = fakes({ member: false })
    const r = await run(form({ ...SEEN, lengthYears: '2', capHit: '2000000' }), f.deps)
    assert.deepEqual(r, { ok: false, code: 'not_member' })
    assert.equal(f.writes.length, 0)
  }
})

void test('no default title: nothing is written', async () => {
  const f = fakes({ title: false })
  assert.deepEqual(await proposeAgainBox(form({ playerId: '8' }), f.deps), {
    ok: false,
    code: 'no_title',
  })
  assert.equal(f.writes.length, 0)
})
