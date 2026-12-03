import test from 'node:test'
import assert from 'node:assert/strict'
import {
  CONTRACT_NOTICE_TEXT,
  approveAllBox,
  approveBox,
  editApproveBox,
  proposeAgainBox,
  setSeasonEndBox,
  startSeasonBox,
  type ContractActionDeps,
} from './contract-actions.ts'
import type { Proposal } from '../../../lib/contracts/proposal.ts'

/** Tasks contracts-a and contracts-v2: the GM actions. Fakes only: no database. */

const NOW = new Date('2026-11-28T20:00:00Z')
const SEASON = { titleId: 7, seasonId: 31, label: 'Season 2, NHL 27' }
const ADMIN = { playerId: 2, name: 'Silky' }
const FRESH: Proposal = {
  contractType: 'one-way',
  capHit: 4_600_000,
  lengthYears: 3,
  why: 'Whole known history: 1.97 points per game over 200 skater games (...)',
  explanation: 'The long reason.\n\nSecond paragraph.',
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
    /** What the GM edit throws (for example the retryable error of the override hook). */
    saveGmThrows?: Error
    member?: boolean
    title?: boolean
    stored?: 'match' | 'none' | 'other'
    openCount?: number
    seasonResult?: Awaited<ReturnType<ContractActionDeps['setSeasonEnd']>>
  } = {},
) {
  const {
    admin = true,
    saveGmThrows,
    member = true,
    title = true,
    stored = 'match',
    openCount = 27,
    seasonResult = { ok: true, id: 31 } as const,
  } = opts
  const calls: string[] = []
  const writes: { kind: string; args: Record<string, unknown> }[] = []
  let storedNow = stored
  const deps: ContractActionDeps = {
    requireAdmin: () => {
      calls.push('requireAdmin')
      return admin ? Promise.resolve(ADMIN) : Promise.reject(new Error('NEXT_REDIRECT'))
    },
    now: () => NOW,
    currentSeason: () => Promise.resolve(title ? SEASON : null),
    approveAll: (now) => {
      calls.push('approveAll')
      writes.push({ kind: 'approveAll', args: { now } })
      return Promise.resolve(openCount)
    },
    setSeasonEnd: (a) => {
      calls.push('setSeasonEnd')
      writes.push({ kind: 'setSeasonEnd', args: a })
      return Promise.resolve(seasonResult)
    },
    startSeason: (a) => {
      calls.push('startSeason')
      writes.push({ kind: 'startSeason', args: a })
      return Promise.resolve(seasonResult)
    },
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
      return saveGmThrows === undefined ? Promise.resolve(2) : Promise.reject(saveGmThrows)
    },
  }
  return { deps, calls, writes }
}

void test('every action checks the admin first and changes nothing for a non-admin', async () => {
  for (const run of [
    approveBox,
    editApproveBox,
    proposeAgainBox,
    setSeasonEndBox,
    startSeasonBox,
  ]) {
    const f = fakes({ admin: false })
    await assert.rejects(run(form(SEEN), f.deps), /NEXT_REDIRECT/)
    assert.deepEqual(f.calls, ['requireAdmin'])
    assert.equal(f.writes.length, 0)
  }
  const f = fakes({ admin: false })
  await assert.rejects(approveAllBox(f.deps), /NEXT_REDIRECT/)
  assert.deepEqual(f.calls, ['requireAdmin'])
  assert.equal(f.writes.length, 0)
})

void test('approve all: one write, the admin first, a notice with the result', async () => {
  const f = fakes()
  assert.deepEqual(await approveAllBox(f.deps), { ok: true, code: 'approved_all' })
  assert.deepEqual(f.calls, ['requireAdmin', 'approveAll'])
  assert.deepEqual(f.writes, [{ kind: 'approveAll', args: { now: NOW } }])
  const none = fakes({ openCount: 0 })
  assert.deepEqual(await approveAllBox(none.deps), { ok: true, code: 'nothing_to_approve' })
})

void test('season end: a date or an empty field (clears the end); a bad date writes nothing', async () => {
  const f = fakes()
  assert.deepEqual(await setSeasonEndBox(form({ seasonId: '31', date: '2027-01-28' }), f.deps), {
    ok: true,
    code: 'season_end',
  })
  assert.deepEqual(f.writes[0], {
    kind: 'setSeasonEnd',
    args: { seasonId: 31, endsAt: new Date('2027-01-28T00:00:00Z') },
  })
  await setSeasonEndBox(form({ seasonId: '31', date: '' }), f.deps)
  assert.deepEqual(f.writes[1]?.args, { seasonId: 31, endsAt: null })
  for (const bad of [{ date: '28/01/2027' }, { date: '2027-02-31' }, { seasonId: 'x' }]) {
    const g = fakes()
    const r = await setSeasonEndBox(form({ seasonId: '31', date: '2027-01-28', ...bad }), g.deps)
    assert.equal(r.ok, false)
    assert.equal(r.code, 'bad_input')
    assert.equal(g.writes.length, 0)
  }
  const refused = fakes({ seasonResult: { ok: false, code: 'bad_date' } })
  assert.deepEqual(
    await setSeasonEndBox(form({ seasonId: '31', date: '2020-01-01' }), refused.deps),
    {
      ok: false,
      code: 'bad_date',
    },
  )
})

void test('start next season: the title and the start date, nothing else', async () => {
  const f = fakes()
  assert.deepEqual(await startSeasonBox(form({ gameTitleId: '7', date: '2027-01-28' }), f.deps), {
    ok: true,
    code: 'season_started',
  })
  assert.deepEqual(f.writes[0], {
    kind: 'startSeason',
    args: { gameTitleId: 7, startsAt: new Date('2027-01-28T00:00:00Z') },
  })
  const bad = fakes()
  assert.equal((await startSeasonBox(form({ gameTitleId: '7', date: '' }), bad.deps)).ok, false)
  assert.equal(bad.writes.length, 0)
  const full = fakes({ seasonResult: { ok: false, code: 'bad_number' } })
  assert.deepEqual(
    await startSeasonBox(form({ gameTitleId: '7', date: '2027-01-28' }), full.deps),
    {
      ok: false,
      code: 'bad_number',
    },
  )
})

void test('approve: the stored proposal the GM saw becomes the approved deal', async () => {
  const f = fakes()
  const r = await approveBox(form(SEEN), f.deps)
  assert.deepEqual(r, { ok: true, code: 'approved' })
  assert.equal(f.writes.length, 1)
  assert.deepEqual(f.writes[0]?.args, {
    playerId: 8,
    expected: { contractType: 'one-way', capHit: 4_600_000, lengthYears: 3 },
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

void test("edit and approve: the GM's own numbers, with the note, from the current season", async () => {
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
      signedTitleId: 7,
      signedSeasonId: 31,
      now: NOW,
      actor: ADMIN,
    },
  })
})

const EDIT = {
  playerId: '8',
  contractType: 'two-way',
  lengthYears: '1',
  capHit: '850000',
  gmNote: 'a reason',
}

void test('edit and approve passes the admin as the actor and the GM note as the private override note source', async () => {
  const f = fakes()
  await editApproveBox(form(EDIT), f.deps)
  const args = f.writes[0]?.args
  assert.ok(args)
  assert.deepEqual(args.actor, ADMIN)
  assert.equal(args.gmNote, 'a reason')
})

void test('FO3: editing the deal of YOUR OWN player needs the typed name; a wrong or empty name writes nothing', async () => {
  for (const typed of [undefined, '', 'Silk', 'Player A']) {
    const f = fakes({ member: true })
    const fields = { ...EDIT, playerId: String(ADMIN.playerId) }
    const r = await editApproveBox(
      form(typed === undefined ? fields : { ...fields, confirmName: typed }),
      f.deps,
    )
    assert.deepEqual(r, { ok: false, code: 'name_required' })
    assert.equal(f.writes.length, 0)
  }
})

void test('FO3: the typed name matches ignoring case and spaces, then the edit is saved', async () => {
  const f = fakes()
  const r = await editApproveBox(
    form({ ...EDIT, playerId: String(ADMIN.playerId), confirmName: '  sILKY ' }),
    f.deps,
  )
  assert.deepEqual(r, { ok: true, code: 'edited' })
  assert.equal(f.writes.length, 1)
})

void test("FO3: another player's deal needs no name", async () => {
  const f = fakes()
  assert.deepEqual(await editApproveBox(form(EDIT), f.deps), { ok: true, code: 'edited' })
})

void test('FO3: bad numbers on your own deal are reported as bad input, not as a missing name', async () => {
  const f = fakes()
  const r = await editApproveBox(
    form({ ...EDIT, playerId: String(ADMIN.playerId), lengthYears: '9' }),
    f.deps,
  )
  assert.equal(r.ok, false)
  assert.equal(r.code, 'bad_input')
})

void test('override hook: a retryable write error (a deadlock rolled the edit back) is a clean "try again" notice', async () => {
  const retryable = Object.assign(new Error('internal text with SQL'), { retryable: true })
  const f = fakes({ saveGmThrows: retryable })
  const r = await editApproveBox(form(EDIT), f.deps)
  assert.deepEqual(r, { ok: false, code: 'busy' })
  assert.match(CONTRACT_NOTICE_TEXT.busy ?? '', /Nothing was saved/)
  assert.ok(!JSON.stringify(r).includes('SQL'))
})

void test('override hook: any other write error is not swallowed', async () => {
  const boom = new Error('connection lost')
  const f = fakes({ saveGmThrows: boom })
  await assert.rejects(editApproveBox(form(EDIT), f.deps), (e: unknown) => e === boom)
  const notRetry = fakes({ saveGmThrows: Object.assign(new Error('x'), { retryable: false }) })
  await assert.rejects(editApproveBox(form(EDIT), notRetry.deps), /x/)
})

void test('the notice texts for the two new codes are fixed text', () => {
  assert.match(CONTRACT_NOTICE_TEXT.name_required ?? '', /own deal/)
  assert.match(CONTRACT_NOTICE_TEXT.busy ?? '', /Try again/)
})

void test('edit and approve: bad numbers write nothing', async () => {
  for (const bad of [
    { lengthYears: '8' },
    { capHit: '849000' },
    { capHit: '20800001' },
    { contractType: 'entry-level', capHit: '1100000' },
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
        explanation: FRESH.explanation,
        signedTitleId: 7,
        signedSeasonId: 31,
        now: NOW,
      },
    },
  ])
})

void test('a guest (not a team member) gets no deal from any action', async () => {
  for (const run of [approveBox, editApproveBox, proposeAgainBox]) {
    const f = fakes({ member: false })
    const r = await run(form({ ...SEEN, lengthYears: '2', capHit: '2000000' }), f.deps)
    assert.deepEqual(r, { ok: false, code: 'not_member' })
    assert.equal(f.writes.length, 0)
  }
})

void test('no season has started: nothing is written', async () => {
  const f = fakes({ title: false })
  assert.deepEqual(await proposeAgainBox(form({ playerId: '8' }), f.deps), {
    ok: false,
    code: 'no_title',
  })
  assert.equal(f.writes.length, 0)
})
