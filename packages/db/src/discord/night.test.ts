import test from 'node:test'
import assert from 'node:assert/strict'
import {
  NIGHT_MAX_MILESTONES,
  NIGHT_MAX_SCORERS,
  nightRecordText,
  parseDiscordNightCard,
  type DiscordNightCard,
} from './night.js'

const card = (): DiscordNightCard => ({
  night: '2026-12-18',
  dayLabel: 'Friday night',
  dateLabel: 'Dec 18',
  record: { wins: 8, losses: 2, otl: 1 },
  recordText: '8-2-1',
  games: 11,
  modeLabel: '6s',
  goals: { for: 44, against: 15 },
  shots: { for: 207, against: 99 },
  shutouts: 3,
  results: [{ result: 'WIN', opponent: 'Cookie Jars', scoreFor: 5, scoreAgainst: 0 }],
  scorers: [{ name: 'Silky', gp: 10, goals: 14, assists: 13, points: 27 }],
  milestones: [{ name: 'Erb', stat: 'goals', value: 100 }],
  title: { name: 'NHL 27', record: { wins: 137, losses: 62, otl: 9 } },
  lastGameEndedAt: '2026-12-19T05:01:00.000Z',
  coversUntil: '2026-12-19T05:01:00.000Z',
  soFar: false,
})

void test('night contract: a good card round-trips through JSON', () => {
  const c = card()
  assert.deepEqual(parseDiscordNightCard(JSON.parse(JSON.stringify(c))), c)
  assert.equal(nightRecordText(c.record), '8-2-1')
})

void test('night contract: a null mode label and empty lists are fine', () => {
  const c = { ...card(), modeLabel: null, scorers: [], milestones: [] }
  assert.deepEqual(parseDiscordNightCard(c), c)
})

void test('night contract: strict about the shape', () => {
  const bad = (mutate: (c: Record<string, unknown>) => void): void => {
    const c = JSON.parse(JSON.stringify(card())) as Record<string, unknown>
    mutate(c)
    assert.throws(() => parseDiscordNightCard(c), /discord night contract/)
  }
  assert.throws(() => parseDiscordNightCard(null), /discord night contract/)
  assert.throws(() => parseDiscordNightCard([]), /discord night contract/)
  bad((c) => (c['night'] = 'Friday'))
  bad((c) => (c['soFar'] = 'no'))
  bad((c) => (c['modeLabel'] = 6))
  bad((c) => (c['games'] = 1.5))
  bad((c) => (c['games'] = -1))
  bad((c) => (c['lastGameEndedAt'] = 'later'))
  bad((c) => (c['coversUntil'] = 'later'))
  bad((c) => delete c['coversUntil'])
  bad((c) => delete c['shots'])
  bad((c) => (c['results'] = [{ result: 'TIE', opponent: 'x', scoreFor: 1, scoreAgainst: 0 }]))
  bad((c) => (c['scorers'] = [{ name: 'A', gp: 1, goals: 1, assists: 1, points: 3 }]))
  bad((c) => (c['milestones'] = [{ name: 'A', stat: 'hits', value: 100 }]))
  bad((c) => (c['title'] = { name: 'NHL 27' }))
})

void test('night contract: the table and milestone lists have the limits of the card', () => {
  const scorer = { name: 'A', gp: 1, goals: 1, assists: 0, points: 1 }
  const ms = { name: 'A', stat: 'goals', value: 50 }
  const ok = {
    ...card(),
    scorers: Array.from({ length: NIGHT_MAX_SCORERS }, () => scorer),
    milestones: Array.from({ length: NIGHT_MAX_MILESTONES }, () => ms),
  }
  assert.doesNotThrow(() => parseDiscordNightCard(ok))
  assert.throws(() => parseDiscordNightCard({ ...ok, scorers: [...ok.scorers, scorer] }))
  assert.throws(() => parseDiscordNightCard({ ...ok, milestones: [...ok.milestones, ms] }))
})
