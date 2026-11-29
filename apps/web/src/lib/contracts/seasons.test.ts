/* eslint-disable @typescript-eslint/no-non-null-assertion -- tests index fixed fixtures */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildCalendarFromTitles,
  currentSeasonIndex,
  estimateSeasons,
  firstSeasonOfTitle,
  lastSeasonIndex,
  lastSeasonOfTitle,
  seasonAt,
  seasonIndexById,
  seasonIndexOf,
  seasonsLeft,
  titleOrderAt,
} from './seasons.ts'

const titles = [22, 23, 24, 25, 26, 27].map((o, i) => ({
  id: i + 1,
  name: `NHL ${String(o)}`,
  releaseOrder: o,
  launchedAt: o === 26 ? new Date('2025-10-01T00:00:00Z') : null,
}))
const cal = buildCalendarFromTitles(titles)
const day = (d: Date | null | undefined) => d?.toISOString().slice(0, 10)

void test('the calendar has 5 estimated seasons for NHL 22 to 26 and the published NHL 27 seasons', () => {
  assert.equal(cal.seasons.length, 27)
  const est = cal.seasons.filter((s) => s.estimated)
  assert.equal(est.length, 25)
  const nhl27 = cal.seasons.filter((s) => s.titleOrder === 27)
  assert.deepEqual(
    nhl27.map((s) => [s.number, day(s.startsAt), day(s.endsAt), s.estimated]),
    [
      [1, '2026-09-04', '2026-11-19', false],
      [2, '2026-11-19', undefined, false],
    ],
  )
})

void test('estimated seasons split a title year into 5 equal parts of whole days', () => {
  const seasons = estimateSeasons(
    { id: 9, name: 'NHL 99', releaseOrder: 99 },
    new Date('2025-10-01T00:00:00Z'),
    new Date('2026-09-04T00:00:00Z'),
  )
  assert.equal(seasons.length, 5)
  assert.equal(day(seasons[0]!.startsAt), '2025-10-01')
  assert.equal(day(seasons[4]!.endsAt), '2026-09-04')
  // 338 days / 5 = 67.6: every season is 67 or 68 days and each starts where the last ended.
  seasons.forEach((s, i) => {
    const len = Math.round(((s.endsAt?.getTime() ?? 0) - s.startsAt.getTime()) / 86_400_000)
    assert.ok(len === 67 || len === 68, `season ${String(i + 1)} is ${String(len)} days`)
    assert.equal(s.estimated, true)
    if (i > 0) assert.equal(s.startsAt.getTime(), seasons[i - 1]!.endsAt?.getTime())
  })
})

void test('the database launch date wins over the fallback date', () => {
  const nhl26 = cal.seasons.find((s) => s.titleOrder === 26 && s.number === 1)
  assert.equal(day(nhl26?.startsAt), '2025-10-01')
  const nhl22 = cal.seasons.find((s) => s.titleOrder === 22 && s.number === 1)
  assert.equal(day(nhl22?.startsAt), '2021-10-15')
  const other = buildCalendarFromTitles(
    titles.map((t) =>
      t.releaseOrder === 22 ? { ...t, launchedAt: new Date('2021-10-01T00:00:00Z') } : t,
    ),
  )
  assert.equal(day(other.seasons[0]?.startsAt), '2021-10-01')
})

void test('the current season is the latest that has started', () => {
  const at = (iso: string) => currentSeasonIndex(cal, new Date(iso))
  const idx = (order: number, n: number) => seasonIndexOf(cal, order, n)
  assert.equal(at('2026-11-29T12:00:00Z'), idx(27, 2))
  assert.equal(at('2026-11-18T12:00:00Z'), idx(27, 1))
  // Season 1 ended 11-19: until the next one starts, the last started season stays current.
  assert.equal(at('2027-06-01T00:00:00Z'), idx(27, 2))
  assert.equal(at('2021-01-01T00:00:00Z'), null)
})

void test('seasons left count seasons across titles, not titles', () => {
  const s3n26 = seasonIndexOf(cal, 26, 3)!
  const s2n27 = seasonIndexOf(cal, 27, 2)!
  // A 3-season deal from Season 3, NHL 26 covers S3, S4, S5 of NHL 26.
  assert.equal(seasonsLeft(3, s3n26, s3n26), 3)
  assert.equal(seasonsLeft(3, s3n26, s3n26 + 1), 2)
  assert.equal(seasonsLeft(3, s3n26, s3n26 + 2), 1)
  assert.equal(seasonsLeft(3, s3n26, s3n26 + 3), 0)
  // Seen from Season 2, NHL 27 (4 seasons later in the line): expired.
  assert.equal(s2n27 - s3n26, 4)
  assert.equal(seasonsLeft(3, s3n26, s2n27), 0)
  // A 7-season deal from Season 1, NHL 27 is still running in Season 2, NHL 27 with 6 left.
  assert.equal(seasonsLeft(7, seasonIndexOf(cal, 27, 1)!, s2n27), 6)
  // A deal that starts later than now has all of its seasons left.
  assert.equal(seasonsLeft(2, s2n27 + 3, s2n27), 2)
})

void test('seasons past the table continue the numbering, 5 per title', () => {
  const s2n27 = seasonIndexOf(cal, 27, 2)!
  assert.equal(seasonAt(cal, s2n27)?.label, 'Season 2, NHL 27')
  assert.equal(seasonAt(cal, s2n27)?.known, true)
  assert.equal(seasonAt(cal, s2n27 + 1)?.label, 'Season 3, NHL 27')
  assert.equal(seasonAt(cal, s2n27 + 1)?.known, false)
  assert.equal(seasonAt(cal, s2n27 + 3)?.label, 'Season 5, NHL 27')
  assert.equal(seasonAt(cal, s2n27 + 4)?.label, 'Season 1, NHL 28')
  assert.equal(seasonAt(cal, s2n27 + 7)?.label, 'Season 4, NHL 28')
  assert.equal(seasonAt(cal, s2n27 + 7)?.short, 'S4 NHL 28')
  assert.equal(titleOrderAt(cal, s2n27 + 7), 28)
  assert.equal(titleOrderAt(cal, s2n27), 27)
  assert.equal(seasonAt(cal, -1), null)
})

void test('a 12-season deal from Season 1, NHL 25 ends with Season 2, NHL 27', () => {
  const start = seasonIndexOf(cal, 25, 1)!
  const end = lastSeasonIndex(12, start)
  assert.equal(seasonAt(cal, end)?.label, 'Season 2, NHL 27')
  assert.equal(seasonsLeft(12, start, seasonIndexOf(cal, 27, 2)!), 1)
})

void test('lookups by title and by table id', () => {
  assert.equal(firstSeasonOfTitle(cal, 22), 0)
  assert.equal(lastSeasonOfTitle(cal, 22), 4)
  assert.equal(firstSeasonOfTitle(cal, 19), null)
  const withIds = { seasons: cal.seasons.map((s, i) => ({ ...s, id: 100 + i })) }
  assert.equal(seasonIndexById(withIds, 105), 5)
  assert.equal(seasonIndexById(withIds, 5), null)
})
