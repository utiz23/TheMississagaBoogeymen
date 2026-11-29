import test from 'node:test'
import assert from 'node:assert/strict'
import {
  FRESHNESS_MAX_COVERS,
  FRESHNESS_PENALTY_PER_COVER,
  rankStorylines,
  storylineScore,
  type RankContext,
} from './rank.js'
import type { MemoryStoryline } from './types.js'

const NOW = new Date('2026-11-20T18:00:00Z') // night 2026-11-20

function story(over: Partial<MemoryStoryline> = {}): MemoryStoryline {
  return {
    id: 1,
    dedupeKey: 'k:1',
    kind: 'absence',
    status: 'building',
    title: 'Player A away',
    angle: '',
    subjectPlayerIds: [11],
    subjectClub: false,
    subjectReporter: null,
    openedAt: NOW,
    lastEventAt: NOW,
    ageOutAt: null,
    importance: 3,
    data: {},
    eventIds: [],
    resolvedAt: null,
    closedByGm: false,
    gmPriority: 0,
    ...over,
  }
}

function ctx(over: Partial<RankContext> = {}): RankContext {
  return { now: NOW, subjectsInScope: new Set<number>(), coveredLast7d: new Map(), ...over }
}

void test('base score is 10 * importance + recency (fresh = 20)', () => {
  assert.equal(storylineScore(story(), ctx()), 30 + 20)
})

void test('recency falls to 0 at 14 nights and below', () => {
  const old = story({ lastEventAt: new Date('2026-11-06T18:00:00Z') }) // 14 nights
  assert.equal(storylineScore(old, ctx()), 30)
  const older = story({ lastEventAt: new Date('2026-10-01T18:00:00Z') })
  assert.equal(storylineScore(older, ctx()), 30)
  const seven = story({ lastEventAt: new Date('2026-11-13T18:00:00Z') }) // 7 nights
  assert.equal(storylineScore(seven, ctx()), 30 + 10)
})

void test('freshness penalty: 0, 2 and 5 covers score base, base-16, base-32 (cap 4)', () => {
  const s = story({ id: 7 })
  const base = storylineScore(s, ctx())
  assert.equal(FRESHNESS_PENALTY_PER_COVER, 8)
  assert.equal(FRESHNESS_MAX_COVERS, 4)
  assert.equal(storylineScore(s, ctx({ coveredLast7d: new Map([[7, 2]]) })), base - 16)
  assert.equal(storylineScore(s, ctx({ coveredLast7d: new Map([[7, 5]]) })), base - 32)
})

void test('an in-scope storyline beats an out-of-scope one of equal importance', () => {
  const inScope = story({ id: 1, subjectPlayerIds: [11] })
  const out = story({ id: 2, subjectPlayerIds: [12] })
  const c = ctx({ subjectsInScope: new Set([11]) })
  assert.ok(storylineScore(inScope, c) > storylineScore(out, c))
  assert.deepEqual(
    rankStorylines([out, inScope], c, 2).map((s) => s.id),
    [1, 2],
  )
})

void test('a club-wide storyline is in scope when the scope is non-empty', () => {
  const club = story({ id: 3, subjectPlayerIds: [], subjectClub: true })
  assert.equal(storylineScore(club, ctx({ subjectsInScope: new Set([11]) })), 50 + 30)
  assert.equal(storylineScore(club, ctx()), 50)
})

void test('the mirrored pin (priority 2) beats a normal importance-4 storyline', () => {
  const pin = story({ id: 5, kind: 'gm', importance: 5, gmPriority: 2, subjectClub: true })
  const normal = story({ id: 6, importance: 4 })
  assert.ok(storylineScore(pin, ctx()) > storylineScore(normal, ctx()))
})

void test('a resolved status subtracts 10', () => {
  assert.equal(
    storylineScore(story({ status: 'resolved' }), ctx()),
    storylineScore(story(), ctx()) - 10,
  )
})

void test('rankStorylines returns at most max and is stable on ties (lower id first)', () => {
  const list = [story({ id: 9 }), story({ id: 3 }), story({ id: 5 }), story({ id: 4 })]
  assert.deepEqual(
    rankStorylines(list, ctx(), 2).map((s) => s.id),
    [3, 4],
  )
  assert.deepEqual(rankStorylines(list, ctx(), 0), [])
  assert.equal(rankStorylines(list, ctx(), 10).length, 4)
})
