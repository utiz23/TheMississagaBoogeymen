import test from 'node:test'
import assert from 'node:assert/strict'
import {
  SEASON,
  capSheetOf,
  makeDeadlineRig,
  snapshotOf,
  type DeadlineRig,
} from './deadline-fixtures.ts'
import { formatPreview, previewDeadline, runCli, type CliLoaders } from './deadline-cli.ts'
import type { FoDeadlineStore } from './deadline.ts'

/** A store that fails the test on any write: the preview must be read only. */
function readOnly(store: FoDeadlineStore): FoDeadlineStore {
  const boom = (name: string) => async (): Promise<never> => {
    throw new Error(`the preview called ${name}`)
  }
  return {
    ...store,
    openNegotiation: boom('openNegotiation'),
    updateNegotiation: boom('updateNegotiation'),
    setSheet: boom('setSheet'),
    acceptDefault: boom('acceptDefault'),
    executeAgreedDeal: boom('executeAgreedDeal'),
    audit: boom('audit'),
  }
}

function loaders(rig: DeadlineRig): CliLoaders & { loaded: string[] } {
  const loaded: string[] = []
  return {
    loaded,
    loadPreview: async () => {
      loaded.push('preview')
      return { store: readOnly(rig.store), web: rig.web, now: () => rig.clock.now }
    },
    loadRun: async () => {
      loaded.push('run')
      return rig.deps
    },
  }
}

function io() {
  const out: string[] = []
  const err: string[] = []
  return { out, err, io: { out: (l: string) => out.push(l), err: (l: string) => err.push(l) } }
}

test('cli: no flag, or both flags, is a usage error (exit 2) and loads nothing', async () => {
  const rig = makeDeadlineRig()
  const l = loaders(rig)
  const a = io()
  assert.equal(await runCli([], {}, a.io, l), 2)
  assert.equal(await runCli(['--preview', '--run'], {}, a.io, l), 2)
  assert.deepEqual(l.loaded, [])
  assert.ok(a.err.some((x) => x.startsWith('usage')))
})

test('cli: --run is refused unless FO_DEADLINE_RUN=1, and nothing is loaded or written', async () => {
  const rig = makeDeadlineRig()
  const l = loaders(rig)
  const a = io()
  assert.equal(await runCli(['--run'], {}, a.io, l), 1)
  assert.equal(await runCli(['--run'], { FO_DEADLINE_RUN: 'yes' }, a.io, l), 1)
  assert.deepEqual(l.loaded, [])
  assert.equal(rig.st.talks.size, 0)
  assert.match(a.err.join('\n'), /FO_DEADLINE_RUN=1/)
})

test('cli: --run with the guard signs the players and exits 0', async () => {
  const rig = makeDeadlineRig()
  const a = io()
  assert.equal(await runCli(['--run'], { FO_DEADLINE_RUN: '1' }, a.io, loaders(rig)), 0)
  assert.equal(rig.st.dealsWritten.length, 4)
  assert.match(a.out.join('\n'), /signed 4/)
})

test('cli: --run before the deadline signs nothing and exits 1', async () => {
  const rig = makeDeadlineRig({ now: '2027-01-12T20:00:00.000Z' })
  const a = io()
  assert.equal(await runCli(['--run'], { FO_DEADLINE_RUN: '1' }, a.io, loaders(rig)), 1)
  assert.equal(rig.st.talks.size, 0)
  assert.match(a.out.join('\n'), /not_due/)
})

test('cli: --preview lists who would be signed, at what terms, and writes nothing', async () => {
  const rig = makeDeadlineRig({ now: '2027-01-05T17:00:00.000Z' })
  rig.st.noSign.add(4)
  const a = io()
  assert.equal(await runCli(['--preview'], {}, a.io, loaders(rig)), 0)
  const text = a.out.join('\n')
  assert.match(text, /Read only/)
  assert.match(text, /Deadline: 2027-01-12 17:00 \(America\/Edmonton\)/)
  assert.match(text, /WOULD SIGN/)
  for (const n of ['Player A', 'Player B', 'Player C']) assert.match(text, new RegExp(n))
  assert.match(text, /one-way, \$4,000,000 a season, 3 seasons \(this season included\)/)
  assert.match(text, /standing deal/)
  assert.match(text, /Do not sign \(flagged[^)]*\): Player D/)
  assert.equal(rig.st.talks.size, 0)
  assert.equal(rig.st.audits.length, 0)
  assert.equal(rig.ops.posts.length, 0)
  assert.equal(rig.scored.calls, 0)
})

test('preview: a table offer, a block, a skip and a "Leave me out" player are all named', async () => {
  const rig = makeDeadlineRig({
    now: '2027-01-05T17:00:00.000Z',
    candidates: {
      1: {
        talkState: 'ended',
        lastOffer: { contractType: 'one-way', capHit: 4_500_000, seasons: 3 },
      },
      2: { pressLevel: 'out' },
      3: { talkState: 'frozen' },
      4: { talkState: 'ended', talkSnapshot: snapshotOf(9_000_000) },
    },
    cap: { cap: 76_000_000 },
  })
  const text = (
    await previewDeadline({ store: rig.store, web: rig.web, now: () => rig.clock.now })
  ).join('\n')
  assert.match(text, /Ray's last offer on the table/)
  assert.match(text, /"Leave me out": signed silently/)
  assert.match(text, /NOT SIGNED, BLOCKED/)
  assert.match(text, /over the cap by/)
  assert.match(text, /SKIPPED[\s\S]*Player C \(gt_player_C\): his talk is frozen/)
})

test('preview: open goals and a failed fair deal read are shown, not hidden', async () => {
  const rig = makeDeadlineRig({ now: '2027-01-05T17:00:00.000Z', candidates: { 1: {}, 2: {} } })
  rig.st.goals.set(1, [
    {
      id: 1,
      playerId: 1,
      clubSeasonId: 27,
      setter: 'ray',
      kind: 'points_pg',
      spec: {},
      status: 'active',
      fromAt: null,
      result: null,
      threadId: null,
      proposedAt: '2026-12-20T00:00:00.000Z',
      decidedAt: null,
      checkedAt: null,
    },
  ])
  const fair = rig.web.fairDeal
  rig.web.fairDeal = async (id) => (id === 2 ? { status: 'unavailable' } : fair(id))
  const text = (
    await previewDeadline({ store: rig.store, web: rig.web, now: () => rig.clock.now })
  ).join('\n')
  assert.match(text, /1 open goal\(s\) will be scored first/)
  assert.match(text, /CANNOT READ YET[\s\S]*Player B/)
})

test('preview: a failed cap sheet read says so and lists no deal', async () => {
  const rig = makeDeadlineRig({ now: '2027-01-05T17:00:00.000Z' })
  rig.web.state.cap = { status: 'unavailable' }
  const text = (
    await previewDeadline({ store: rig.store, web: rig.web, now: () => rig.clock.now })
  ).join('\n')
  assert.match(text, /Cannot plan: the cap sheet could not be read/)
  assert.doesNotMatch(text, /WOULD SIGN/)
})

test('preview: a season with no end date says the run signs nobody', () => {
  const lines = formatPreview({
    now: new Date('2027-01-05T17:00:00.000Z'),
    season: { ...SEASON, endsAt: null },
    deadlineOn: true,
    items: [],
    cap: capSheetOf([]),
    noSign: [],
    problem: null,
  })
  assert.match(lines.join('\n'), /no end date/)
})

test('preview: switch state is printed', async () => {
  const rig = makeDeadlineRig({ now: '2027-01-05T17:00:00.000Z' })
  rig.st.settings = { ...rig.st.settings, deadlineOn: false }
  const text = (
    await previewDeadline({ store: rig.store, web: rig.web, now: () => rig.clock.now })
  ).join('\n')
  assert.match(text, /deadline_on is OFF/)
})
