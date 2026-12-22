/**
 * Skill scores in the worker (task skill-store, plan Task 5): store one game, update the Overalls,
 * the back-fill tool. Fake `SkillDeps`: no database. The real queries are checked in
 * `packages/db/src/queries/__tests__/skill.test.ts` and in the PGlite script of the task.
 *   pnpm --filter @eanhl/db build && pnpm --filter @eanhl/worker build
 *   node --test apps/worker/dist/__tests__/skill.test.js
 */

import { mock, test } from 'node:test'
import assert from 'node:assert/strict'
import {
  buildProfiles,
  buildReference,
  gameParts,
  RECIPE_V1,
  type CountedGame,
  type PlayerOverall,
  type PlayerProfile,
  type ProfileGame,
  type ReferenceGroup,
  type SkaterLine,
} from '@eanhl/db/skill'
import type { MatchSkaters, NewSkillGameScore, SkillVersion, TitleSkater } from '@eanhl/db/queries'
import {
  parseSkillRecomputeArgs,
  profileLines,
  recomputeTitle,
  skillStep,
  storeGameSkill,
  updateOveralls,
  type SkillDeps,
} from '../skill.js'

/** The element at `i`, or a clear failure (the arrays here are built in the test). */
function nth<T>(xs: readonly T[], i: number): T {
  const x = xs[i]
  if (x === undefined) throw new Error(`no element ${String(i)}`)
  return x
}

// ─── Invented data ──────────────────────────────────────────────────────────────

/** A small seeded generator, so the lines are the same on every run. */
function rng(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const POSITIONS = ['center', 'leftWing', 'rightWing', 'defenseMen'] as const

function line(
  rand: () => number,
  position: string | null,
  over: Partial<SkaterLine> = {},
): SkaterLine {
  const d = position === 'defenseMen'
  const passes = 10 + Math.floor(rand() * 30)
  return {
    goals: Math.floor(rand() * (d ? 1.4 : 2.4)),
    assists: Math.floor(rand() * 2.6),
    plusMinus: Math.floor(rand() * 5) - 2,
    shots: Math.floor(rand() * 7),
    hits: Math.floor(rand() * 8),
    interceptions: Math.floor(rand() * 4),
    blockedShots: Math.floor(rand() * (d ? 5 : 3)),
    takeaways: Math.floor(rand() * 5),
    giveaways: Math.floor(rand() * 6),
    faceoffWins: Math.floor(rand() * 8),
    faceoffLosses: Math.floor(rand() * 8),
    penaltiesDrawn: Math.floor(rand() * 2),
    pim: Math.floor(rand() * 3) * 2,
    position,
    toiSeconds: 2400 + Math.floor(rand() * 1200),
    passAttempts: passes,
    passCompletions: Math.floor(passes * (0.6 + rand() * 0.3)),
    possession: 100 + Math.floor(rand() * 300),
    ratingOffense: 40 + rand() * 50,
    ratingDefense: 40 + rand() * 50,
    won: rand() > 0.5,
    ...over,
  }
}

/** `perPosition` opponent skater lines for each of C, W, D (W gets both wing positions). */
function groupLines(perPosition: number, seed = 7): SkaterLine[] {
  const rand = rng(seed)
  const out: SkaterLine[] = []
  for (let i = 0; i < perPosition; i++) {
    out.push(line(rand, 'center'))
    out.push(line(rand, i % 2 === 0 ? 'leftWing' : 'rightWing'))
    out.push(line(rand, 'defenseMen'))
  }
  return out
}

const REF: ReferenceGroup = buildReference(groupLines(120), groupLines(120, 9), RECIPE_V1)
const VERSION: SkillVersion = { id: 11, gameTitleId: 3, recipe: RECIPE_V1, reference: REF }

/**
 * 6 of ours and 6 opponents. Three of the 12 cannot be scored: ours with 900 s of ice time,
 * an opponent with no rating, an opponent goalie. So 9 rows.
 */
function sixOnSix(): MatchSkaters {
  const rand = rng(21)
  const ours = ['center', 'leftWing', 'rightWing', 'defenseMen', 'defenseMen', 'center']
  const theirs = ['center', 'leftWing', 'rightWing', 'defenseMen', 'defenseMen', 'goalie']
  const us = ours.map((p, i) => ({
    ...line(rand, p, i === 5 ? { toiSeconds: 900 } : {}), // under 20 minutes
    playerId: 100 + i,
  }))
  const opp = theirs.map((p, i) => ({
    ...line(rand, p, i === 4 ? { ratingOffense: null } : {}), // no rating
    eaPlayerId: `e${String(i)}`,
  }))
  return { gameTitleId: 3, playedAt: new Date('2026-12-19T01:00:00Z'), us, opp }
}

// ─── Fake dependencies ──────────────────────────────────────────────────────────

interface Fake {
  deps: SkillDeps
  calls: string[]
  profiles: { versionId: number; titleId: number; after: number; list: readonly PlayerProfile[] }[]
  scores: Map<number, NewSkillGameScore[]>
  overalls: { after: number; games: CountedGame[]; versionId: number }[]
}

function fake(
  over: Partial<SkillDeps> & {
    version?: SkillVersion | null
    match?: MatchSkaters | null
    withoutOverall?: number[]
    counted?: CountedGame[]
    skaters?: TitleSkater[]
    profileGames?: ProfileGame[]
    profileCount?: number
    /** Functions that read a skill table: calling one throws. */
    noSkillReads?: boolean
  } = {},
): Fake {
  const calls: string[] = []
  const scores = new Map<number, NewSkillGameScore[]>()
  const overalls: Fake['overalls'] = []
  const profiles: Fake['profiles'] = []
  const log = (name: string) => calls.push(name)
  const skillRead = (name: string): void => {
    log(name)
    if (over.noSkillReads) throw new Error(`${name} reads a skill table`)
  }
  const deps: SkillDeps = {
    getSkillVersionFor: () => {
      skillRead('getSkillVersionFor')
      return Promise.resolve(over.version === undefined ? VERSION : over.version)
    },
    createSkillVersion: () => {
      log('createSkillVersion')
      return Promise.resolve(77)
    },
    getSkillVersionById: (id) => {
      skillRead('getSkillVersionById')
      return Promise.resolve({ ...VERSION, id })
    },
    activateSkillVersion: () => {
      log('activateSkillVersion')
      return Promise.resolve()
    },
    getMatchSkaters: () => {
      log('getMatchSkaters')
      return Promise.resolve(over.match === undefined ? sixOnSix() : over.match)
    },
    listTitleSkaters: () => {
      log('listTitleSkaters')
      return Promise.resolve(over.skaters ?? [])
    },
    replaceGameScores: (versionId, matchId, rows) => {
      log(`replaceGameScores ${String(matchId)}`)
      scores.set(matchId, rows)
      return Promise.resolve()
    },
    listGamesWithoutOverall: () => {
      skillRead('listGamesWithoutOverall')
      return Promise.resolve(over.withoutOverall ?? [])
    },
    listSkillCountedGames: (versionId, titleId, until) => {
      skillRead('listSkillCountedGames')
      return Promise.resolve((over.counted ?? []).filter((g) => g.matchId <= until))
    },
    insertOveralls: (versionId, titleId, after, list: PlayerOverall[]) => {
      log(`insertOveralls ${String(after)}`)
      overalls.push({ after, games: [], versionId })
      void list
      return Promise.resolve()
    },
    listPlayerGamertags: () => {
      log('listPlayerGamertags')
      return Promise.resolve(new Map())
    },
    listProfileGames: () => {
      skillRead('listProfileGames')
      return Promise.resolve(over.profileGames ?? [])
    },
    countProfiles: () => {
      skillRead('countProfiles')
      return Promise.resolve(over.profileCount ?? 0)
    },
    replaceProfiles: (versionId, titleId, after, list) => {
      log(`replaceProfiles ${String(after)}`)
      profiles.push({ versionId, titleId, after, list })
      return Promise.resolve()
    },
    ...over,
  }
  return { deps, calls, scores, overalls, profiles }
}

const WRITES = [
  'createSkillVersion',
  'activateSkillVersion',
  'replaceGameScores',
  'insertOveralls',
  'replaceProfiles',
]
const wrote = (calls: string[]) => calls.some((c) => WRITES.some((w) => c.startsWith(w)))

// ─── storeGameSkill ─────────────────────────────────────────────────────────────

void test('stores both teams: 9 rows from 12 lines (1 short, 1 without a rating, 1 goalie), all numbers finite', async () => {
  const f = fake()
  assert.equal(await storeGameSkill(500, f.deps), 'stored')
  const rows = f.scores.get(500) ?? []
  assert.equal(rows.length, 9)
  assert.equal(rows.filter((r) => r.side === 'us').length, 5)
  assert.equal(rows.filter((r) => r.side === 'opp').length, 4)
  assert.ok(!rows.some((r) => r.playerId === 105), 'the 900-second line has no row')
  assert.ok(!rows.some((r) => r.eaPlayerId === 'e4'), 'the line with no rating has no row')
  assert.ok(!rows.some((r) => r.eaPlayerId === 'e5'), 'the goalie has no row')
  for (const r of rows) {
    const numbers = [
      r.offence,
      r.defence,
      r.possession,
      r.gameScore,
      ...Object.values(r.ingredients),
    ]
    assert.ok(numbers.every(Number.isFinite), 'no NaN, no infinity')
    assert.ok(['C', 'W', 'D'].includes(r.positionGroup))
    if (r.side === 'us') assert.ok(r.playerId !== null && r.eaPlayerId === null)
    else assert.ok(r.eaPlayerId !== null && r.playerId === null)
  }
  assert.deepEqual(
    f.calls.filter((c) => c.startsWith('replaceGameScores')),
    ['replaceGameScores 500'],
  )
})

void test('no version: nothing is written', async () => {
  const f = fake({ version: null })
  assert.equal(await storeGameSkill(500, f.deps), 'no version')
  assert.ok(!wrote(f.calls))
})

void test('3s or DNF (no skaters): not counted, nothing is written', async () => {
  const f = fake({ match: null })
  assert.equal(await storeGameSkill(500, f.deps), 'not counted')
  assert.ok(!wrote(f.calls))
})

void test('a missing rating gives no row (never zeros); a real rating of 0 is scored', async () => {
  const m = sixOnSix()
  m.us[0] = { ...nth(m.us, 0), ratingDefense: null, ratingOffense: null }
  m.us[1] = { ...nth(m.us, 1), ratingDefense: 0, ratingOffense: 0 }
  const f = fake({ match: m })
  await storeGameSkill(500, f.deps)
  const rows = f.scores.get(500) ?? []
  assert.ok(!rows.some((r) => r.playerId === 100), 'no rating, no row')
  const zero = rows.find((r) => r.playerId === 101)
  assert.ok(zero !== undefined, 'a real rating of 0 is a rating')
  assert.equal(rows.filter((r) => r.side === 'us').length, 4)
})

void test('an unknown position gives no row and no crash', async () => {
  const m = sixOnSix()
  m.us[1] = { ...nth(m.us, 1), position: null }
  const f = fake({ match: m })
  assert.equal(await storeGameSkill(500, f.deps), 'stored')
  assert.ok(!(f.scores.get(500) ?? []).some((r) => r.playerId === 101))
})

// ─── skillStep ──────────────────────────────────────────────────────────────────

void test('skillStep never throws: a failing run resolves and logs one line', async () => {
  const log = mock.method(console, 'error', () => undefined)
  try {
    await skillStep('overalls nhl27', () =>
      Promise.reject(new Error('relation "skill_versions" does not exist')),
    )
    await skillStep('sync throw', () => {
      throw new Error('boom')
    })
    // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- a thrown string must be handled too
    await skillStep('not an error', () => Promise.reject('plain text'))
    assert.equal(log.mock.callCount(), 3, 'one line each')
    const first = String(log.mock.calls[0]?.arguments[0])
    assert.ok(first.startsWith('[skill] overalls nhl27 failed:'), first)
    assert.ok(first.includes('skill_versions'))
    assert.ok(String(log.mock.calls[1]?.arguments[0]).startsWith('[skill] sync throw failed:'))
  } finally {
    log.mock.restore()
  }
})

void test('skillStep with a storeGameSkill that fails in the database: still resolves', async () => {
  const log = mock.method(console, 'error', () => undefined)
  try {
    const f = fake({ replaceGameScores: () => Promise.reject(new Error('deadlock detected')) })
    await skillStep('game 500', () => storeGameSkill(500, f.deps))
    assert.equal(log.mock.callCount(), 1)
  } finally {
    log.mock.restore()
  }
})

// ─── updateOveralls ─────────────────────────────────────────────────────────────

const counted = (matchId: number, playerId = 1): CountedGame => ({
  playerId,
  matchId,
  position: 'C',
  offence: 0.2,
  defence: 0.1,
  possession: 0.3,
})

void test('a late game: three games without an Overall give three inserts, oldest first, each with the games up to it', async () => {
  const seen: { after: number; ids: number[] }[] = []
  const f = fake({
    withoutOverall: [40, 41, 42],
    counted: [counted(38), counted(39), counted(40), counted(41), counted(42), counted(43)],
    listSkillCountedGames: (v, t, until) => {
      const ids = [38, 39, 40, 41, 42, 43].filter((id) => id <= until)
      seen.push({ after: until, ids })
      return Promise.resolve(ids.map((id) => counted(id)))
    },
    insertOveralls: (v, t, after, list) => {
      f.calls.push(`insertOveralls ${String(after)} players=${String(list.length)}`)
      return Promise.resolve()
    },
  })
  assert.equal(await updateOveralls(3, f.deps), 3)
  assert.deepEqual(
    f.calls.filter((c) => c.startsWith('insertOveralls')),
    ['insertOveralls 40 players=1', 'insertOveralls 41 players=1', 'insertOveralls 42 players=1'],
  )
  assert.deepEqual(
    seen.map((s) => s.after),
    [40, 41, 42],
  )
  assert.deepEqual(seen[0]?.ids, [38, 39, 40])
  assert.deepEqual(seen[2]?.ids, [38, 39, 40, 41, 42])
})

void test('updateOveralls with no version or nothing to do writes nothing', async () => {
  const none = fake({ version: null })
  assert.equal(await updateOveralls(3, none.deps), 0)
  assert.ok(!wrote(none.calls))
  const nothing = fake({ withoutOverall: [] })
  assert.equal(await updateOveralls(3, nothing.deps), 0)
  assert.ok(!wrote(nothing.calls))
})

// ─── The tool ───────────────────────────────────────────────────────────────────

/** Our and the opponents' lines of `games` games (ours: players 1 to 3 as members). */
function titleSkaters(games: number, perPositionOpp = 120): TitleSkater[] {
  const rand = rng(33)
  const out: TitleSkater[] = []
  const opp = groupLines(perPositionOpp, 5)
  let o = 0
  for (let g = 1; g <= games; g++) {
    for (let p = 1; p <= 3; p++) {
      out.push({
        matchId: g,
        playedAt: new Date(Date.UTC(2026, 10, 1, 3) + g * 86_400_000),
        side: 'us',
        playerId: p,
        eaPlayerId: null,
        countsInOverall: true,
        line: line(rand, POSITIONS[p % 4] as string),
      })
    }
    while (o < opp.length && o < g * Math.ceil(opp.length / games)) {
      out.push({
        matchId: g,
        playedAt: new Date(Date.UTC(2026, 10, 1, 3) + g * 86_400_000),
        side: 'opp',
        playerId: null,
        eaPlayerId: `e${String(o)}`,
        countsInOverall: false,
        line: nth(opp, o),
      })
      o++
    }
  }
  return out
}

void test('dry run writes nothing; with --new-version no skill table is read either', async () => {
  const skaters = titleSkaters(40)
  const plain = fake({ skaters })
  const a = await recomputeTitle({ titleId: 3, newVersion: false, dryRun: true }, plain.deps)
  assert.ok(!wrote(plain.calls), plain.calls.join(','))
  assert.ok(a.ranking.length > 0)

  const fresh = fake({ skaters, noSkillReads: true })
  const b = await recomputeTitle({ titleId: 3, newVersion: true, dryRun: true }, fresh.deps)
  assert.ok(!wrote(fresh.calls), fresh.calls.join(','))
  for (const c of [
    'getSkillVersionFor',
    'getSkillVersionById',
    'listGamesWithoutOverall',
    'listSkillCountedGames',
  ]) {
    assert.ok(!fresh.calls.includes(c), `${c} must not be called`)
  }
  assert.equal(b.versionId, null)
  assert.equal(b.games, 40)
})

void test('a new version goes active last: after the last insertOveralls of the back-fill', async () => {
  const skaters = titleSkaters(12)
  const f = fake({
    skaters,
    withoutOverall: [],
    listGamesWithoutOverall: () => {
      f.calls.push('listGamesWithoutOverall')
      // Nothing is saved yet before the back-fill, then every game is missing, then nothing.
      const n = f.calls.filter((c) => c === 'listGamesWithoutOverall').length
      return Promise.resolve(n === 1 ? Array.from({ length: 12 }, (_, i) => i + 1) : [])
    },
    listSkillCountedGames: () => Promise.resolve([counted(1)]),
    getSkillVersionFor: () => {
      f.calls.push('getSkillVersionFor')
      return Promise.resolve({ ...VERSION, id: 77 })
    },
  })
  const r = await recomputeTitle({ titleId: 3, newVersion: true, dryRun: false }, f.deps)
  assert.equal(r.versionId, 77)
  const lastInsert = f.calls
    .map((c, i) => (c.startsWith('insertOveralls') ? i : -1))
    .reduce((a, b) => Math.max(a, b), -1)
  const activate = f.calls.indexOf('activateSkillVersion')
  assert.ok(lastInsert >= 0, 'the back-fill saved Overalls')
  assert.ok(
    activate > lastInsert,
    `activate (${String(activate)}) after the last insertOveralls (${String(lastInsert)})`,
  )
  assert.equal(f.calls.filter((c) => c === 'activateSkillVersion').length, 1)
  assert.ok(
    f.calls.indexOf('createSkillVersion') < f.calls.indexOf('getSkillVersionById'),
    'read back',
  )
  assert.ok(
    f.calls.indexOf('getSkillVersionById') < f.calls.indexOf('replaceGameScores 1'),
    'before the first score',
  )
  assert.equal(
    f.calls.filter((c) => c.startsWith('replaceGameScores')).length,
    12,
    'every game stored',
  )
})

void test('a game that comes in while the back-fill runs is stored under the new version, after it is active', async () => {
  const first = titleSkaters(5)
  const second = [...first, ...titleSkaters(6).filter((s) => s.matchId === 6)]
  let listed = 0
  const f = fake({
    listTitleSkaters: () => {
      f.calls.push('listTitleSkaters')
      listed++
      return Promise.resolve(listed === 1 ? first : second)
    },
    listGamesWithoutOverall: () => Promise.resolve([]),
    getSkillVersionFor: () => Promise.resolve({ ...VERSION, id: 77 }),
  })
  await recomputeTitle({ titleId: 3, newVersion: true, dryRun: false }, f.deps)
  const activate = f.calls.indexOf('activateSkillVersion')
  const late = f.calls.indexOf('replaceGameScores 6')
  assert.ok(late > activate, 'game 6 is stored after the switch')
})

void test('new version with a small group stops: 99 lines in a position, nothing is created', async () => {
  const skaters = titleSkaters(10, 99) // 99 per position, not 100
  const f = fake({ skaters })
  await assert.rejects(
    recomputeTitle({ titleId: 3, newVersion: true, dryRun: false }, f.deps),
    /need 100/,
  )
  assert.ok(!f.calls.includes('createSkillVersion'))
  assert.ok(!wrote(f.calls))
  await assert.rejects(
    recomputeTitle({ titleId: 3, newVersion: true, dryRun: true }, fake({ skaters }).deps),
    /need 100/,
  )
})

void test('a comparison group with no spread stops the tool; no NaN is stored', async () => {
  const flat = titleSkaters(10).map((s) => ({ ...s, line: { ...s.line, ratingOffense: 50 } }))
  const f = fake({
    skaters: flat.map((s) => ({
      ...s,
      line: { ...s.line, ratingOffense: 50, goals: 1, assists: 1, shots: 1 },
    })),
  })
  // The ingredients of the opponents are not all equal, but eaOffence is: a spread of 0 stops the build.
  await assert.rejects(
    recomputeTitle({ titleId: 3, newVersion: true, dryRun: false }, f.deps),
    /no spread/,
  )
  assert.ok(!wrote(f.calls))
})

void test('without --new-version and with no version, the tool stops with a clear message', async () => {
  const f = fake({ version: null, skaters: titleSkaters(10) })
  await assert.rejects(
    recomputeTitle({ titleId: 3, newVersion: false, dryRun: false }, f.deps),
    /--new-version/,
  )
  assert.ok(!wrote(f.calls))
})

void test('calculate again (no --new-version) stores every game and the Overalls under the active version', async () => {
  const skaters = titleSkaters(8)
  const f = fake({
    skaters,
    listGamesWithoutOverall: () => Promise.resolve([1, 2]),
    listSkillCountedGames: () => Promise.resolve([counted(1)]),
  })
  const r = await recomputeTitle({ titleId: 3, newVersion: false, dryRun: false }, f.deps)
  assert.equal(r.versionId, VERSION.id)
  assert.equal(f.calls.filter((c) => c.startsWith('replaceGameScores')).length, 8)
  assert.ok(!f.calls.includes('createSkillVersion') && !f.calls.includes('activateSkillVersion'))
})

void test('arguments: --title is needed, unknown arguments stop the tool', () => {
  assert.deepEqual(parseSkillRecomputeArgs(['--title', 'nhl27']), {
    titleSlug: 'nhl27',
    newVersion: false,
    dryRun: false,
  })
  assert.deepEqual(parseSkillRecomputeArgs(['--title', 'nhl26', '--new-version', '--dry-run']), {
    titleSlug: 'nhl26',
    newVersion: true,
    dryRun: true,
  })
  assert.throws(() => parseSkillRecomputeArgs([]), /--title/)
  assert.throws(() => parseSkillRecomputeArgs(['--title']), /--title/)
  assert.throws(
    () => parseSkillRecomputeArgs(['--title', 'nhl27', '--dryrun']),
    /unknown argument: --dryrun/,
  )
  assert.throws(
    () => parseSkillRecomputeArgs(['--title', 'nhl27', 'nhl26']),
    /unknown argument: nhl26/,
  )
})

// ─── Profiles (task skill-profiles) ─────────────────────────────────────────────

/** Counted games with their steps: players 1 and 2 in matches 1 to `games` (player 2 from match 3). */
function profileGames(games: number): ProfileGame[] {
  const rand = rng(44)
  const out: ProfileGame[] = []
  for (let m = 1; m <= games; m++) {
    for (const playerId of m >= 3 ? [1, 2] : [1]) {
      const parts = gameParts(line(rand, playerId === 1 ? 'center' : 'leftWing'), REF, RECIPE_V1)
      if (parts === null) throw new Error('fixture: a line that cannot be scored')
      out.push({
        playerId,
        matchId: m,
        position: parts.position,
        offence: parts.offence,
        defence: parts.defence,
        possession: parts.possession,
        playedAt: new Date(Date.UTC(2026, 10, 1, 3) + m * 86_400_000),
        ingredients: parts.ingredients,
      })
    }
  }
  return out
}

void test('updateOveralls writes profiles after a new game', async () => {
  const f = fake({
    withoutOverall: [42],
    counted: [counted(42)],
    profileGames: profileGames(42),
  })
  assert.equal(await updateOveralls(3, f.deps), 1)
  assert.equal(f.profiles.length, 1)
  const [p] = f.profiles
  assert.ok(p)
  assert.equal(p.versionId, VERSION.id)
  assert.equal(p.titleId, 3)
  assert.equal(p.after, 42, 'the last counted game')
  // In rank order; one per player with counted games.
  assert.deepEqual(
    p.list.map((x) => [x.playerId, x.games]).sort((a, b) => (a[0] ?? 0) - (b[0] ?? 0)),
    [
      [1, 42],
      [2, 40],
    ],
  )
  assert.ok(p.list.every((x) => x.detail.overall !== null))
  // After the Overalls of the game are saved.
  assert.ok(f.calls.indexOf('insertOveralls 42') < f.calls.indexOf('replaceProfiles 42'))
})

void test('updateOveralls skips profiles when nothing changed', async () => {
  const saved = fake({ withoutOverall: [], profileCount: 5, profileGames: profileGames(25) })
  assert.equal(await updateOveralls(3, saved.deps), 0)
  assert.equal(saved.profiles.length, 0)
  assert.ok(!saved.calls.includes('listProfileGames'), 'no work when nothing changed')

  // The first pass after the deploy: no profile yet, so they are written.
  const first = fake({ withoutOverall: [], profileCount: 0, profileGames: profileGames(25) })
  assert.equal(await updateOveralls(3, first.deps), 0)
  assert.equal(first.profiles.length, 1)
  assert.equal(first.profiles[0]?.after, 25)

  // No counted game at all: nothing to write, and no empty replace.
  const none = fake({ withoutOverall: [], profileCount: 0, profileGames: [] })
  assert.equal(await updateOveralls(3, none.deps), 0)
  assert.equal(none.profiles.length, 0)
})

void test('a profile failure does not fail the Overalls', async () => {
  const log = mock.method(console, 'error', () => undefined)
  try {
    for (const broken of [
      {
        replaceProfiles: () =>
          Promise.reject(new Error('relation "skill_profiles" does not exist')),
      },
      { listTitleSkaters: () => Promise.reject(new Error('connection reset')) },
      { listProfileGames: () => Promise.reject(new Error('timeout')) },
    ] satisfies Partial<SkillDeps>[]) {
      const f = fake({
        withoutOverall: [42],
        counted: [counted(42)],
        profileGames: profileGames(42),
        ...broken,
      })
      assert.equal(await updateOveralls(3, f.deps), 1, 'the filled count')
      assert.ok(f.calls.includes('insertOveralls 42'), 'the Overalls are saved')
    }
    // The count is 0 (first run) and the read fails: still no throw.
    const g = fake({
      withoutOverall: [],
      countProfiles: () => Promise.reject(new Error('relation "skill_profiles" does not exist')),
    })
    assert.equal(await updateOveralls(3, g.deps), 0)
    assert.equal(log.mock.callCount(), 4, 'one line per failure')
    for (const c of log.mock.calls) {
      assert.ok(
        String(c.arguments[0]).startsWith('[skill] profiles failed:'),
        String(c.arguments[0]),
      )
    }
  } finally {
    log.mock.restore()
  }
})

void test('recompute dry run writes no profiles', async () => {
  const f = fake({ skaters: titleSkaters(40) })
  const r = await recomputeTitle({ titleId: 3, newVersion: false, dryRun: true }, f.deps)
  assert.ok(!f.calls.some((c) => c.startsWith('replaceProfiles')))
  assert.ok(!wrote(f.calls), f.calls.join(','))
  assert.equal(r.profiles, 3)
  assert.equal(r.profileList.length, 3)
  for (const p of r.profileList) {
    assert.equal(p.games, 40)
    assert.ok(p.detail.points !== null, 'ranked: points for the printed lines')
  }
  // With --new-version too, and still no skill table is read.
  const fresh = fake({ skaters: titleSkaters(40), noSkillReads: true })
  const n = await recomputeTitle({ titleId: 3, newVersion: true, dryRun: true }, fresh.deps)
  assert.equal(n.profiles, 3)
  assert.ok(!wrote(fresh.calls))
})

void test('recompute (write) stores the profiles once, after the Overalls', async () => {
  const f = fake({
    skaters: titleSkaters(8),
    listGamesWithoutOverall: () => Promise.resolve([1, 2]),
    listSkillCountedGames: () => Promise.resolve([counted(1)]),
    profileGames: profileGames(30),
  })
  const r = await recomputeTitle({ titleId: 3, newVersion: false, dryRun: false }, f.deps)
  assert.equal(f.profiles.length, 1)
  assert.equal(r.profiles, 2)
  const lastInsert = f.calls.map((c) => c.startsWith('insertOveralls')).lastIndexOf(true)
  assert.ok(f.calls.indexOf('replaceProfiles 30') > lastInsert)
})

void test('printProfileLines: one line per part and the Overall for a ranked player', () => {
  const all = buildProfiles({
    recipe: RECIPE_V1,
    reference: REF,
    games: profileGames(30),
    lines: [],
  })
  const few = buildProfiles({
    recipe: RECIPE_V1,
    reference: REF,
    games: profileGames(10),
    lines: [],
  })
  const out = profileLines([...all, ...few], new Map([[1, 'Stick Menace']]))
  // Two ranked players (30 and 28 games), four lines each; the players under 20 games print nothing.
  assert.equal(out.length, 8)
  const stick = out.filter((l) => l.startsWith('  Stick Menace '))
  const other = out.filter((l) => l.startsWith('  #2 '))
  assert.equal(stick.length, 4)
  assert.equal(other.length, 4, 'no name: the player id')
  assert.match(stick[0] ?? '', /offence +\d+\.\d{2} [+-]\d+\.\d = eaOffence [+-]\d+\.\d goals [+-]/)
  assert.match(stick[3] ?? '', /overall +\d+\.\d{2} [+-]\d+\.\d = offence [+-]\d+\.\d defence /)
})
