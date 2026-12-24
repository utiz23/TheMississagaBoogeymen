/**
 * Run: node --test apps/web/src/lib/match-recap.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyLoadoutOverrides,
  buildAllTeamScores,
  buildBoxScore,
  buildClassName,
  buildClassToArchetype,
  buildLineupFromStats,
  buildPossessionEdge,
  describeDtwWeights,
  DTW_FULL_WEIGHTS,
  DTW_WEIGHT_SETS,
  lineupsForMatch,
  scoreRowNames,
  starsForMatch,
  wentToOvertime,
} from './match-recap.ts'

void test('hyphenated build names stay whole; only a spaced " - " marks a reference player', () => {
  assert.equal(buildClassToArchetype('Two-Way Forward'), 'two-way-fwd')
  assert.equal(buildClassToArchetype('Two-Way Defenseman'), 'two-way-d')
  assert.equal(buildClassToArchetype('Cole Caufield - Sniper'), 'sniper')
  assert.equal(buildClassToArchetype('Connor Mcdavid - Playmaker'), 'playmaker')
  assert.equal(buildClassToArchetype('Puck Moving Defenseman'), 'puckmover')
  assert.equal(buildClassToArchetype('Unknown Build'), null)
  assert.equal(buildClassToArchetype(null), null)
})

void test('the sheet short-code form maps by its code: "Connor McDavid-PLY", "Quinn Hughes -PMD"', () => {
  assert.equal(buildClassToArchetype('Connor McDavid-PLY'), 'playmaker')
  assert.equal(buildClassToArchetype('TageThompson-PWF'), 'power-forward')
  assert.equal(buildClassToArchetype('Quinn Hughes -PMD'), 'puckmover')
  assert.equal(buildClassToArchetype('Quinn Hughes - PMD'), 'puckmover')
  assert.equal(buildClassToArchetype('Lady Liberty-GRN'), 'grinder')
  assert.equal(buildClassToArchetype('Grizzer-EFD'), 'enforcer-d')
  // Not an archetype code (goalie, unknown) or not a code at all.
  assert.equal(buildClassToArchetype('Connor Hellebuyck-BUT'), null)
  assert.equal(buildClassToArchetype('Wheels-DNG'), null)
  assert.equal(buildClassToArchetype('DUB-C_21'), null)
})

void test('OCR spacing slips and the enforcer builds still map', () => {
  assert.equal(buildClassToArchetype('Two-WayDefenseman'), 'two-way-d')
  assert.equal(buildClassToArchetype('Two-WayForward'), 'two-way-fwd')
  assert.equal(buildClassToArchetype('Enforcer'), 'enforcer')
  assert.equal(buildClassToArchetype('Enforcer Defenseman'), 'enforcer-d')
})

void test('buildClassName gives the plain build name for any recognised form', () => {
  assert.equal(buildClassName('Connor McDavid-PLY'), 'Playmaker')
  assert.equal(buildClassName('Two-WayDefenseman'), 'Two-Way Defenseman')
  assert.equal(buildClassName('Cole Caufield - Sniper'), 'Sniper')
  assert.equal(buildClassName('Wheels-DNG'), null)
  assert.equal(buildClassName(null), null)
})

const edgeMatch = {
  shotsFor: 10,
  shotsAgainst: 10,
  hitsFor: 5,
  hitsAgainst: 5,
  faceoffPct: null,
  timeOnAttack: null,
  timeOnAttackAgainst: null,
} as unknown as Parameters<typeof buildPossessionEdge>[0]

void test("possession edge: team shots are EA's; OCR shots no longer override them (2026-10-26)", () => {
  const edge = buildPossessionEdge(edgeMatch)
  assert.deepEqual(edge?.inputs.shots, { us: 10, them: 10 })
  assert.equal(edge?.bgmRaw, 50)
})

// ─── Deserve-to-Win weight sets (70 / 25 / 5 / 0 since 2026-12-06) ────────────
//
// One game, four levels of data: BGM out-shoots 30-20, has 500 s of attack time
// against 400 s, wins 40% of the faceoffs and is out-hit 10-25.

type EdgeMatch = Parameters<typeof buildPossessionEdge>[0]
const dtwMatch = (over: Record<string, unknown>): EdgeMatch =>
  ({
    shotsFor: 30,
    shotsAgainst: 20,
    hitsFor: 10,
    hitsAgainst: 25,
    faceoffPct: '40.00',
    timeOnAttack: 500,
    timeOnAttackAgainst: 400,
    ...over,
  }) as unknown as EdgeMatch

/** The edge for the game above with some fields replaced; fails when hidden. */
function dtwEdge(over: Record<string, unknown> = {}) {
  const edge = buildPossessionEdge(dtwMatch(over))
  assert.ok(edge !== null)
  return edge
}

void test('DtW full set: shots 0.70, time on attack 0.25, faceoffs 0.05, hits 0', () => {
  const edge = dtwEdge()
  assert.deepEqual(edge.weights, { shots: 0.7, toa: 0.25, faceoff: 0.05, hits: 0 })
  // 0.6 × 70 + (500 / 900) × 25 + 0.4 × 5 = 42 + 13.89 + 2 = 57.89 (was 51.5).
  assert.equal(edge.bgmRaw, 57.9)
  assert.equal(edge.oppRaw, 42.1)
  assert.equal(edge.bgmShare, 58)
  assert.equal(edge.oppShare, 42)
})

void test('DtW with no faceoff %: shots 0.75, time on attack 0.25', () => {
  const edge = dtwEdge({ faceoffPct: null })
  assert.deepEqual(edge.weights, { shots: 0.75, toa: 0.25, faceoff: 0, hits: 0 })
  // 0.6 × 75 + (500 / 900) × 25 = 45 + 13.89 = 58.89 (was 53.7).
  assert.equal(edge.bgmRaw, 58.9)
})

void test('DtW with no time on attack for both sides: shots 0.95, faceoffs 0.05', () => {
  const edge = dtwEdge({ timeOnAttack: null, timeOnAttackAgainst: null })
  assert.deepEqual(edge.weights, { shots: 0.95, toa: 0, faceoff: 0.05, hits: 0 })
  // 0.6 × 95 + 0.4 × 5 = 57 + 2 = 59 (was 49.3).
  assert.equal(edge.bgmRaw, 59)

  // Time on attack for one side only, or 0 for both, is the same as none.
  for (const over of [
    { timeOnAttackAgainst: null },
    { timeOnAttack: null },
    { timeOnAttack: 0, timeOnAttackAgainst: 0 },
  ]) {
    const partial = dtwEdge(over)
    assert.deepEqual(partial.weights, { shots: 0.95, toa: 0, faceoff: 0.05, hits: 0 })
    assert.equal(partial.bgmRaw, 59)
  }
})

void test('DtW with neither: shots only', () => {
  const edge = dtwEdge({ faceoffPct: null, timeOnAttack: null, timeOnAttackAgainst: null })
  assert.deepEqual(edge.weights, { shots: 1, toa: 0, faceoff: 0, hits: 0 })
  // The shot share: 30 of 50 (was 50.6).
  assert.equal(edge.bgmRaw, 60)
})

void test('DtW: hits have weight 0 in every set and never move the score', () => {
  const dataLevels = [
    {},
    { faceoffPct: null },
    { timeOnAttack: null, timeOnAttackAgainst: null },
    { faceoffPct: null, timeOnAttack: null, timeOnAttackAgainst: null },
  ]
  for (const level of dataLevels) {
    const outHit = dtwEdge({ ...level, hitsFor: 0, hitsAgainst: 40 })
    const outHitting = dtwEdge({ ...level, hitsFor: 40, hitsAgainst: 0 })
    const noHits = dtwEdge({ ...level, hitsFor: 0, hitsAgainst: 0 })
    assert.equal(outHit.weights.hits, 0)
    assert.equal(outHit.bgmRaw, outHitting.bgmRaw)
    assert.equal(outHit.bgmRaw, noHits.bgmRaw)
  }
  // The counts are still passed on for any view that shows them.
  assert.deepEqual(dtwEdge().inputs.hits, { us: 10, them: 25 })
})

void test('DtW: every weight set sums to 1; the full set is 70 / 25 / 5 / 0', () => {
  for (const set of Object.values(DTW_WEIGHT_SETS)) {
    assert.equal(Math.round((set.shots + set.toa + set.faceoff + set.hits) * 1000), 1000)
    assert.equal(set.hits, 0)
  }
  assert.deepEqual(DTW_FULL_WEIGHTS, { shots: 0.7, toa: 0.25, faceoff: 0.05, hits: 0 })
})

void test('DtW is hidden (null) when the game has no shots, whatever else it has', () => {
  assert.equal(buildPossessionEdge(dtwMatch({ shotsFor: 0, shotsAgainst: 0 })), null)
  assert.equal(
    buildPossessionEdge(
      dtwMatch({
        shotsFor: 0,
        shotsAgainst: 0,
        hitsFor: 0,
        hitsAgainst: 0,
        faceoffPct: null,
        timeOnAttack: null,
        timeOnAttackAgainst: null,
      }),
    ),
    null,
  )
  // One shot by either side is enough.
  assert.equal(dtwEdge({ shotsFor: 0, shotsAgainst: 1 }).bgmRaw, 15.9)
})

void test('describeDtwWeights lists only the inputs that count (weight > 0)', () => {
  assert.equal(
    describeDtwWeights(DTW_WEIGHT_SETS.full),
    'shots 70%, time on attack 25%, faceoffs 5%',
  )
  assert.equal(describeDtwWeights(DTW_WEIGHT_SETS.noFaceoff), 'shots 75%, time on attack 25%')
  assert.equal(describeDtwWeights(DTW_WEIGHT_SETS.noToa), 'shots 95%, faceoffs 5%')
  assert.equal(describeDtwWeights(DTW_WEIGHT_SETS.shotsOnly), 'shots 100%')
  for (const set of Object.values(DTW_WEIGHT_SETS)) {
    assert.ok(!describeDtwWeights(set).includes('hits'))
  }
})

void test('starsForMatch: no players, no stars', () => {
  assert.deepEqual(
    starsForMatch({ result: 'WIN', scoreFor: 1, scoreAgainst: 0 }, [], [], {
      bgm: [],
      opponent: [],
    }),
    [],
  )
})

void test('lineupsForMatch: no OCR rows ⇒ box-score lineup', () => {
  const r = lineupsForMatch({ playedAt: new Date(0), gameMode: '6s' }, [], [], {
    bgm: [],
    opponent: [],
  })
  assert.equal(r.variant, 'boxScore')
  assert.deepEqual(r.bgm, [])
})

void test("box score: Shots are EA's even with reviewed OCR period rows (EA over OCR, 2026-10-26)", () => {
  const summary = {
    source: 'ocr',
    periodNumber: 1,
    shotsReviewStatus: 'reviewed',
    shotsFor: 29,
    shotsAgainst: 16,
  } as unknown as NonNullable<Parameters<typeof buildBoxScore>[3]>[number]
  const groups = buildBoxScore(
    { ...edgeMatch, scoreFor: 2, scoreAgainst: 1 } as unknown as Parameters<
      typeof buildBoxScore
    >[0],
    [],
    [],
    [summary],
  )
  const shots = groups.flatMap((g) => g.rows).find((r) => r.label === 'Shots')
  assert.deepEqual([shots?.us, shots?.them], ['10', '10'])
  assert.equal(groups.find((g) => g.title === 'Offense')?.footnote, undefined)
})

void test('buildBoxScore: Save % is saves / shots against in hockey style, not clamped to 1.000', () => {
  const skaterZeros = {
    assists: 0,
    shotAttempts: 0,
    deflections: 0,
    passAttempts: 0,
    passCompletions: 0,
    possession: 0,
    blockedShots: 0,
    takeaways: 0,
    giveaways: 0,
    interceptions: 0,
    shGoals: 0,
    faceoffWins: 0,
    faceoffLosses: 0,
  }
  type Args = Parameters<typeof buildBoxScore>
  const match = {
    scoreFor: 3,
    scoreAgainst: 2,
    shotsFor: 20,
    shotsAgainst: 24,
    hitsFor: 0,
    hitsAgainst: 0,
    ppGoals: null,
    ppOpportunities: null,
    ppGoalsAgainst: null,
    ppOpportunitiesAgainst: null,
    timeOnAttack: null,
    timeOnAttackAgainst: null,
    penaltyMinutes: 0,
    penaltyMinutesAgainst: 0,
  } as unknown as Args[0]
  const bgm = [
    { ...skaterZeros, saves: 22, goalsAgainst: 2, shotsAgainst: 24 },
  ] as unknown as Args[1]
  const opp = [
    { ...skaterZeros, saves: 17, goalsAgainst: 3, shotsAgainst: 20 },
  ] as unknown as Args[2]
  const goalie = buildBoxScore(match, bgm, opp).find((g) => g.title === 'Goalie')
  const savePct = goalie?.rows.find((r) => r.label === 'Save %')
  assert.deepEqual(savePct, { label: 'Save %', us: '.917', them: '.850' })
})

// ── Goalie score and star rule (operator, 2026-11-09: fix A + .900 minimum) ──

type ScoreArgs = Parameters<typeof buildAllTeamScores>
const zeroSkater = {
  gamertag: 'x',
  position: 'center',
  isGoalie: false,
  goals: 0,
  assists: 0,
  plusMinus: 0,
  shots: 0,
  hits: 0,
  interceptions: 0,
  blockedShots: 0,
  takeaways: 0,
  giveaways: 0,
  faceoffWins: 0,
  faceoffLosses: 0,
  penaltiesDrawn: 0,
  pim: 0,
  saves: null,
  goalsAgainst: null,
  shotsAgainst: null,
  despSaves: null,
  breakawaySaves: null,
  penSaves: null,
  pokechecks: null,
}
const skaterRow = (id: number, tag: string, over: Partial<typeof zeroSkater>) => ({
  ...zeroSkater,
  playerId: id,
  gamertag: tag,
  ...over,
})
const goalieRow = (id: number, tag: string, saves: number, shotsAgainst: number) => ({
  ...zeroSkater,
  playerId: id,
  gamertag: tag,
  position: 'goalie',
  isGoalie: true,
  saves,
  shotsAgainst,
  goalsAgainst: shotsAgainst - saves,
  despSaves: 0,
  breakawaySaves: 0,
  penSaves: 0,
  pokechecks: 0,
})
const winMatch = { result: 'WIN', scoreFor: 2, scoreAgainst: 1 } as ScoreArgs[0]
const scores = (bgm: unknown[]) =>
  buildAllTeamScores(winMatch, bgm as ScoreArgs[1], [] as unknown as ScoreArgs[2])
const svFactor = (bgm: unknown[], tag: string) =>
  scores(bgm)
    .find((e) => e.gamertag === tag)
    ?.breakdown.find((f) => f.label === 'SV%')

void test('goalie SV% weight grows with shots: × 15 from 15 shots, × 4 on 4 shots', () => {
  assert.equal(svFactor([goalieRow(1, 'G', 2, 4)], 'G')?.weight, 4)
  assert.equal(svFactor([goalieRow(1, 'G', 2, 4)], 'G')?.contribution, 2)
  assert.equal(svFactor([goalieRow(1, 'G', 23, 25)], 'G')?.weight, 15)
  assert.equal(svFactor([goalieRow(1, 'G', 15, 15)], 'G')?.weight, 15)
  // Old score for 2 of 4: 0.4 + 7.5 − 1.6 + 1 win = 7.3; new: 0.4 + 2 − 1.6 + 1 = 1.8.
  const g = scores([goalieRow(1, 'G', 2, 4)])[0]
  assert.ok(g && Math.abs(g.score - 1.8) < 1e-9)
})

void test('a goalie under .900 is never a star; the stars lead, the rest follow by score', () => {
  const bgm = [
    goalieRow(1, 'LOWSV', 7, 8), // .875 on 8 shots: scores 1.4 + 7 − 0.8 + 1 = 8.6, not eligible
    skaterRow(2, 'A', { goals: 1 }),
    skaterRow(3, 'B', { assists: 1 }),
    skaterRow(4, 'C', { shots: 2 }),
  ]
  const ranked = scores(bgm)
  assert.deepEqual(
    ranked.slice(0, 3).map((e) => e.gamertag),
    ['A', 'B', 'C'],
  )
  assert.equal(ranked[3]?.gamertag, 'LOWSV')
  // The goalie outscores C, so the rest is not simply "lowest score last" for stars.
  assert.ok((ranked[3]?.score ?? 0) > (ranked[2]?.score ?? 0))
})

void test('a goalie at .900 or better with a real workload can be the first star', () => {
  const ranked = scores([goalieRow(1, 'WALL', 28, 29), skaterRow(2, 'A', { goals: 1 })])
  assert.equal(ranked[0]?.gamertag, 'WALL')
})

void test('a goalie with no shots against is never a star', () => {
  const ranked = scores([goalieRow(1, 'IDLE', 0, 0), skaterRow(2, 'A', {})])
  assert.notEqual(ranked[0]?.gamertag, 'IDLE')
})

void test('inline stats carry the STORED goals against, not shots against minus saves', () => {
  // An AI goalie's saves are derived, so the stored value can differ from SA − SV.
  const derived = { ...goalieRow(1, 'AI', 27, 29), goalsAgainst: 3 }
  const ranked = scores([derived, skaterRow(2, 'A', { goals: 1 })])
  assert.equal(ranked.find((e) => e.gamertag === 'AI')?.stats.goalsAgainst, 3)
  // A skater's row has no goalie numbers.
  assert.equal(ranked.find((e) => e.gamertag === 'A')?.stats.goalsAgainst, null)
})

// ── Game sheet builds: this game's loadout only, never the profile archetype ──
// (operator, 2026-12-05: the profile pill was read as the build used in the game)

type LineupArg = Parameters<typeof applyLoadoutOverrides>[1][number]
const loadoutRow = (over: Partial<LineupArg>): LineupArg =>
  ({
    gamertagSnapshot: null,
    playerNumber: null,
    position: null,
    buildClass: null,
    buildClassCanonical: null,
    player: null,
    ...over,
  }) as LineupArg
const profileRow = {
  playerId: 7,
  gamertag: 'Silky',
  position: 'center',
  jerseyNumber: 85,
  archetype: 'sniper' as const,
}

void test('applyLoadoutOverrides: a game with no loadout rows gives no archetype; jersey and position stay', () => {
  const [out] = applyLoadoutOverrides([profileRow], [])
  assert.equal(out?.archetype, null)
  assert.equal(out?.jerseyNumber, 85)
  assert.equal(out?.position, 'center')
  // The input row is not changed.
  assert.equal(profileRow.archetype, 'sniper')
})

void test("applyLoadoutOverrides: the archetype is this game's loadout build, not the profile one", () => {
  const lineup = [
    loadoutRow({
      player: { id: 7, gamertag: 'Silky' },
      position: 'LW',
      playerNumber: 19,
      buildClassCanonical: 'Connor McDavid - Playmaker',
    }),
  ]
  const [out] = applyLoadoutOverrides([profileRow], lineup)
  assert.equal(out?.archetype, 'playmaker')
  assert.equal(out?.jerseyNumber, 19)
  assert.equal(out?.position, 'leftWing')
})

void test('applyLoadoutOverrides: a loadout row with no readable build gives no archetype', () => {
  const lineup = [loadoutRow({ player: { id: 7, gamertag: 'Silky' } })]
  const [out] = applyLoadoutOverrides([profileRow], lineup)
  assert.equal(out?.archetype, null)
  // Jersey still falls back to the profile number.
  assert.equal(out?.jerseyNumber, 85)
})

void test('applyLoadoutOverrides: a player with no loadout row in a game that has loadouts gets no archetype', () => {
  const lineup = [loadoutRow({ gamertagSnapshot: 'SomeoneElse', buildClassCanonical: 'Sniper' })]
  const [out] = applyLoadoutOverrides([profileRow], lineup)
  assert.equal(out?.archetype, null)
  assert.equal(out?.jerseyNumber, 85)
})

void test('starsForMatch: a star carries no archetype when the game has no loadout data', () => {
  const bgm = [{ ...skaterRow(7, 'Silky', { goals: 2 }), jerseyNumber: 85, archetype: 'sniper' }]
  type StarArgs = Parameters<typeof starsForMatch>
  const stars = starsForMatch(winMatch, bgm as unknown as StarArgs[1], [], {
    bgm: [],
    opponent: [],
  })
  assert.equal(stars[0]?.gamertag, 'Silky')
  assert.equal(stars[0]?.archetype, null)
  assert.equal(stars[0]?.jerseyNumber, 85)
})

void test('buildLineupFromStats: box-score rows carry no build; jersey and position stay', () => {
  const rows = buildLineupFromStats([{ ...profileRow, isGoalie: false }], 'bgm', new Date(0), '6s')
  assert.equal(rows.length, 1)
  assert.equal(rows[0]?.buildClass, null)
  assert.equal(rows[0]?.buildClassCanonical, null)
  assert.equal(rows[0]?.playerNumber, 85)
  assert.equal(rows[0]?.position, 'C')
})

void test('lineupsForMatch: the box-score lineup shows no build from the profile archetype', () => {
  type LineupArgs = Parameters<typeof lineupsForMatch>
  const bgm = [{ ...skaterRow(7, 'Silky', {}), jerseyNumber: 85, archetype: 'sniper' }]
  const r = lineupsForMatch(
    { playedAt: new Date(0), gameMode: '6s' },
    bgm as unknown as LineupArgs[1],
    [],
    { bgm: [], opponent: [] },
  )
  assert.equal(r.variant, 'boxScore')
  assert.equal(r.bgm[0]?.playerNumber, 85)
  assert.equal(r.bgm[0]?.buildClassCanonical, null)
})

void test('scoreRowNames lists only rows whose name differs from the gamertag, keyed by performerKey', () => {
  const base = {
    eaPlayerId: null,
    position: null,
    isGoalie: false,
    score: 0,
    statLine: '',
    breakdown: [],
    jerseyNumber: null,
    archetype: null,
  }
  const entries = [
    { ...base, side: 'bgm', playerId: 2, gamertag: 'MrHomiecide' },
    { ...base, side: 'bgm', playerId: 9, gamertag: 'GuestOne' },
    { ...base, side: 'opp', playerId: null, eaPlayerId: '55', gamertag: 'Rival' },
  ] as unknown as Parameters<typeof scoreRowNames>[0]
  const names = scoreRowNames(entries, (e) => (e.playerId === 2 ? 'Z Wang' : e.gamertag))
  assert.deepEqual(names, { 'bgm:2': 'Z Wang' })
})

// ─── Overtime derivation ──────────────────────────────────────────────────────

const overtimeFor = (
  result: 'WIN' | 'LOSS' | 'OTL' | 'DNF',
  scoreFor: number,
  scoreAgainst: number,
  toi: (number | null)[],
) => wentToOvertime({ result, scoreFor, scoreAgainst }, [], toi)

void test('a two-or-more-goal game is never overtime, even with TOI over 3600 (match 3550)', () => {
  // EA reported a regulation win code and 3829 seconds for an 11-0 game.
  assert.equal(overtimeFor('WIN', 11, 0, [3051, 3829, 3829, 3829, 2930, 3829, 3799]), false)
  const playedOtRow = {
    periodNumber: 4,
    goalsFor: 0,
    goalsAgainst: 0,
    shotsFor: 2,
    shotsAgainst: 0,
    faceoffsFor: 1,
    faceoffsAgainst: 0,
  }
  assert.equal(
    wentToOvertime({ result: 'WIN', scoreFor: 3, scoreAgainst: 1 }, [playedOtRow], [3600]),
    false,
  )
})

void test('a regulation LOSS is never overtime: an overtime loss is OTL (match 3538)', () => {
  assert.equal(overtimeFor('LOSS', 1, 2, [3468, 3486, 3373, 3603, 3446]), false)
})

void test('real overtime games are still flagged', () => {
  assert.equal(overtimeFor('OTL', 2, 3, [3648]), true)
  assert.equal(overtimeFor('OTL', 2, 3, []), true)
  assert.equal(overtimeFor('WIN', 3, 2, [3665, null]), true)
  assert.equal(overtimeFor('WIN', 3, 2, [3600, null]), false)
  const otGoal = {
    periodNumber: 4,
    goalsFor: 1,
    goalsAgainst: 0,
    shotsFor: 1,
    shotsAgainst: 0,
    faceoffsFor: 1,
    faceoffsAgainst: 0,
  }
  assert.equal(wentToOvertime({ result: 'WIN', scoreFor: 3, scoreAgainst: 2 }, [otGoal], []), true)
})
