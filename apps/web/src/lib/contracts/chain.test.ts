/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import { buildChain, dealEnd } from './chain.ts'
import type { TitleLine } from './history.ts'
import { buildCalendarFromTitles, seasonAt, seasonIndexOf } from './seasons.ts'

const titles = [22, 23, 24, 25, 26, 27].map((o, i) => ({
  id: i + 1,
  name: `NHL ${String(o)}`,
  releaseOrder: o,
  launchedAt: null,
}))
const cal = buildCalendarFromTitles(titles)
const idx = (order: number, n: number) => seasonIndexOf(cal, order, n)!
const CURRENT = idx(27, 2)

const sk = (titleOrder: number, skaterGp: number, points: number): TitleLine => ({
  titleOrder,
  skaterGp,
  points,
  goalieGp: 0,
  goalieWins: null,
  savePct: null,
  position: null,
  source: 'ea',
})

const veteran = [
  sk(22, 280, 700),
  sk(23, 300, 850),
  sk(24, 360, 900),
  sk(25, 300, 700),
  sk(26, 560, 1300),
  sk(27, 150, 280),
]

void test('a veteran: entry-level deal first, then deals of 1 to 7 seasons, the last one covers now', () => {
  const chain = buildChain({
    lines: veteran,
    calendar: cal,
    startIndex: idx(22, 1),
    currentIndex: CURRENT,
    lastIndex: null,
  })
  const first = chain[0]!
  assert.equal(first.contractType, 'entry-level')
  assert.equal(first.seasons, 3)
  assert.equal(first.signedIndex, idx(22, 1))
  assert.ok(first.capHit >= 850_000 && first.capHit <= 1_000_000)
  // The chain has no gaps: each deal starts where the one before it ended.
  for (let i = 1; i < chain.length; i++) {
    assert.equal(chain[i]!.signedIndex, dealEnd(chain[i - 1]!) + 1)
    assert.ok(chain[i]!.seasons >= 1 && chain[i]!.seasons <= 7)
    assert.notEqual(chain[i]!.contractType, 'entry-level')
  }
  const last = chain[chain.length - 1]!
  assert.ok(
    last.signedIndex <= CURRENT && dealEnd(last) >= CURRENT,
    'the last deal covers the current season',
  )
  assert.ok(chain.length >= 3)
  for (const d of chain) assert.ok(d.why.length > 0)
})

void test('earlier deals are sized on the history before their signing title, the last on all of it', () => {
  const chain = buildChain({
    lines: veteran,
    calendar: cal,
    startIndex: idx(22, 1),
    currentIndex: CURRENT,
    lastIndex: null,
  })
  const second = chain[1]!
  assert.match(second.why, /history before his signing title/)
  const last = chain[chain.length - 1]!
  assert.match(last.why, /^Whole known history/)
  // The whole history has all 6 titles.
  assert.equal(last.facts.titles, 6)
})

void test('Beev rule: one entry-level deal from his first season to the end of the current season', () => {
  const chain = buildChain({
    lines: [sk(25, 35, 54), sk(26, 228, 348), sk(27, 109, 143)],
    calendar: cal,
    startIndex: idx(25, 1),
    currentIndex: CURRENT,
    lastIndex: null,
    elcThroughCurrent: true,
  })
  assert.equal(chain.length, 1)
  const elc = chain[0]!
  assert.equal(elc.contractType, 'entry-level')
  // Season 1, NHL 25 to Season 2, NHL 27 = 5 + 5 + 2 seasons: more than the normal 1 to 7.
  assert.equal(elc.seasons, 12)
  assert.equal(dealEnd(elc), CURRENT)
  assert.equal(seasonAt(cal, dealEnd(elc))?.label, 'Season 2, NHL 27')
  assert.ok(elc.capHit <= 1_000_000)
  assert.match(elc.why, /final-year deal that runs to the end of Season 2, NHL 27/)
})

void test('a rookie with no history: a 3-season entry-level deal from the current season', () => {
  const chain = buildChain({
    lines: [],
    calendar: cal,
    startIndex: CURRENT,
    currentIndex: CURRENT,
    lastIndex: null,
  })
  assert.equal(chain.length, 1)
  assert.equal(chain[0]!.contractType, 'entry-level')
  assert.equal(chain[0]!.capHit, 850_000)
  assert.equal(chain[0]!.seasons, 3)
})

void test('an expired player: the last deal ends exactly with the season of his last known game', () => {
  const lines = [sk(23, 12, 14), sk(24, 13, 8)]
  const last = idx(24, 5)
  const chain = buildChain({
    lines,
    calendar: cal,
    startIndex: idx(23, 1),
    currentIndex: CURRENT,
    lastIndex: last,
  })
  const end = chain[chain.length - 1]!
  assert.equal(dealEnd(end), last)
  assert.ok(dealEnd(end) < CURRENT, 'it ended before now: a free agent')
  for (let i = 1; i < chain.length; i++)
    assert.equal(chain[i]!.signedIndex, dealEnd(chain[i - 1]!) + 1)
  assert.match(end.why, /ends with his last known season, Season 5, NHL 24/)
})

void test('an expired player whose entry-level deal alone reaches his last season', () => {
  const chain = buildChain({
    lines: [sk(25, 13, 6)],
    calendar: cal,
    startIndex: idx(25, 1),
    currentIndex: CURRENT,
    lastIndex: idx(25, 2),
  })
  assert.equal(chain.length, 1)
  assert.equal(chain[0]!.seasons, 2)
  assert.equal(dealEnd(chain[0]!), idx(25, 2))
})

void test('cap hits and terms stay in range for any history', () => {
  for (const gp of [1, 40, 150, 600, 1500]) {
    for (const ppg of [0.3, 1, 1.5, 2.2, 3.5]) {
      const chain = buildChain({
        lines: [sk(22, gp, Math.round(gp * ppg)), sk(26, gp, Math.round(gp * ppg))],
        calendar: cal,
        startIndex: idx(22, 1),
        currentIndex: CURRENT,
        lastIndex: null,
      })
      for (const d of chain) {
        assert.ok(d.capHit >= 850_000 && d.capHit <= 20_800_000)
        assert.ok(d.seasons >= 1 && d.seasons <= 7)
        if (d.contractType === 'entry-level') assert.ok(d.capHit <= 1_000_000)
      }
    }
  }
})

void test('a defenceman gets a bigger deal than a forward with the same numbers', () => {
  const lines = [sk(26, 600, 1150), sk(27, 150, 290)]
  const run = (group: 'F' | 'D') =>
    buildChain({
      lines,
      group,
      calendar: cal,
      startIndex: idx(26, 1),
      currentIndex: CURRENT,
      lastIndex: null,
    })
  const f = run('F')
  const dChain = run('D')
  assert.ok(dChain[dChain.length - 1]!.capHit > f[f.length - 1]!.capHit)
  assert.equal(dChain[dChain.length - 1]!.facts.group, 'D')
})

void test('an AI goalie: every standard deal stays in the $2M-$3M band, the entry-level deal does not change', () => {
  const lines: TitleLine[] = [
    {
      titleOrder: 26,
      skaterGp: 0,
      points: 0,
      goalieGp: 86,
      goalieWins: 55,
      savePct: 78.4,
      position: 'goalie',
      source: 'ea',
    },
    {
      titleOrder: 27,
      skaterGp: 0,
      points: 0,
      goalieGp: 71,
      goalieWins: 41,
      savePct: 81,
      position: 'goalie',
      source: 'ea',
    },
  ]
  const chain = buildChain({
    lines,
    aiGoalie: true,
    calendar: cal,
    startIndex: idx(26, 1),
    currentIndex: CURRENT,
    lastIndex: null,
  })
  assert.equal(chain[0]!.contractType, 'entry-level')
  assert.ok(chain[0]!.capHit <= 1_000_000)
  const standard = chain.slice(1)
  assert.ok(standard.length >= 1)
  for (const d of standard)
    assert.ok(d.capHit >= 2_000_000 && d.capHit <= 3_000_000, String(d.capHit))
  // Without the AI flag the same goalie would be paid far more.
  const human = buildChain({
    lines,
    calendar: cal,
    startIndex: idx(26, 1),
    currentIndex: CURRENT,
    lastIndex: null,
  })
  assert.ok(human[human.length - 1]!.capHit > 3_000_000)
})
