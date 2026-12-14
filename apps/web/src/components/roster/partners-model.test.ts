/**
 * Run (after `pnpm --filter @eanhl/db build`):
 *   node --test apps/web/src/components/roster/partners-model.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PlayerPartner, PlayerPartners } from '@eanhl/db/queries'
import {
  baselineText,
  formatPartnerRecord,
  formatPerGame,
  shouldShowPartners,
  withoutText,
} from './partners-model.ts'

const partner = (extra: Partial<PlayerPartner> = {}): PlayerPartner => ({
  partnerId: 2,
  gamertag: 'Orlov',
  games: 40,
  wins: 25,
  losses: 12,
  otl: 3,
  pointsWith: 60,
  pointsPerGameWith: 1.5,
  gamesWithout: 20,
  pointsWithout: 24,
  pointsPerGameWithout: 1.2,
  ...extra,
})

const block = (extra: Partial<PlayerPartners> = {}): PlayerPartners => ({
  games: 60,
  points: 90,
  pointsPerGame: 1.5,
  partners: [partner()],
  ...extra,
})

void test('formats: two decimals and a W–L–OTL record', () => {
  assert.equal(formatPerGame(1.5), '1.50')
  assert.equal(formatPerGame(0.125), '0.13')
  assert.equal(formatPartnerRecord(partner()), '25–12–3')
})

void test('the without side shows a rate from 10 games, else a dash and the reason', () => {
  assert.deepEqual(withoutText(partner()), { value: '1.20', note: '20 GP' })
  assert.deepEqual(withoutText(partner({ gamesWithout: 9, pointsPerGameWithout: null })), {
    value: '—',
    note: 'too few games (9 without him)',
  })
  assert.deepEqual(withoutText(partner({ gamesWithout: 0, pointsPerGameWithout: null })), {
    value: '—',
    note: 'no games without him',
  })
})

void test('the baseline line: points a game over all games, or nothing', () => {
  assert.equal(baselineText(block()), '1.50 points a game over 60 games')
  assert.equal(baselineText(block({ games: 0, points: 0, pointsPerGame: null })), null)
})

void test('the sheet shows only with 10+ games and a partner', () => {
  assert.equal(shouldShowPartners(block()), true)
  assert.equal(shouldShowPartners(null), false)
  assert.equal(shouldShowPartners(block({ games: 9 })), false)
  assert.equal(shouldShowPartners(block({ partners: [] })), false)
})
