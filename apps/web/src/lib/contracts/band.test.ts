import test from 'node:test'
import assert from 'node:assert/strict'
import { bandLine, contractBand, NO_DEAL_CHIP, NO_DEAL_LINE } from './band.ts'
import type { ContractView } from './view.ts'

/** Silky's deal as the operator's screenshot showed it: $13.4M, one-way, 6 seasons, 5 left. */
function view(over: Partial<ContractView> = {}): ContractView {
  return {
    playerId: 2,
    gamertag: 'silkyjoker85',
    name: 'Silky',
    jerseyNumber: 10,
    position: null,
    isAi: false,
    callUp: false,
    linkable: true,
    contractType: 'one-way',
    typeText: 'One-way',
    typeDetail: 'One-way',
    capHit: 13_400_000,
    capText: '$13.4M',
    lengthYears: 6,
    termText: '6 seasons',
    termCompact: '6 szn',
    signedTitleName: 'NHL 27',
    signedLabel: 'Season 1, NHL 27',
    signedShort: 'S1 NHL 27',
    yearsLeft: 5,
    state: 'active',
    leftText: '5 seasons left',
    runsThrough: 'Season 1, NHL 28',
    runsThroughShort: 'S1 NHL 28',
    expiresText: 'Expires end of Season 1, NHL 28',
    ...over,
  }
}

const deal = (over: Partial<ContractView> = {}) => {
  const band = contractBand({ kind: 'deal', view: view(over) })
  assert.ok(band !== null)
  return band
}

void test('a running deal: the cap hit leads, the chip counts the seasons left, one line has the rest', () => {
  const band = deal()
  assert.equal(band.tone, 'active')
  assert.deepEqual(band.lead, { label: 'Cap hit', value: '$13.4M' })
  assert.equal(band.chip, '5 seasons left')
  assert.equal(
    bandLine(band),
    'One-way · 6 seasons · Free agent after S1 NHL 28 · Signed S1 NHL 27',
  )
  assert.deepEqual(
    band.facts.map((f) => f.tone),
    ['strong', 'strong', 'plain', 'plain'],
  )
  // The short season names keep their long form for a hover.
  assert.deepEqual(
    band.facts.map((f) => f.title),
    [undefined, undefined, 'Free agent after Season 1, NHL 28', 'Signed for Season 1, NHL 27'],
  )
  assert.equal(band.sentence, false)
})

void test('the type keeps its full words: entry-level spells out 2-way, a two-way deal reads "2-way deal"', () => {
  const entry = deal({
    contractType: 'entry-level',
    typeText: 'Entry-level',
    typeDetail: 'Entry-level (2-way)',
  })
  assert.equal(entry.facts[0]?.text, 'Entry-level (2-way)')
  const twoWay = deal({ contractType: 'two-way', typeText: '2-way deal', typeDetail: '2-way deal' })
  assert.equal(twoWay.facts[0]?.text, '2-way deal')
  assert.match(bandLine(twoWay), /^2-way deal · 6 seasons · /)
})

void test('a contract year: amber band, the chip says so, the free-agent fact is amber', () => {
  const band = deal({ state: 'contract-year', yearsLeft: 1, leftText: 'contract year' })
  assert.equal(band.tone, 'contract-year')
  assert.equal(band.chip, 'Contract year')
  assert.deepEqual(band.lead, { label: 'Cap hit', value: '$13.4M' })
  const end = band.facts.find((f) => f.text.startsWith('Free agent after'))
  assert.equal(end?.tone, 'amber')
})

void test('a free agent: "Unsigned" leads, the line has the last deal and when it expired', () => {
  const band = deal({
    state: 'free-agent',
    yearsLeft: 0,
    leftText: 'free agent',
    expiresText: 'Expired end of Season 1, NHL 28',
  })
  assert.equal(band.tone, 'free-agent')
  assert.equal(band.chip, 'Free agent')
  assert.deepEqual(band.lead, { label: 'Status', value: 'Unsigned' })
  assert.equal(bandLine(band), 'Last deal $13.4M · One-way · 6 seasons · Expired end of S1 NHL 28')
  assert.equal(band.facts.at(-1)?.title, 'Expired end of Season 1, NHL 28')
})

void test('a last season that cannot be named: no free-agent fact; a free agent says when it was signed', () => {
  const running = deal({ runsThrough: null, runsThroughShort: null, expiresText: null })
  assert.equal(bandLine(running), 'One-way · 6 seasons · Signed S1 NHL 27')
  const over = deal({
    state: 'free-agent',
    yearsLeft: 0,
    leftText: 'free agent',
    runsThrough: null,
    runsThroughShort: null,
    expiresText: null,
  })
  assert.equal(
    bandLine(over),
    'Last deal $13.4M · One-way · 6 seasons · Deal ended; signed S1 NHL 27',
  )
  assert.equal(over.facts.at(-1)?.title, 'Deal ended; signed Season 1, NHL 27')
})

void test('an AI player is named as one at the end of the line', () => {
  assert.match(bandLine(deal({ isAi: true })), / · Signed S1 NHL 27 · AI player$/)
  assert.doesNotMatch(bandLine(deal()), /AI player/)
})

void test('no approved deal: a chip and one sentence, no big value; a hidden state shows no band', () => {
  const band = contractBand({ kind: 'none' })
  assert.ok(band !== null)
  assert.equal(band.tone, 'none')
  assert.equal(band.chip, NO_DEAL_CHIP)
  assert.equal(band.lead, null)
  assert.equal(band.sentence, true)
  assert.equal(bandLine(band), NO_DEAL_LINE)
  assert.match(NO_DEAL_LINE, /until the GM approves a deal/)
  assert.equal(contractBand({ kind: 'hidden' }), null)
})
