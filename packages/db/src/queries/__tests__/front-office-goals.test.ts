/* eslint-disable @typescript-eslint/no-non-null-assertion, @typescript-eslint/no-unnecessary-condition -- tests read loosely typed fake rows */
/**
 * Front office goals, evidence, the coach's word and the deadline candidates (plan task F5). SQL
 * is rendered and pinned; the logic runs against a stub of the seam.
 *   pnpm --filter @eanhl/db build
 *   node --test packages/db/dist/queries/__tests__/front-office-goals.test.js
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { SQL } from 'drizzle-orm'
import type { CountedGame } from '../../front-office/index.js'
import { CAL, deal, NOW, render, talkRow } from './front-office-fake.js'

process.env.DATABASE_URL = 'postgresql://fo-test:unused@127.0.0.1:1/unused'

const g = await import('../front-office-goals.js')
const text = (s: SQL) => render(s).text
type Game = CountedGame

/** A seam that answers by a substring of the statement text; an unknown statement throws. */
function router(routes: [string, unknown[]][]) {
  const log: string[] = []
  const run = <T extends Record<string, unknown>>(s: SQL) => {
    const t = text(s)
    log.push(t)
    const hit = routes.find(([k]) => t.includes(k))
    if (!hit) return Promise.reject(new Error(`unrouted: ${t.slice(0, 100)}`))
    return Promise.resolve(hit[1] as readonly T[])
  }
  return {
    log,
    db: {
      execute: run,
      transaction: <R>(fn: (tx: { execute: typeof run }) => Promise<R>) => fn({ execute: run }),
    },
  }
}

const game = (over: Partial<Game> = {}): Game => ({
  playedAt: '2026-12-11T20:00:00.000Z',
  goals: 1,
  assists: 1,
  pim: 0,
  position: 'F',
  saves: 0,
  shotsAgainst: 0,
  ...over,
})

// ── Evidence SQL ─────────────────────────────────────────────────────────────

void test('goal evidence is ONE statement for all goals: counted games, active title, no AI goalie, from each from_at', () => {
  const t = text(
    g.goalEvidenceSql([
      { id: 1, playerId: 5, fromAt: '2026-12-01T00:00:00Z' },
      { id: 2, playerId: 6, fromAt: '2026-12-02T00:00:00Z' },
    ]),
  )
  assert.match(
    t,
    /from \(values \(\$1::bigint, \$2::int, \$3::timestamptz\), \(\$4::bigint, \$5::int, \$6::timestamptz\)\) as c\(goal_id, player_id, from_at\)/,
  )
  assert.match(t, /join player_match_stats s on s\.player_id = c\.player_id/)
  assert.match(
    t,
    /where p\.ai_goalie_side is null and m\.game_title_id = \(select g\.id from game_titles g where g\.is_active/,
  )
  assert.match(
    t,
    /and m\.result <> 'DNF' and m\.played_at >= c\.from_at order by c\.goal_id, m\.played_at, m\.id$/,
  )
})

void test('counted games of one player: same rules, the player and the start bound', () => {
  const r = render(g.countedGamesSql(7, '2026-12-01T00:00:00Z'))
  assert.match(
    r.text,
    /where s\.player_id = \$1 and p\.ai_goalie_side is null and m\.game_title_id = \(select g\.id from game_titles g where g\.is_active/,
  )
  assert.match(
    r.text,
    /m\.result <> 'DNF' and m\.played_at >= \$2::timestamptz order by m\.played_at, m\.id$/,
  )
  assert.deepEqual(r.params, [7, '2026-12-01T00:00:00Z'])
  assert.match(
    r.text,
    /case when s\.is_goalie or coalesce\(s\.position, p\.position\) = 'goalie' then 'G' when coalesce\(s\.position, p\.position\) = 'defenseMen' then 'D' else 'F' end as grp/,
  )
})

void test('loadGoalEvidence: an empty list makes no call; rows group by goal; a goal with no game gets []', async () => {
  const none = router([])
  assert.equal((await g.loadGoalEvidence([], none.db as never)).size, 0)
  assert.equal(none.log.length, 0)
  const s = router([
    [
      'as c(goal_id',
      [
        {
          goal_id: '1',
          played_at: '2026-12-11 20:00:00+00',
          goals: 2,
          assists: 1,
          pim: 0,
          grp: 'F',
          saves: 0,
          shots_against: 0,
        },
        {
          goal_id: '1',
          played_at: '2026-12-12 20:00:00+00',
          goals: 0,
          assists: 0,
          pim: 4,
          grp: 'D',
          saves: 0,
          shots_against: 0,
        },
        {
          goal_id: '2',
          played_at: '2026-12-12 20:00:00+00',
          goals: 0,
          assists: 0,
          pim: 0,
          grp: 'G',
          saves: 20,
          shots_against: 22,
        },
      ],
    ],
  ])
  const ev = await g.loadGoalEvidence(
    [
      { id: 1, playerId: 5, fromAt: '2026-12-01T00:00:00Z' },
      { id: 2, playerId: 6, fromAt: '2026-12-01T00:00:00Z' },
      { id: 3, playerId: 7, fromAt: '2026-12-01T00:00:00Z' },
    ],
    s.db as never,
  )
  assert.equal(s.log.length, 1, 'one query in all')
  assert.deepEqual(
    ev.get(1)?.games.map((x) => x.position),
    ['F', 'D'],
  )
  assert.equal(ev.get(1)?.games[0]?.playedAt, '2026-12-11T20:00:00.000Z')
  assert.deepEqual([ev.get(2)?.games[0]?.saves, ev.get(2)?.games[0]?.shotsAgainst], [20, 22])
  assert.deepEqual(ev.get(3), { fromAt: '2026-12-01T00:00:00.000Z', games: [] })
})

// ── Goal rows ────────────────────────────────────────────────────────────────

void test('updateGoal changes only a goal that is still proposed or active, and only known columns and statuses', () => {
  const t = text(g.updateGoalSql(1, { status: 'active', fromAt: '2026-12-11T00:00:00Z' })!)
  assert.match(
    t,
    /set "status" = \$1, "from_at" = \$2::timestamptz where g\.id = \$3 and g\.status in \('proposed', 'active'\) returning g\.id/,
  )
  assert.throws(() => g.updateGoalSql(1, { status: 'bogus' as never }), RangeError)
  assert.throws(() => g.updateGoalSql(1, { playerId: 3 } as never), RangeError)
  assert.equal(g.updateGoalSql(1, {}), null)
})

void test('a check closes a goal once: the guard is in the WHERE and only closed results are allowed', () => {
  const t = text(
    g.applyGoalCheckSql({ id: 1, status: 'met', result: { a: 1 }, checkedAt: NOW.toISOString() }),
  )
  assert.match(
    t,
    /set status = \$1, result = \$2::jsonb, checked_at = \$3::timestamptz where g\.id = \$4 and g\.status in \('proposed', 'active'\) returning g\.id$/,
  )
  for (const status of ['active', 'proposed', 'declined', 'expired']) {
    assert.throws(
      () =>
        g.applyGoalCheckSql({
          id: 1,
          status: status as never,
          result: null,
          checkedAt: NOW.toISOString(),
        }),
      RangeError,
      status,
    )
  }
  assert.match(
    text(
      g.applyGoalCheckSql({ id: 1, status: 'void', result: null, checkedAt: NOW.toISOString() }),
    ),
    /result = null/,
  )
})

void test('applyGoalChecks: no call for an empty list; ids changed are returned; a closed goal returns nothing', async () => {
  const none = router([])
  assert.deepEqual(await g.applyGoalChecks([], none.db as never), [])
  assert.equal(none.log.length, 0)
  const s = router([['update front_office_goals', [{ id: '4' }]]])
  assert.deepEqual(
    await g.applyGoalChecks(
      [{ id: 4, status: 'missed', result: null, checkedAt: NOW.toISOString() }],
      s.db as never,
    ),
    [4],
  )
  const closed = router([['update front_office_goals', []]])
  assert.deepEqual(
    await g.applyGoalChecks(
      [{ id: 4, status: 'met', result: null, checkedAt: NOW.toISOString() }],
      closed.db as never,
    ),
    [],
  )
})

void test('the open goal list joins the press level and leaves AI goalies out', async () => {
  const t = text(g.listOpenGoalsSql())
  assert.match(t, /coalesce\(pp\.press_level, 'full'\) as press_level/)
  assert.match(t, /where g\.status in \('proposed', 'active'\) and p\.ai_goalie_side is null/)
  const row = {
    id: 1,
    player_id: 2,
    club_season_id: 3,
    setter: 'ray',
    kind: 'points_pg',
    spec: { kind: 'points_pg' },
    status: 'active',
    from_at: '2026-12-11 00:00:00+00',
    result: null,
    thread_id: null,
    proposed_at: '2026-12-10 00:00:00+00',
    decided_at: null,
    checked_at: null,
    press_level: 'bogus',
  }
  const [o] = await g.listOpenGoalsForCheck(
    router([['from front_office_goals g', [row]]]).db as never,
  )
  assert.equal(o?.pressLevel, 'out')
  assert.equal(o?.fromAt, '2026-12-11T00:00:00.000Z')
})

// ── The coach's word ─────────────────────────────────────────────────────────

void test('coachWordOf: +1 at 10% above the season norm, -1 at 20% below, else 0; under 6 games gives 0', () => {
  // 20 games at 1 point, then the last 10 at 1.1 (norm = 1.05, recent = 1.1 = +4.8%) -> 0
  const base = Array.from({ length: 20 }, () => game({ goals: 1, assists: 0 }))
  assert.equal(g.coachWordOf(base), 0)
  const hot = [
    ...Array.from({ length: 10 }, () => game({ goals: 1, assists: 0 })),
    ...Array.from({ length: 10 }, () => game({ goals: 2, assists: 0 })),
  ]
  assert.equal(g.coachWordOf(hot), 1) // recent 2.0 vs norm 1.5 = +33%
  const cold = [
    ...Array.from({ length: 10 }, () => game({ goals: 2, assists: 0 })),
    ...Array.from({ length: 10 }, () => game({ goals: 1, assists: 0 })),
  ]
  assert.equal(g.coachWordOf(cold), -1) // recent 1.0 vs norm 1.5 = -33%
  const mild = [
    ...Array.from({ length: 10 }, () => game({ goals: 1, assists: 1 })),
    ...Array.from({ length: 10 }, () => game({ goals: 1, assists: 1 })),
  ]
  assert.equal(g.coachWordOf(mild), 0)
  assert.equal(g.coachWordOf(hot.slice(0, 5)), 0)
  assert.equal(g.coachWordOf([]), 0)
  assert.equal(
    g.coachWordOf(Array.from({ length: 12 }, () => game({ goals: 0, assists: 0 }))),
    0,
    'a norm of 0 gives 0',
  )
})

void test('coachFormOf: the numbers behind the word (last 10 games against the norm of all games)', () => {
  const cold = [
    ...Array.from({ length: 10 }, () => game({ goals: 2, assists: 0 })),
    ...Array.from({ length: 10 }, () => game({ goals: 1, assists: 0 })),
  ]
  assert.deepEqual(g.coachFormOf(cold), {
    word: -1,
    goalie: false,
    games: 20,
    recentGames: 10,
    recentPoints: 10,
    norm: 1.5,
    recent: 1,
  })
  // under 6 games: no word, the numbers are still there
  const few = g.coachFormOf(cold.slice(0, 5))
  assert.equal(few.word, 0)
  assert.equal(few.recentGames, 5)
  assert.equal(g.coachFormOf([]).norm, null)
})

void test('coachWordOf: a goalie is measured by save percentage', () => {
  const gk = (saves: number) =>
    game({ position: 'G', goals: 0, assists: 0, saves, shotsAgainst: 30 })
  const games = [
    ...Array.from({ length: 10 }, () => gk(25)),
    ...Array.from({ length: 10 }, () => gk(27)),
  ]
  assert.equal(g.coachWordOf(games), 0, 'a save percentage rarely moves 10%')
})

// ── Deadline candidates ──────────────────────────────────────────────────────

const candRow = (id: number, over: Record<string, unknown> = {}) => ({
  ...deal(id, { player_id: id, length_years: 2, signed_season_id: 1 }),
  gamertag: `P${String(id)}`,
  name: `Site ${String(id)}`,
  discord_user_id: '123456789012345678',
  press_level: 'full',
  ...over,
})

void test('the candidate statement leaves out no-sign players and players with an executed talk, humans only', () => {
  const t = text(g.candidatesSql(2))
  assert.match(t, /where c\.status = 'approved' and not c\.is_ai and /)
  assert.match(
    t,
    /not exists \( select 1 from front_office_no_sign ns where ns\.player_id = p\.id and ns\.club_season_id = \$\d+\)/,
  )
  assert.match(
    t,
    /not exists \( select 1 from front_office_negotiations n where n\.player_id = p\.id and n\.club_season_id = \$\d+ and n\.state = 'executed'\)/,
  )
  assert.match(t, /p\.ai_goalie_side is null/)
  assert.ok(t.includes("coalesce(nullif(btrim(pp.player_name), ''), p.gamertag) as name"))
})

void test('listDeadlineCandidates: only deals with one season left; the last offer is the newest turn offer, else the sheet', async () => {
  const sheetTerms = { contractType: 'one-way', capHit: 3_000_000, seasons: 3 }
  const s = router([
    ['from club_seasons cs join game_titles gt', CAL],
    [
      'from player_contracts c join players p',
      [
        candRow(1), // signed S1, length 2, now S2: one season left
        candRow(2, { length_years: 5 }), // four left: not a candidate
        candRow(3, { signed_season_id: 2, length_years: 1 }), // signed this season, length 1: one left, flagged
        candRow(4), // no talk
      ],
    ],
    [
      'from front_office_negotiations n where n.club_season_id',
      [
        talkRow({ id: 11, player_id: 1, state: 'ended', origin: 'talks' }),
        talkRow({ id: 12, player_id: 3, state: 'reversed', origin: 'talks' }),
        talkRow({
          id: 13,
          player_id: 3,
          state: 'frozen',
          origin: 'talks',
          sheet_json: {
            talkId: 13,
            version: 1,
            terms: sheetTerms,
            startSeasonLabel: 'a',
            endSeasonLabel: 'b',
            text: '',
          },
        }),
      ],
    ],
    [
      'from front_office_turns t',
      [{ negotiation_id: 11, offer: { contractType: 'two-way', capHit: 2_050_000, seasons: 2 } }],
    ],
  ])
  const out = await g.listDeadlineCandidates(NOW, s.db as never)
  assert.deepEqual(
    out.map((c) => c.player.id),
    [1, 3, 4],
  )
  assert.deepEqual(
    out.map((c) => [c.player.name, c.player.gamertag]),
    [
      ['Site 1', 'P1'],
      ['Site 3', 'P3'],
      ['Site 4', 'P4'],
    ],
    'the site name is the name; the gamertag stays',
  )
  const [c1, c3, c4] = out
  assert.deepEqual(c1?.lastOffer, { contractType: 'two-way', capHit: 2_050_000, seasons: 2 })
  assert.equal(c1?.talk?.id, 11)
  assert.equal(c3?.talk?.id, 13, 'a reversed talk is not the talk; the newest other one is')
  assert.deepEqual(c3?.lastOffer, sheetTerms, 'no turn offer: the sheet terms')
  assert.deepEqual(c3?.states.sort(), ['frozen', 'reversed'])
  assert.equal(c3?.signedThisSeason, true)
  assert.equal(c1?.signedThisSeason, false)
  assert.deepEqual([c4?.talk, c4?.lastOffer, c4?.states], [null, null, []])
  assert.equal(c1?.player.isMember, true)
})

void test('listDeadlineCandidates: a reopened (cancelled) talk is a normal candidate again; a reversed one is flagged', async () => {
  const s = router([
    ['from club_seasons cs join game_titles gt', CAL],
    ['from player_contracts c join players p', [candRow(1), candRow(2)]],
    [
      'from front_office_negotiations n where n.club_season_id',
      [
        talkRow({
          id: 21,
          player_id: 1,
          state: 'cancelled',
          origin: 'talks',
          ended_reason: 'undone by the operator (reopened by the operator)',
        }),
        talkRow({ id: 22, player_id: 2, state: 'reversed', origin: 'talks' }),
      ],
    ],
    ['from front_office_turns t', []],
  ])
  const out = await g.listDeadlineCandidates(NOW, s.db as never)
  assert.deepEqual(
    out.map((c) => [c.player.id, c.talk, c.states]),
    [
      [1, null, ['cancelled']],
      [2, null, ['reversed']],
    ],
  )
})

void test('listDeadlineCandidates: nothing before the first season; a deal the calendar cannot place is left out', async () => {
  const early = router([['from club_seasons cs join game_titles gt', CAL]])
  assert.deepEqual(
    await g.listDeadlineCandidates(new Date('2026-09-01T00:00:00Z'), early.db as never),
    [],
  )
  assert.equal(early.log.length, 1)
  const s = router([
    ['from club_seasons cs join game_titles gt', CAL],
    ['from player_contracts c join players p', [candRow(1, { signed_season_id: 99 })]],
  ])
  assert.deepEqual(await g.listDeadlineCandidates(NOW, s.db as never), [])
})

void test('dealTermsOf reads a complete offer only', () => {
  assert.deepEqual(g.dealTermsOf({ contractType: 'one-way', capHit: 1_000_000, seasons: 2 }), {
    contractType: 'one-way',
    capHit: 1_000_000,
    seasons: 2,
  })
  assert.deepEqual(g.dealTermsOf('{"contractType":"two-way","capHit":900000,"seasons":1}'), {
    contractType: 'two-way',
    capHit: 900_000,
    seasons: 1,
  })
  for (const bad of [
    null,
    5,
    {},
    { contractType: 'entry-level', capHit: 1, seasons: 1 },
    { contractType: 'two-way', capHit: 'x', seasons: 1 },
    { contractType: 'two-way', capHit: 1, seasons: 0 },
    { contractType: 'two-way', capHit: 1, seasons: 1.5 },
  ]) {
    assert.equal(g.dealTermsOf(bad), null, JSON.stringify(bad))
  }
})

// ── Position split, club norms, team record (FIX-H data layer) ───────────────

const counted = (grp: string, goals: number, assists: number, day: number) => ({
  played_at: `2026-12-${String(day).padStart(2, '0')} 20:00:00+00`,
  goals,
  assists,
  pim: 0,
  grp,
  saves: 0,
  shots_against: 0,
})

void test('getPositionSplit: the counted games of the active title, the last games of the window by group', async () => {
  const rows = [
    counted('F', 2, 2, 1),
    counted('D', 0, 1, 2),
    counted('D', 1, 1, 3),
    counted('F', 1, 0, 4),
  ]
  const s = router([['from player_match_stats s', rows]])
  const split = await g.getPositionSplit(7, 3, s.db as never)
  assert.equal(s.log.length, 1, 'one read')
  assert.match(s.log[0]!, /where s\.player_id = \$1 and p\.ai_goalie_side is null/)
  assert.match(s.log[0]!, /m\.result <> 'DNF'/)
  assert.equal(split.games, 3)
  assert.equal(split.window, 3)
  assert.deepEqual([split.groups.D.games, split.groups.D.points, split.groups.D.ppg], [2, 3, 1.5])
  assert.deepEqual([split.groups.F.games, split.groups.F.ppg], [1, 1])
  assert.equal(split.top, 'D')
  // The default window is the last 26 games.
  const all = await g.getPositionSplit(7, undefined, s.db as never)
  assert.equal(all.window, 26)
  assert.equal(all.games, 4)
})

void test('counted games carry the forward position: the SQL reads the position word, a forward row gives LW, C or RW', async () => {
  const r = render(g.countedGamesSql(7, '2026-12-01T00:00:00Z'))
  assert.match(r.text, /coalesce\(s\.position, p\.position\) as pos,/)
  assert.match(r.text, /^select m\.played_at/)
  assert.doesNotMatch(r.text, /\b(insert|update|delete)\b/i)
  const row = (grp: string, pos: string | null) => ({ ...counted(grp, 1, 1, 1), pos })
  assert.equal(g.gameFromRow(row('F', 'rightWing')).slot, 'RW')
  assert.equal(g.gameFromRow(row('F', 'leftWing')).slot, 'LW')
  assert.equal(g.gameFromRow(row('F', 'center')).slot, 'C')
  // No forward position: a defence or goalie game, a missing word, an unknown word, an old row.
  assert.equal('slot' in g.gameFromRow(row('D', 'defenseMen')), false)
  assert.equal('slot' in g.gameFromRow(row('G', 'goalie')), false)
  assert.equal('slot' in g.gameFromRow(row('F', null)), false)
  assert.equal('slot' in g.gameFromRow(row('F', 'rover')), false)
  assert.equal('slot' in g.gameFromRow(counted('F', 1, 1, 1)), false)
  // A row the group rule calls D never gets a forward position, whatever the word says.
  assert.equal('slot' in g.gameFromRow(row('D', 'rightWing')), false)

  const rows = [
    row('F', 'rightWing'),
    { ...counted('F', 2, 1, 2), pos: 'rightWing' },
    { ...counted('F', 0, 1, 3), pos: 'center' },
    { ...counted('D', 0, 1, 4), pos: 'defenseMen' },
    { ...counted('F', 1, 0, 5), pos: null },
  ]
  const s = router([['from player_match_stats s', rows]])
  const split = await g.getPositionSplit(7, undefined, s.db as never)
  assert.equal(split.groups.F.games, 4)
  assert.deepEqual([split.slots.RW.games, split.slots.RW.points, split.slots.RW.ppg], [2, 5, 2.5])
  assert.deepEqual([split.slots.C.games, split.slots.C.ppg], [1, 1])
  assert.deepEqual([split.slots.LW.games, split.slots.LW.ppg], [0, null])
})

void test('club group totals: ONE statement, read-only, counted games of the active title, no AI goalie, grouped by position group', () => {
  const r = render(g.clubGroupTotalsSql(null))
  assert.match(
    r.text,
    /^select t\.grp, count\(\*\) as games, count\(distinct t\.player_id\) as players/,
  )
  assert.match(
    r.text,
    /sum\(t\.goals\) as goals, sum\(t\.assists\) as assists, sum\(t\.saves\) as saves, sum\(t\.shots_against\) as shots_against/,
  )
  assert.match(
    r.text,
    /case when s\.is_goalie or coalesce\(s\.position, p\.position\) = 'goalie' then 'G' when coalesce\(s\.position, p\.position\) = 'defenseMen' then 'D' else 'F' end as grp/,
  )
  assert.match(
    r.text,
    /where p\.ai_goalie_side is null and m\.game_title_id = \(select g\.id from game_titles g where g\.is_active/,
  )
  assert.match(r.text, /and m\.result <> 'DNF'\) t group by t\.grp order by t\.grp$/)
  assert.doesNotMatch(r.text, /\b(insert|update|delete)\b/i)
  assert.deepEqual(r.params, [])
})

void test('club group totals: one player can be left out (his own games are not the norm he is set against)', () => {
  const r = render(g.clubGroupTotalsSql(7))
  assert.match(r.text, /and m\.result <> 'DNF' and s\.player_id <> \$1\) t group by t\.grp/)
  assert.deepEqual(r.params, [7])
})

void test('listClubGroupNorms: totals to norms; a group with no row is empty', async () => {
  const s = router([
    [
      'group by t.grp',
      [
        {
          grp: 'D',
          games: '150',
          players: '4',
          goals: '30',
          assists: '75',
          saves: '0',
          shots_against: '0',
        },
        {
          grp: 'F',
          games: '300',
          players: '7',
          goals: '240',
          assists: '300',
          saves: '0',
          shots_against: '0',
        },
      ],
    ],
  ])
  const n = await g.listClubGroupNorms(7, s.db as never)
  assert.equal(s.log.length, 1)
  assert.deepEqual(n.D, { group: 'D', games: 150, players: 4, ppg: 0.7, savePct: null })
  assert.deepEqual(n.F, { group: 'F', games: 300, players: 7, ppg: 1.8, savePct: null })
  assert.deepEqual(n.G, { group: 'G', games: 0, players: 0, ppg: null, savePct: null })
  // An unknown group word in a row is ignored (never counted as forward).
  const odd = router([
    [
      'group by t.grp',
      [{ grp: 'X', games: 9, players: 1, goals: 9, assists: 9, saves: 0, shots_against: 0 }],
    ],
  ])
  const o = await g.listClubGroupNorms(null, odd.db as never)
  assert.equal(o.F.games, 0)
})

void test('team record split: ONE statement, read-only, the counted club games of the active title, split by whether the player has a stat line', () => {
  const r = render(g.teamRecordSplitSql(7))
  assert.match(
    r.text,
    /^select count\(\*\) filter \(where x\.match_id is not null and m\.result = 'WIN'\) as with_wins,/,
  )
  for (const [side, cond] of [
    ['with', 'x\\.match_id is not null'],
    ['without', 'x\\.match_id is null'],
  ] as const) {
    for (const [col, res] of [
      ['wins', 'WIN'],
      ['losses', 'LOSS'],
      ['otl', 'OTL'],
    ] as const) {
      assert.match(
        r.text,
        new RegExp(
          `count\\(\\*\\) filter \\(where ${cond} and m\\.result = '${res}'\\) as ${side}_${col}`,
        ),
        `${side}_${col}`,
      )
    }
  }
  assert.match(
    r.text,
    /from matches m left join \(select distinct s\.match_id from player_match_stats s where s\.player_id = \$1\) x on x\.match_id = m\.id/,
  )
  assert.match(
    r.text,
    /where m\.game_title_id = \(select g\.id from game_titles g where g\.is_active [^)]*\) and m\.result <> 'DNF'$/,
  )
  assert.doesNotMatch(r.text, /\b(insert|update|delete)\b/i)
  assert.deepEqual(r.params, [7])
})

void test('getTeamRecordSplit: the trial numbers (79-53 with him, 12-5 without him); no row is an empty record', async () => {
  const s = router([
    [
      'as with_wins',
      [
        {
          with_wins: '79',
          with_losses: '45',
          with_otl: '8',
          without_wins: '12',
          without_losses: '4',
          without_otl: '1',
        },
      ],
    ],
  ])
  const rec = await g.getTeamRecordSplit(7, s.db as never)
  assert.equal(s.log.length, 1)
  assert.deepEqual(rec.with, { wins: 79, losses: 53, otl: 8, games: 132, winPct: 59.8 })
  assert.deepEqual(rec.without, { wins: 12, losses: 5, otl: 1, games: 17, winPct: 70.6 })
  const none = await g.getTeamRecordSplit(7, router([['as with_wins', []]]).db as never)
  assert.deepEqual(none.with, { wins: 0, losses: 0, otl: 0, games: 0, winPct: null })
  assert.deepEqual(none.without, { wins: 0, losses: 0, otl: 0, games: 0, winPct: null })
})
