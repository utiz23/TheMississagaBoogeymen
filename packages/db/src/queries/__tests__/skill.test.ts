/**
 * Skill queries (migration 0097): the SQL text of the reads and deletes, pinned with `.toSQL()`, and
 * the guards that stop a bad number before any write. DB-free: the test reads the SQL, it does not
 * run it (the PGlite script of task skill-store does that). `../skill.js` reaches the db client,
 * which throws at import time without DATABASE_URL; postgres.js connects lazily, so a closed-port
 * placeholder is set.
 *
 * Run (this file is NOT run by `pnpm --filter @eanhl/db test`: its glob misses `queries/__tests__`):
 *   pnpm --filter @eanhl/db build && node --test packages/db/dist/queries/__tests__/skill.test.js
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { SkillDb } from '../skill.js'

process.env.DATABASE_URL = 'postgresql://skill-test:unused@127.0.0.1:1/unused'

const q = await import('../skill.js')
const { db } = await import('../../client.js')

const flat = (s: string) => s.replace(/\s+/g, ' ').trim()
const sqlOf = (b: { toSQL(): { sql: string; params: unknown[] } }) => {
  const r = b.toSQL()
  return { text: flat(r.sql), params: r.params }
}

void test('listCountedGames: member rule, DNF and the left-out games are in the SQL', () => {
  const { text, params } = sqlOf(q.countedGamesQuery(db, 7, 2, 900))
  assert.ok(text.includes('ea_member_season_stats'), 'MEMBER_CONDITION (the PlayerLink rule)')
  assert.ok(text.includes('p.pinned_to_roster'))
  assert.ok(text.includes('"player_match_stats"."player_dnf" = $'), 'our DNF line does not count')
  assert.ok(text.includes('"matches"."game_mode" = $'))
  assert.ok(text.includes('"matches"."result" <> $'))
  assert.ok(text.includes('between $'), 'the left-out range')
  assert.ok(
    params.includes(5) && params.includes(3413) && params.includes(3420),
    'player 5, 3413-3420',
  )
  assert.ok(params.includes('6s') && params.includes('DNF'))
  assert.ok(text.includes('"skill_game_scores"."version_id" = $'))
  assert.ok(text.includes('"skill_game_scores"."side" = $'))
  assert.ok(
    text.endsWith(
      'order by "matches"."played_at" asc, "matches"."id" asc, "skill_game_scores"."player_id" asc',
    ),
    'oldest first: played_at, then match id',
  )
  assert.ok(text.includes('<= (select u.played_at, u.id from matches u where u.id = $'))
  assert.deepEqual(params.slice(0, 2), [7, 'us'])
})

void test('listTitleSkaters: our lines carry the same member rule, DNF and left-out games', () => {
  const { text, params } = sqlOf(q.titleOurLinesQuery(db, 3))
  assert.ok(text.includes('ea_member_season_stats'))
  assert.ok(text.includes('"player_match_stats"."player_dnf" = $'))
  assert.ok(text.includes('between $'))
  assert.ok(params.includes(5) && params.includes(3413) && params.includes(3420))
  assert.ok(text.includes('"p"."ai_goalie_side" is null'), 'AI goalies are out')
  assert.ok(text.includes('"player_match_stats"."is_goalie" = $'), 'goalies are out')
  assert.ok(text.includes('"matches"."game_mode" = $'))
  assert.ok(text.includes('"matches"."result" <> $'))
  assert.ok(text.includes('order by "matches"."played_at" asc, "matches"."id" asc'))
  assert.ok(!text.includes('skill_'), 'reads no skill table')
})

void test('listTitleSkaters: opponent lines are skaters of finished 6s games, no skill table', () => {
  const { text, params } = sqlOf(q.titleOpponentLinesQuery(db, 3))
  assert.ok(text.includes('"opponent_player_match_stats"."is_goalie" = $'))
  assert.ok(text.includes('"matches"."game_mode" = $'))
  assert.ok(text.includes('"matches"."result" <> $'))
  assert.ok(params.includes('6s') && params.includes('DNF'))
  assert.ok(text.includes('order by "matches"."played_at" asc, "matches"."id" asc'))
  assert.ok(!text.includes('skill_'))
  assert.ok(!text.includes('ea_member_season_stats'), 'opponents have no member rule')
})

void test('getMatchSkaters: asks for a 6s game that is not a DNF', () => {
  const { text, params } = sqlOf(q.matchHeaderQuery(db, 41))
  assert.ok(text.includes('"game_mode" = $'))
  assert.ok(text.includes('"result" <> $'))
  assert.deepEqual(params, [41, '6s', 'DNF'])
})

void test('getMatchSkaters: our lines leave out goalies, AI goalies and our DNF lines', () => {
  const ours = sqlOf(q.ourLinesQuery(db, 41))
  assert.ok(ours.text.includes('"player_match_stats"."is_goalie" = $'))
  assert.ok(ours.text.includes('"p"."ai_goalie_side" is null'))
  assert.ok(ours.text.includes('"player_match_stats"."player_dnf" = $'))
  assert.ok(!ours.text.includes('skill_'))
  const theirs = sqlOf(q.opponentLinesQuery(db, 41))
  assert.ok(theirs.text.includes('"opponent_player_match_stats"."is_goalie" = $'))
  assert.deepEqual(theirs.params, [41, false])
})

void test('replaceGameScores: the delete is limited to one version and one game', () => {
  const { text, params } = sqlOf(q.deleteGameScoresQuery(db, 7, 41))
  assert.ok(text.startsWith('delete from "skill_game_scores"'))
  assert.ok(text.includes('"version_id" = $1'))
  assert.ok(text.includes('"match_id" = $2'))
  assert.deepEqual(params, [7, 41])
})

void test('replaceGameScores: the Overalls it deletes are one version, one title, this game and later ones', () => {
  const { text, params } = sqlOf(q.deleteLaterOverallsQuery(db, 7, 41))
  assert.ok(text.startsWith('delete from "skill_overalls"'))
  assert.ok(text.includes('"version_id" = $1'))
  // The Drizzle trap: both outer columns inside the subquery carry their table name.
  assert.ok(text.includes('"skill_overalls"."after_match_id" in ('))
  assert.ok(text.includes('"skill_overalls"."game_title_id" = lm.game_title_id'))
  assert.ok(text.includes('(lm.played_at, lm.id) >= (pivot.played_at, pivot.id)'))
  assert.ok(text.includes('lm.game_title_id = pivot.game_title_id'))
  assert.deepEqual(params, [7, 41])
})

void test('listGamesWithoutOverall: the correlated subqueries name the outer table', () => {
  const { text, params } = sqlOf(q.gamesWithoutOverallQuery(db, 7, 2))
  assert.ok(text.includes('sg.match_id = "matches"."id"'))
  assert.ok(text.includes('so.after_match_id = "matches"."id"'))
  assert.ok(text.includes('sg.version_id = $'))
  assert.ok(text.includes('so.version_id = $'))
  assert.ok(text.endsWith('order by "matches"."played_at" asc, "matches"."id" asc'))
  assert.ok(params.includes(7) && params.includes(2))
})

void test('replaceGameScores and insertOveralls refuse a number that is not finite, before any write', async () => {
  const row = {
    side: 'us' as const,
    playerId: 1,
    eaPlayerId: null,
    positionGroup: 'C' as const,
    offence: 0.1,
    defence: 0.2,
    possession: 0.3,
    ingredients: { goals: 1 },
    gameScore: 12,
  }
  // The db behind `db` is unreachable (port 1): a guard that ran after the first write would fail differently.
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(q.replaceGameScores(1, 1, [{ ...row, gameScore: bad }]), /not finite/)
    await assert.rejects(q.replaceGameScores(1, 1, [{ ...row, offence: bad }]), /not finite/)
    await assert.rejects(
      q.replaceGameScores(1, 1, [{ ...row, ingredients: { goals: bad } }]),
      /not finite/,
    )
    await assert.rejects(
      q.insertOveralls(1, 1, 1, [
        {
          playerId: 1,
          games: 25,
          main: { overall: bad, offence: 70, defence: 70, possession: 70 },
          rank: 1,
          positions: [],
        },
      ]),
      /not finite/,
    )
  }
})

// ─── Profiles (migration 0098; task skill-profiles) ─────────────────────────────

/** The where clause of a query, with the parameter numbers taken out. */
const whereOf = (text: string) =>
  text.slice(text.indexOf(' where '), text.lastIndexOf(' order by ')).replace(/\$\d+/g, '$')

void test('profileGamesQuery: the counted games with their steps and dates, all of the title', () => {
  const { text, params } = sqlOf(q.profileGamesQuery(db, 7, 2))
  assert.ok(text.includes('"skill_game_scores"."ingredients"'))
  assert.ok(text.includes('"matches"."played_at"'))
  // The same conditions as countedGamesQuery, without the "until this game" one.
  const until = '(select u.played_at, u.id from matches u where u.id = $)'
  const counted = whereOf(sqlOf(q.countedGamesQuery(db, 7, 2, 900)).text)
  assert.ok(counted.includes(until))
  const withoutUntil = counted.replace(
    /\("matches"\."played_at", "matches"\."id"\) <= \(select u\.played_at, u\.id from matches u where u\.id = \$\) and /,
    '',
  )
  assert.notEqual(withoutUntil, counted, 'the until condition was found and taken out')
  assert.equal(whereOf(text), withoutUntil)
  assert.ok(!text.includes('from matches u'))
  assert.ok(
    text.endsWith(
      'order by "matches"."played_at" asc, "matches"."id" asc, "skill_game_scores"."player_id" asc',
    ),
  )
  assert.deepEqual(params.slice(0, 2), [7, 'us'])
  assert.ok(params.includes(2) && !params.includes(900))
})

void test('replaceProfiles refuses a number that is not finite and writes nothing', async () => {
  const calls: string[] = []
  // A connection that records every use: a guard that ran after the first write would show here.
  const recorder: SkillDb = new Proxy({} as SkillDb, {
    get(_t, prop) {
      calls.push(String(prop))
      return () => {
        throw new Error(`used ${String(prop)}`)
      }
    },
  })
  const stat = { mine: 1, average: 1 }
  const stats = Object.fromEntries(
    [
      'eaOffence',
      'goals',
      'assists',
      'shots',
      'eaDefence',
      'takeaways',
      'interceptions',
      'blockedShots',
      'passesCompleted',
      'passPct',
      'giveawaysPerPuckMinute',
    ].map((k) => [k, stat]),
  ) as Parameters<typeof q.replaceProfiles>[3][number]['detail']['stats']
  const profile = (overall: number, mine: number) => ({
    playerId: 1,
    games: 25,
    detail: {
      overall: { overall, offence: 70, defence: 70, possession: 70 },
      rank: 1,
      rankedPlayers: 1,
      positions: [{ position: 'W' as const, games: 25, overall: 71 }],
      stats: { ...stats, goals: { mine, average: 1 } },
      points: null,
      form: null,
      arrowFrom: null,
    },
  })
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY]) {
    await assert.rejects(
      q.replaceProfiles(1, 2, 3, [profile(80, 1), profile(bad, 1)], recorder),
      /not finite.*overall\.overall/,
    )
    await assert.rejects(
      q.replaceProfiles(1, 2, 3, [profile(80, bad)], recorder),
      /not finite.*stats\.goals\.mine/,
    )
  }
  await assert.rejects(
    q.replaceProfiles(1, 2, 3, [{ ...profile(80, 1), games: Number.NaN }], recorder),
    /not finite/,
  )
  assert.deepEqual(calls, [], 'nothing touched the connection')
})

void test('getTitleProfiles: one version and one title, with the table names on the columns', () => {
  const { text, params } = sqlOf(q.titleProfilesQuery(db, 7, 2))
  assert.ok(text.includes('from "skill_profiles"'))
  assert.ok(text.includes('"skill_profiles"."version_id" = $1'))
  assert.ok(text.includes('"skill_profiles"."game_title_id" = $2'))
  assert.ok(text.includes('"players"."gamertag"'))
  assert.ok(text.includes('"players"."id" = "skill_profiles"."player_id"'))
  assert.deepEqual(params, [7, 2])
})

void test('countProfiles: one version and one title', () => {
  const { text, params } = sqlOf(q.countProfilesQuery(db, 7, 2))
  assert.ok(text.includes('from "skill_profiles"'))
  assert.ok(text.includes('"skill_profiles"."version_id" = $1'))
  assert.ok(text.includes('"skill_profiles"."game_title_id" = $2'))
  assert.deepEqual(params, [7, 2])
})
