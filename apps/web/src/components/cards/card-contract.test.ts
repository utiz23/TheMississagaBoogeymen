/**
 * Task contracts-a: the card's contract fields (C1a front tag, C2a back panel).
 * Run (after `pnpm --filter @eanhl/db build`):
 *   node --test apps/web/src/components/cards/card-contract.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { cardFromProfile, type CardProfileInput } from './card-adapters.ts'
import { cardContract, contractPanelMode, buildLedger, type CardCareerRow } from './card-model.ts'

const deal = {
  state: 'contract-year' as const,
  capText: '$850K',
  typeText: '2-way deal',
  termText: '1 season',
  termCompact: '1 szn',
  yearsLeft: 1,
  signedShort: 'S2 NHL 27',
}

void test('front tag text: "$850K · CY" in a contract year, plain cap hit, FA for a free agent', () => {
  assert.equal(cardContract(deal).tagText, '$850K · CY')
  assert.equal(cardContract({ ...deal, state: 'active', yearsLeft: 3 }).tagText, '$850K')
  assert.equal(
    cardContract({ ...deal, state: 'free-agent', yearsLeft: 0, capText: '$1.2M' }).tagText,
    'FA',
  )
})

void test('back panel facts: cap hit, type, term and a note with the years left', () => {
  const c = cardContract(deal)
  assert.deepEqual(
    { cap: c.capText, type: c.typeText, term: c.termText, note: c.noteText, state: c.state },
    {
      cap: '$850K',
      type: '2-way deal',
      term: '1 szn',
      note: 'Contract year · signed S2 NHL 27',
      state: 'contract-year',
    },
  )
  assert.equal(
    cardContract({ ...deal, state: 'active', yearsLeft: 3 }).noteText,
    '3 seasons left · signed S2 NHL 27',
  )
  assert.equal(
    cardContract({ ...deal, state: 'free-agent', yearsLeft: 0 }).noteText,
    'Free agent · signed S2 NHL 27',
  )
})

const career = (over: Partial<CardCareerRow>): CardCareerRow => ({
  gameTitleId: 1,
  gameTitleName: 'NHL 26',
  skaterGp: 10,
  goals: 1,
  assists: 1,
  points: 2,
  goalieGp: 0,
  wins: null,
  losses: null,
  otl: null,
  savePct: null,
  gaa: null,
  shutouts: null,
  ...over,
})

void test('panel size: full on a skater ledger of 3 rows, 2 lines for a goalie ledger or more rows', () => {
  const skater = buildLedger(
    'skater',
    { gp: 0, cells: ['0', '—', '—', '—'] },
    [career({ gameTitleId: 2, gameTitleName: 'NHL 27' }), career({})],
    2,
  )
  assert.equal(skater.rows.length, 3)
  assert.equal(contractPanelMode(skater), 'full')
  const goalie = buildLedger(
    'goalie',
    { gp: 0, cells: ['0', '—', '—', '—', '—'] },
    [career({ goalieGp: 5, skaterGp: 0 })],
    1,
  )
  assert.equal(contractPanelMode(goalie), 'compact')
  assert.equal(
    contractPanelMode({ head: skater.head, rows: [...skater.rows, skater.rows[0]!] }),
    'compact',
  )
})

const base: CardProfileInput = {
  player: {
    id: 8,
    gamertag: 'Ordinary_Samich',
    playerName: 'Beev',
    jerseyNumber: 14,
    nationality: 'US',
    position: 'leftWing',
    preferredPosition: null,
  },
  season: null,
  trendGames: [],
  career: [],
  role: 'skater',
  progress: null,
}

void test('profile card: contract fields only when an approved deal is given', () => {
  assert.equal(cardFromProfile(base).front.contract, undefined)
  assert.equal(cardFromProfile({ ...base, contract: null }).front.contract, undefined)
  const withDeal = cardFromProfile({ ...base, contract: deal })
  assert.equal(withDeal.front.contract?.tagText, '$850K · CY')
  // The back reads the same fields from the front model; nothing else on the card changes.
  assert.deepEqual(
    { ...withDeal.front, contract: undefined },
    { ...cardFromProfile(base).front, contract: undefined },
  )
})
