/**
 * Line chemistry (`getLineChemistry`, the "Lines" tab on `/stats`): the pure line builder with
 * fixture games, and the SQL text. DB-free: the test reads the SQL; it does not run it.
 *
 * `../chemistry-lines.js` reaches the db client, which throws at import time without
 * DATABASE_URL. postgres.js connects lazily and nothing here queries, so a closed-port
 * placeholder is set.
 *
 * Run:
 *   pnpm --filter @eanhl/db build && \
 *   node --test packages/db/dist/queries/__tests__/chemistry-lines.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import { PgDialect } from 'drizzle-orm/pg-core'
import type { MatchResult } from '../../schema/index.js'
import type { LineSkaterRow } from '../chemistry-lines.js'

process.env.DATABASE_URL = 'postgresql://chemistry-lines-test:unused@127.0.0.1:1/unused'

const {
  buildLineChemistry,
  getLineChemistry,
  lineChemistryQuery,
  lineLabel,
  lineSkaterFromRow,
  LINES_GAME_MODE,
  LINES_REGULAR_MIN_GAMES,
} = await import('../chemistry-lines.js')

// ── Fixture ─────────────────────────────────────────────────────────────────────────────────

const NAMES: Record<number, string> = {
  1: 'Silky',
  2: 'Orlov',
  3: 'Stick',
  4: 'Dman One',
  5: 'Dman Two',
  90: 'GuestFwd',
  91: 'GuestDef',
  92: 'OtherGuestFwd',
}

type Lineup = Partial<Record<'leftWing' | 'center' | 'rightWing', number>> & { d?: number[] }

let nextMatchId = 100

/** The skater rows of one game. A slot left out has no row: an AI skater. */
function game(result: MatchResult, score: [number, number], lineup: Lineup): LineSkaterRow[] {
  const matchId = nextMatchId++
  const base = { matchId, result, scoreFor: score[0], scoreAgainst: score[1] }
  const skater = (playerId: number, position: string): LineSkaterRow => ({
    ...base,
    playerId,
    position,
    toiSeconds: 3600,
    gamertag: NAMES[playerId] ?? null,
    playerName: null,
  })
  const rows: LineSkaterRow[] = []
  for (const position of ['leftWing', 'center', 'rightWing'] as const) {
    const playerId = lineup[position]
    if (playerId !== undefined) rows.push(skater(playerId, position))
  }
  for (const playerId of lineup.d ?? []) rows.push(skater(playerId, 'defenseMen'))
  if (rows.length === 0) {
    rows.push({
      ...base,
      playerId: null,
      position: null,
      toiSeconds: null,
      gamertag: null,
      playerName: null,
    })
  }
  return rows
}

const TRIO = { leftWing: 1, center: 2, rightWing: 3 }

/**
 * 9 games. Players 1 to 5 are regulars (5+ skater games); 90, 91 and 92 are guests (1 game).
 *
 *  1-4  full trio + D 4,5     WIN 4-2, WIN 3-1, LOSS 1-3, OTL 2-3
 *  5    full trio + D 4,5     DNF 1-0   (a DNF game)
 *  6    1 - 2 - guest 90, D 4 + guest 91        WIN 5-2   (a trio with a guest)
 *  7    1 - 2 - guest 92, D 4,5                 LOSS 0-4  (a second guest: the same line)
 *  8    AI - 2 - 3, D 5 + AI                    WIN 2-1   (AI slots)
 *  9    no skater row                           LOSS 0-6
 */
function fixture(): LineSkaterRow[] {
  nextMatchId = 100
  return [
    ...game('WIN', [4, 2], { ...TRIO, d: [4, 5] }),
    ...game('WIN', [3, 1], { ...TRIO, d: [4, 5] }),
    ...game('LOSS', [1, 3], { ...TRIO, d: [4, 5] }),
    ...game('OTL', [2, 3], { ...TRIO, d: [4, 5] }),
    ...game('DNF', [1, 0], { ...TRIO, d: [4, 5] }),
    ...game('WIN', [5, 2], { leftWing: 1, center: 2, rightWing: 90, d: [4, 91] }),
    ...game('LOSS', [0, 4], { leftWing: 1, center: 2, rightWing: 92, d: [4, 5] }),
    ...game('WIN', [2, 1], { center: 2, rightWing: 3, d: [5] }),
    ...game('LOSS', [0, 6], {}),
  ]
}

const record = (r: {
  games: number
  wins: number
  losses: number
  otl: number
  dnf: number
  goalsFor: number
  goalsAgainst: number
}) => [r.games, r.wins, r.losses, r.otl, r.dnf, r.goalsFor, r.goalsAgainst]

// ── The builder ─────────────────────────────────────────────────────────────────────────────

void test('the team baseline counts each game; a DNF game is a game with no goals', () => {
  const out = buildLineChemistry(fixture())
  // 4 wins, 3 losses, 1 OTL, 1 DNF. Goals leave out the DNF game (1-0).
  assert.deepEqual(record(out.team), [9, 4, 3, 1, 1, 17, 22])
  assert.equal(out.gameMode, '6s')
  assert.equal(out.regularMinGames, LINES_REGULAR_MIN_GAMES)
  assert.equal(out.unplacedSkaters, 0)
})

void test('a forward line is the same 3 players in the same 3 slots; the DNF game is shown', () => {
  const out = buildLineChemistry(fixture())
  const trio = out.forwardLines[0]
  assert.ok(trio)
  assert.equal(trio.key, 'p1|p2|p3')
  assert.equal(lineLabel(trio.slots), 'Silky - Orlov - Stick')
  // 5 games: 2 wins, 1 loss, 1 OTL, 1 DNF. The DNF game adds a game, not goals.
  assert.deepEqual(record(trio), [5, 2, 1, 1, 1, 10, 9])
  const [lw] = trio.slots
  assert.deepEqual(lw, {
    kind: 'player',
    playerId: 1,
    gamertag: 'Silky',
    playerName: null,
    skaterGames: 7,
  })
})

void test('guests are one group: two different guests give one line', () => {
  const out = buildLineChemistry(fixture())
  const withGuest = out.forwardLines.find((l) => l.key === 'p1|p2|guest')
  assert.ok(withGuest)
  assert.equal(lineLabel(withGuest.slots), 'Silky - Orlov - guest')
  assert.deepEqual(record(withGuest), [2, 1, 1, 0, 0, 5, 6])
  // No guest has a name in any line.
  const names = [...out.forwardLines, ...out.defencePairs].map((l) => lineLabel(l.slots)).join(' ')
  assert.doesNotMatch(names, /GuestFwd|GuestDef|OtherGuestFwd/)
})

void test('a slot with no human skater shows AI', () => {
  const out = buildLineChemistry(fixture())
  const withAi = out.forwardLines.find((l) => l.key === 'ai|p2|p3')
  assert.ok(withAi)
  assert.equal(lineLabel(withAi.slots), 'AI - Orlov - Stick')
  assert.deepEqual(record(withAi), [1, 1, 0, 0, 0, 2, 1])

  const aiPair = out.defencePairs.find((l) => l.key === 'p5|ai')
  assert.ok(aiPair)
  assert.equal(lineLabel(aiPair.slots), 'Dman Two - AI')

  // The game with no skater row is not hidden.
  assert.deepEqual(
    record(out.forwardLines.find((l) => l.key === 'ai|ai|ai') ?? out.team),
    [1, 0, 1, 0, 0, 0, 6],
  )
  assert.deepEqual(
    record(out.defencePairs.find((l) => l.key === 'ai|ai') ?? out.team),
    [1, 0, 1, 0, 0, 0, 6],
  )
})

void test('a defence pair has no left or right; the player with more games is first', () => {
  const reversed = fixture().reverse()
  for (const rows of [fixture(), reversed]) {
    const out = buildLineChemistry(rows)
    const pair = out.defencePairs[0]
    assert.ok(pair)
    // Dman One has 7 games, Dman Two has 7 games too: the lower id is first.
    assert.equal(pair.key, 'p4|p5')
    assert.deepEqual(record(pair), [6, 2, 2, 1, 1, 10, 13])
    const guestPair = out.defencePairs.find((l) => l.key === 'p4|guest')
    assert.ok(guestPair)
    assert.equal(lineLabel(guestPair.slots), 'Dman One - guest')
  }
})

void test('the lines are in order of games, and each list adds up to the team', () => {
  const out = buildLineChemistry(fixture())
  assert.deepEqual(
    out.forwardLines.map((l) => [l.key, l.games]),
    [
      ['p1|p2|p3', 5],
      ['p1|p2|guest', 2],
      ['ai|p2|p3', 1],
      ['ai|ai|ai', 1],
    ],
  )
  for (const list of [out.forwardLines, out.defencePairs]) {
    const sum = (pick: (l: (typeof list)[number]) => number) =>
      list.reduce((n, l) => n + pick(l), 0)
    assert.equal(
      sum((l) => l.games),
      out.team.games,
    )
    assert.equal(
      sum((l) => l.wins),
      out.team.wins,
    )
    assert.equal(
      sum((l) => l.dnf),
      out.team.dnf,
    )
    assert.equal(
      sum((l) => l.goalsFor),
      out.team.goalsFor,
    )
    assert.equal(
      sum((l) => l.goalsAgainst),
      out.team.goalsAgainst,
    )
  }
})

void test('the guest minimum is a setting: at 1 game each skater has his own name', () => {
  const out = buildLineChemistry(fixture(), { regularMinGames: 1 })
  assert.ok(out.forwardLines.some((l) => lineLabel(l.slots) === 'Silky - Orlov - GuestFwd'))
  assert.ok(out.forwardLines.some((l) => lineLabel(l.slots) === 'Silky - Orlov - OtherGuestFwd'))
})

void test('two skaters in one forward slot: most ice time is in the line, the other is counted', () => {
  const rows = fixture()
  // A second "center" in the first game, with less ice time.
  rows.push({
    matchId: 100,
    result: 'WIN',
    scoreFor: 4,
    scoreAgainst: 2,
    playerId: 90,
    position: 'center',
    toiSeconds: 300,
    gamertag: 'GuestFwd',
    playerName: null,
  })
  // A skater row with a position that is not a 6s skater slot.
  rows.push({
    matchId: 101,
    result: 'WIN',
    scoreFor: 3,
    scoreAgainst: 1,
    playerId: 92,
    position: null,
    toiSeconds: 3600,
    gamertag: 'OtherGuestFwd',
    playerName: null,
  })
  const out = buildLineChemistry(rows)
  const top = out.forwardLines[0]
  assert.ok(top)
  assert.equal(top.key, 'p1|p2|p3')
  assert.equal(top.games, 5)
  assert.equal(out.unplacedSkaters, 2)
})

void test('no games: empty lists and a zero baseline', () => {
  const out = buildLineChemistry([])
  assert.deepEqual(record(out.team), [0, 0, 0, 0, 0, 0, 0])
  assert.deepEqual(out.forwardLines, [])
  assert.deepEqual(out.defencePairs, [])
})

// ── The row mapper ──────────────────────────────────────────────────────────────────────────

void test('lineSkaterFromRow: numbers that come as strings; nulls stay null', () => {
  assert.deepEqual(
    lineSkaterFromRow({
      matchId: '4321',
      result: 'OTL',
      scoreFor: '2',
      scoreAgainst: 3,
      playerId: '7',
      position: 'leftWing',
      toiSeconds: '3600',
      gamertag: 'Silky',
      playerName: 'Silky Joker',
    }),
    {
      matchId: 4321,
      result: 'OTL',
      scoreFor: 2,
      scoreAgainst: 3,
      playerId: 7,
      position: 'leftWing',
      toiSeconds: 3600,
      gamertag: 'Silky',
      playerName: 'Silky Joker',
    },
  )
  const empty = lineSkaterFromRow({
    matchId: 9,
    result: 'LOSS',
    scoreFor: 0,
    scoreAgainst: 6,
    playerId: null,
    position: null,
    toiSeconds: null,
    gamertag: null,
    playerName: null,
  })
  assert.equal(empty.playerId, null)
  assert.equal(empty.toiSeconds, null)
})

// ── The SQL text ────────────────────────────────────────────────────────────────────────────

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const query = () => {
  const q = new PgDialect().sqlToQuery(lineChemistryQuery(3, '6s'))
  return { text: flat(q.sql), params: q.params }
}

void test('SQL: the full text is pinned, and the title and the mode are parameters', () => {
  const { text, params } = query()
  assert.equal(
    text,
    flat(`select m.id as "matchId",
      m.result as "result",
      m.score_for as "scoreFor",
      m.score_against as "scoreAgainst",
      s.player_id as "playerId",
      s.position as "position",
      s.toi_seconds as "toiSeconds",
      p.gamertag as "gamertag",
      pp.player_name as "playerName"
    from matches m
    left join player_match_stats s
      on s.match_id = m.id
      and s.is_goalie = false
      and not exists (
        select 1 from players g where g.id = s.player_id and g.ai_goalie_side is not null
      )
    left join players p on p.id = s.player_id
    left join player_profiles pp on pp.player_id = p.id
    where m.game_title_id = $1 and m.game_mode = $2
    order by m.id, s.player_id`),
  )
  assert.deepEqual(params, [3, '6s'])
})

void test('SQL: each column has its table alias, so the subquery cannot bind to the wrong table', () => {
  const { text } = query()
  // The AI-goalie subquery reads its own `players g` and the outer `s`, by alias.
  assert.match(text, /from players g where g\.id = s\.player_id and g\.ai_goalie_side is not null/)
  // No bare column: every known column name has an alias and a dot in front of it.
  const columns = [
    'id',
    'result',
    'score_for',
    'score_against',
    'player_id',
    'position',
    'toi_seconds',
    'gamertag',
    'player_name',
    'match_id',
    'is_goalie',
    'ai_goalie_side',
    'game_title_id',
    'game_mode',
  ]
  for (const column of columns) {
    const bare = new RegExp(`(?<![.\\w"])${column}(?![\\w"])`)
    assert.doesNotMatch(text, bare, `bare column ${column}`)
  }
  // The filters are on the outer `matches m` only: a game with no skater row stays in.
  assert.match(text, /from matches m left join player_match_stats s on s\.match_id = m\.id/)
  assert.match(
    text,
    /where m\.game_title_id = \$1 and m\.game_mode = \$2 order by m\.id, s\.player_id$/,
  )
})

// ── The mode rule ───────────────────────────────────────────────────────────────────────────

void test('3s has no lines: the read returns null and does not query', async () => {
  assert.equal(LINES_GAME_MODE, '6s')
  // The placeholder DATABASE_URL cannot connect, so a query here would reject.
  assert.equal(await getLineChemistry(3, '3s'), null)
})
