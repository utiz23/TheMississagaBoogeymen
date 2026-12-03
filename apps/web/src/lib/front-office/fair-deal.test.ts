/* eslint-disable @typescript-eslint/dot-notation -- tsc needs brackets for process.env */
import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { INTERNAL_TOKEN_HEADER } from '../discord/internal-token.ts'
import type { TitleLine } from '../contracts/history.ts'
import { proposeContract, type ProposalInput } from '../contracts/proposal.ts'
import { capForValue, seasonsForValue, standardType } from '../contracts/size.ts'
import {
  FAIR_DEAL_RULE_VERSION,
  buildSnapshot,
  handleFairDeal,
  parsePlayerId,
  type FairDealDeps,
  type FairDealLoad,
} from './fair-deal.ts'
import { authOf } from './http.ts'

const TOKEN = 'q'.repeat(32)
const NOW = new Date('2026-12-03T18:00:00Z')

const line = (over: Partial<TitleLine>): TitleLine => ({
  titleOrder: 26,
  skaterGp: 0,
  points: 0,
  goalieGp: 0,
  goalieWins: null,
  savePct: null,
  position: null,
  source: 'ea',
  ...over,
})

// "Player A" style fixtures: no real names, only numbers.
const FORWARD: ProposalInput = {
  playerId: 11,
  lines: [
    line({ titleOrder: 25, skaterGp: 300, points: 480, position: 'center' }),
    line({ titleOrder: 26, skaterGp: 220, points: 410, position: 'center' }),
  ],
  preferredPosition: 'center',
}
const DEFENCE: ProposalInput = {
  playerId: 12,
  lines: [line({ titleOrder: 26, skaterGp: 90, points: 120, position: 'defenseMen' })],
  preferredPosition: 'defenseMen',
}
const GOALIE: ProposalInput = {
  playerId: 13,
  lines: [
    line({ titleOrder: 26, goalieGp: 140, goalieWins: 80, savePct: 78.4, position: 'goalie' }),
  ],
}
const ROOKIE: ProposalInput = { playerId: 14, lines: [] }
const DEPTH: ProposalInput = {
  playerId: 15,
  lines: [line({ titleOrder: 26, skaterGp: 12, points: 8, position: 'leftWing' })],
}

const FIXTURES = [FORWARD, DEFENCE, GOALIE, ROOKIE, DEPTH]

const eligible = (input: ProposalInput): FairDealLoad => ({ eligible: true, input })

function deps(load: FairDealDeps['load']): FairDealDeps {
  return { load, now: () => NOW }
}

const auth = { token: TOKEN, expected: TOKEN }

void test('the snapshot of a fixture player equals proposeContract', () => {
  for (const input of FIXTURES) {
    const snap = buildSnapshot(input, NOW)
    const p = proposeContract(input)
    assert.equal(snap.fair.capHit, p.capHit)
    assert.equal(snap.fair.seasons, p.lengthYears)
    assert.equal(snap.fair.contractType, p.contractType === 'one-way' ? 'one-way' : 'two-way')
    assert.equal(snap.ruleVersion, FAIR_DEAL_RULE_VERSION)
    assert.equal(snap.at, NOW.toISOString())
  }
})

void test('the value is the one the size rule used: it reproduces the cap hit, term and type', () => {
  for (const input of [FORWARD, DEFENCE, GOALIE, DEPTH]) {
    const snap = buildSnapshot(input, NOW)
    const role = (snap.inputs as { role: 'skater' | 'goalie' }).role
    assert.equal(capForValue(snap.fair.value, role), snap.fair.capHit)
    assert.equal(seasonsForValue(snap.fair.value), snap.fair.seasons)
    assert.equal(standardType(snap.fair.value), snap.fair.contractType)
  }
})

void test('a player with no history gets the entry-level deal as a two-way snapshot', () => {
  const snap = buildSnapshot(ROOKIE, NOW)
  assert.equal(snap.fair.contractType, 'two-way')
  assert.equal(snap.fair.capHit, 850_000)
  assert.equal(snap.fair.seasons, 3)
  assert.equal(snap.fair.value, 0)
  assert.equal((snap.inputs as { noHistory: boolean }).noHistory, true)
})

void test('the inputs summary holds numbers only', () => {
  const inputs = buildSnapshot(FORWARD, NOW).inputs as Record<string, unknown>
  assert.deepEqual(Object.keys(inputs).sort(), [
    'capped',
    'games',
    'group',
    'noHistory',
    'ppg',
    'quality',
    'role',
    'sample',
    'savePct',
    'titleLines',
    'weightedGames',
    'winRate',
  ])
  const typed = inputs as { games: number; titleLines: number }
  assert.equal(typed.games, 520)
  assert.equal(typed.titleLines, 2)
})

void test('the route needs the token: 404 without, wrong or short token, and no read happens', async () => {
  let reads = 0
  const d = deps(() => {
    reads += 1
    return Promise.resolve(eligible(FORWARD))
  })
  for (const a of [
    { token: null, expected: TOKEN },
    { token: 'wrong'.padEnd(32, 'x'), expected: TOKEN },
    { token: 'short', expected: 'short' },
    { token: TOKEN, expected: undefined },
  ]) {
    const res = await handleFairDeal(a, '11', d)
    assert.equal(res.status, 404)
  }
  assert.equal(reads, 0)
})

void test('authOf reads the header the discord service sends and the shared server token', () => {
  const request = new Request('http://x/internal/front-office/cap-sheet', {
    headers: { [INTERNAL_TOKEN_HEADER]: 'abc' },
  })
  const before = process.env['DISCORD_INTERNAL_TOKEN']
  process.env['DISCORD_INTERNAL_TOKEN'] = TOKEN
  try {
    assert.deepEqual(authOf(request), { token: 'abc', expected: TOKEN })
    assert.equal(authOf(new Request('http://x/')).token, null)
  } finally {
    if (before === undefined) delete process.env['DISCORD_INTERNAL_TOKEN']
    else process.env['DISCORD_INTERNAL_TOKEN'] = before
  }
})

void test('an eligible player gets the snapshot as JSON, never cached', async () => {
  const res = await handleFairDeal(
    auth,
    '11',
    deps(() => Promise.resolve(eligible(FORWARD))),
  )
  assert.equal(res.status, 200)
  assert.equal(res.headers.get('cache-control'), 'no-store')
  assert.deepEqual(await res.json(), JSON.parse(JSON.stringify(buildSnapshot(FORWARD, NOW))))
})

void test('an AI player, a non-member or a player with no approved deal gives 404', async () => {
  const res = await handleFairDeal(
    auth,
    '99',
    deps(() => Promise.resolve({ eligible: false, input: { playerId: 99, lines: [] } })),
  )
  assert.equal(res.status, 404)
})

void test('a bad player id gives 404 without a read', async () => {
  let reads = 0
  const d = deps(() => {
    reads += 1
    return Promise.resolve(eligible(FORWARD))
  })
  for (const id of ['', '0', '-1', '1.5', 'abc', '01', '1e3', '99999999999', '1 or 1=1']) {
    assert.equal((await handleFairDeal(auth, id, d)).status, 404, id)
  }
  assert.equal(reads, 0)
  assert.equal(parsePlayerId('42'), 42)
})

void test('a failed read gives 503, never a snapshot of an empty history', async () => {
  const res = await handleFairDeal(
    auth,
    '11',
    deps(() => Promise.reject(new Error('db down'))),
  )
  assert.equal(res.status, 503)
})

void test('no private deal field is in the response', async () => {
  for (const input of FIXTURES) {
    const text = JSON.stringify(
      await (
        await handleFairDeal(
          auth,
          '11',
          deps(() => Promise.resolve(eligible(input))),
        )
      ).json(),
    )
    for (const key of [
      'gm_note',
      'gmNote',
      'why',
      'explanation',
      'note',
      'proposedBy',
      'name',
      'gamertag',
    ]) {
      assert.ok(!text.includes(`"${key}"`), `${key} must not be in the fair deal`)
    }
  }
})

void test('the rule version is pinned to the size rule: change size.ts or proposal.ts and bump it', () => {
  const read = (f: string) => readFileSync(new URL(`../contracts/${f}`, import.meta.url), 'utf8')
  const hash = createHash('sha256')
    .update(read('size.ts'))
    .update(read('proposal.ts'))
    .digest('hex')
  assert.equal(FAIR_DEAL_RULE_VERSION, 'contracts-v2.1')
  assert.equal(
    hash.slice(0, 16),
    'b553c430bfa91660',
    'size.ts or proposal.ts changed: bump FAIR_DEAL_RULE_VERSION and update this hash',
  )
})
