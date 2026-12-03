import test from 'node:test'
import assert from 'node:assert/strict'
import { sheetHash, sheetOf } from '@eanhl/db/front-office'
import { routeFoCustomId } from './gateway.ts'
import { capSheet } from './flow-testkit.ts'
import { lineText, plainMessage, runCapCheck, sheetLabels, sheetMessage } from './sheet-post.ts'

const terms = { contractType: 'one-way' as const, capHit: 4_000_000, seasons: 3 }

void test('the sheet message: the fixed text and two buttons whose ids the router reads back', () => {
  const sheet = sheetOf(7, 2, terms, 'Season 2, NHL 27', 'Season 4, NHL 27')
  const hash = sheetHash(7, 2, terms, 27)
  const msg = sheetMessage(sheet, hash)
  assert.equal(msg.content, sheet.text)
  assert.deepEqual(msg.allowed_mentions, { parse: [] })
  const row = msg.components?.[0] as { components: { label: string; custom_id: string }[] }
  assert.deepEqual(
    row.components.map((b) => b.label),
    ['Accept', 'Not yet'],
  )
  assert.deepEqual(routeFoCustomId(row.components[0]?.custom_id ?? ''), {
    kind: 'accept',
    talkId: 7,
    version: 2,
    hash8: hash.slice(0, 8),
  })
  assert.deepEqual(routeFoCustomId(row.components[1]?.custom_id ?? ''), {
    kind: 'notyet',
    talkId: 7,
    version: 2,
  })
})

void test('a plain line has no mention and escapes emphasis characters in a name', () => {
  assert.equal(lineText('Mr_Home*cide'), 'Mr\\_Home\\*cide')
  assert.deepEqual(plainMessage('hi').allowed_mentions, { parse: [] })
})

void test('season labels come from the cap sheet; a missing label falls back to words', () => {
  const cap = capSheet()
  assert.deepEqual(sheetLabels(cap, 3, 'x'), { start: 'Season 2, NHL 27', end: 'Season 4, NHL 27' })
  assert.deepEqual(sheetLabels(cap, 1, 'x'), { start: 'Season 2, NHL 27', end: 'Season 2, NHL 27' })
  cap.payrollBySeason = cap.payrollBySeason.map((s) => ({ ...s, label: null }))
  assert.equal(sheetLabels(cap, 3, 'x').end, '2 seasons after Season 2, NHL 27')
})

void test('cap check edges: exactly the cap passes, $1 over fails with the season, his old salary is freed, nothing is freed for a player not on the sheet', () => {
  // payroll of the others now: 5,000,000 + 900,000; his own deal is 3,500,000
  const base = capSheet()
  const others = 5_900_000
  const exact = { ...terms, capHit: 104_000_000 - others }
  const ok = runCapCheck(base, 42, exact)
  assert.deepEqual(ok, { ok: true, payroll: 104_000_000, cap: 104_000_000 })
  const over = runCapCheck(base, 42, { ...terms, capHit: 104_000_000 - others + 1 })
  assert.ok(over !== null && !over.ok)
  assert.equal(over.over, 1)
  assert.equal(over.seasonLabel, 'Season 2, NHL 27')
  // a player with no deal on the sheet replaces nothing
  const free = runCapCheck(base, 99, { ...terms, capHit: 104_000_000 - others - 3_500_000 })
  assert.equal(free?.ok, true)
  assert.equal(
    runCapCheck(base, 99, { ...terms, capHit: 104_000_000 - others - 3_500_000 + 1 })?.ok,
    false,
    'nothing is freed for an owner not on the sheet',
  )
  // a bad number is null, never a pass
  assert.equal(runCapCheck(base, 42, { ...terms, seasons: 0 }), null)
  assert.equal(runCapCheck(base, 42, { ...terms, capHit: Number.NaN }), null)
})
