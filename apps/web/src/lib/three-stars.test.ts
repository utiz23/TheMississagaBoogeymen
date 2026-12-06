/**
 * Run: node --test apps/web/src/lib/three-stars.test.ts
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import type { CardRosterRow, CardSummaryInput } from '../components/cards/card-adapters.ts'
import type { TopPerformerWithDelta } from './match-recap.ts'
import {
  NO_STAR_CARD_DATA,
  buildStarViews,
  cardPositionKey,
  podiumOrder,
  starDisplayName,
  statItems,
  type StarCardData,
  type StarView,
} from './three-stars.ts'

// ─── Fixtures ─────────────────────────────────────────────────────────────────

const skaterStats: TopPerformerWithDelta['stats'] = {
  goals: 2,
  assists: 1,
  plusMinus: 3,
  shots: 5,
  hits: 4,
  faceoffPct: 61.5,
  toiSeconds: 1294,
  saves: null,
  shotsAgainst: null,
  goalsAgainst: null,
}

const goalieStats: TopPerformerWithDelta['stats'] = {
  goals: 0,
  assists: 0,
  plusMinus: 0,
  shots: 0,
  hits: 0,
  faceoffPct: null,
  toiSeconds: 3600,
  saves: 27,
  shotsAgainst: 29,
  // Not SA − SV on purpose: the stored value must win.
  goalsAgainst: 3,
}

function performer(over: Partial<TopPerformerWithDelta>): TopPerformerWithDelta {
  return {
    side: 'bgm',
    playerId: 1,
    eaPlayerId: null,
    gamertag: 'silkyjoker85',
    position: 'center',
    isGoalie: false,
    statLine: '2 G · 1 A · +3',
    score: 12.34,
    breakdown: [],
    stats: skaterStats,
    jerseyNumber: 10,
    archetype: null,
    vsSeasonAvg: null,
    ...over,
  }
}

function rosterRow(over: Partial<CardRosterRow>): CardRosterRow {
  return {
    playerId: 1,
    gamertag: 'silkyjoker85',
    playerName: null,
    jerseyNumber: 10,
    position: 'center',
    favoritePosition: 'center',
    preferredPosition: null,
    skaterWins: 0,
    skaterLosses: 0,
    skaterOtl: 0,
    goalieWins: null,
    goalieLosses: null,
    goalieOtl: null,
    skaterGp: 0,
    goalieGp: 0,
    goals: 0,
    assists: 0,
    points: 0,
    savePct: null,
    gaa: null,
    nationality: null,
    clientPlatform: null,
    ...over,
  }
}

const MEMBER = 3 // a team member with a profile name
const NO_NAME_MEMBER = 4 // a team member with no profile name
const AI_GOALIE = 229 // on the roster and with a card, but not in memberIds
const GUEST = 77 // a player record on our side, not a member, not on the roster

const memberCard: CardSummaryInput = {
  tier: 3,
  level: 7,
  theme: 'home',
  bestBadge: { familyId: 'p6g', level: 2 },
}
const aiGoalieCard: CardSummaryInput = { tier: 2, level: 5, theme: 'home', bestBadge: null }

const data: StarCardData = {
  memberIds: new Set([MEMBER, NO_NAME_MEMBER]),
  rosterById: new Map([
    [
      MEMBER,
      rosterRow({
        playerId: MEMBER,
        gamertag: 'Stick Menace',
        playerName: 'Igor Orlov',
        jerseyNumber: 28,
        nationality: 'US',
        clientPlatform: 'xbox',
      }),
    ],
    [NO_NAME_MEMBER, rosterRow({ playerId: NO_NAME_MEMBER, gamertag: 'HenryTheBobJr' })],
    [
      AI_GOALIE,
      rosterRow({
        playerId: AI_GOALIE,
        gamertag: 'Matteo Lehmann',
        playerName: 'Matteo Lehmann',
        jerseyNumber: 31,
        nationality: 'DE',
        clientPlatform: 'ps5',
      }),
    ],
  ]),
  cardProgress: new Map([
    [MEMBER, memberCard],
    [AI_GOALIE, aiGoalieCard],
  ]),
}

const member = performer({ playerId: MEMBER, gamertag: 'Stick Menace', jerseyNumber: 28 })
const aiGoalie = performer({
  playerId: AI_GOALIE,
  gamertag: 'Matteo Lehmann',
  position: 'goalie',
  isGoalie: true,
  stats: goalieStats,
  jerseyNumber: 31,
})
const guest = performer({ playerId: GUEST, gamertag: 'Bill_Hicks4_Life', jerseyNumber: null })
const opponent = performer({
  side: 'opp',
  playerId: null,
  eaPlayerId: '1005',
  gamertag: 'xX_Sniper_Xx99',
  position: 'rightWing',
  jerseyNumber: null,
})

/** The star at one place of the list (0 = first star); fails when there is none. */
function starAt(stars: StarView[], index = 0): StarView {
  const star = stars.at(index)
  assert.ok(star, `no star at index ${index.toString()}`)
  return star
}

const WIN = { result: 'WIN' } as const
const LOSS = { result: 'LOSS' } as const
const DNF = { result: 'DNF' } as const

// ─── Podium order ─────────────────────────────────────────────────────────────

void test('podium order is 2nd, 1st, 3rd, left to right', () => {
  const stars = buildStarViews(WIN, [member, opponent, guest], 'OPP', data)
  assert.deepEqual(
    stars.map((s) => s.rank),
    [1, 2, 3],
  )
  assert.deepEqual(
    podiumOrder(stars).map((s) => s.rank),
    [2, 1, 3],
  )
  // The panels stay in rank order; each one knows its podium column.
  const columns = podiumOrder(stars)
  assert.deepEqual(
    stars.map((s) => columns.indexOf(s)),
    [1, 0, 2],
  )
})

void test('podium order with fewer stars leaves the missing ones out', () => {
  const ranks = (list: { rank: 1 | 2 | 3 }[]) => podiumOrder(list).map((s) => s.rank)
  assert.deepEqual(ranks([{ rank: 1 }, { rank: 2 }]), [2, 1])
  assert.deepEqual(ranks([{ rank: 1 }]), [1])
  assert.deepEqual(ranks([]), [])
})

// ─── How many stars ───────────────────────────────────────────────────────────

void test('fewer than three stars: the module shows the ones there are', () => {
  const two = buildStarViews(LOSS, [opponent, member], 'OPP', data)
  assert.deepEqual(
    two.map((s) => [s.rank, s.performer.gamertag]),
    [
      [1, 'xX_Sniper_Xx99'],
      [2, 'Stick Menace'],
    ],
  )
  assert.equal(buildStarViews(WIN, [member], 'OPP', data).length, 1)
  assert.deepEqual(buildStarViews(WIN, [], 'OPP', data), [])
})

void test('never more than three stars', () => {
  const stars = buildStarViews(WIN, [member, opponent, guest, aiGoalie], 'OPP', data)
  assert.equal(stars.length, 3)
  assert.equal(starAt(stars, 2).performer.gamertag, 'Bill_Hicks4_Life')
})

void test('a DNF game has no stars, so it has no module', () => {
  assert.deepEqual(buildStarViews(DNF, [member, opponent, guest], 'OPP', data), [])
})

// ─── Name ─────────────────────────────────────────────────────────────────────

void test('name rule: display alias on our side, full gamertag for an opponent', () => {
  // Profile name with a space: the last word.
  assert.equal(starDisplayName('bgm', 'Igor Orlov', 'Stick Menace'), 'Orlov')
  // One-word profile name: as it is.
  assert.equal(starDisplayName('bgm', 'Silky', 'silkyjoker85'), 'Silky')
  // No profile name: from the gamertag (digits at the end cut, first chunk).
  assert.equal(starDisplayName('bgm', null, 'silkyjoker85'), 'silkyjoker')
  assert.equal(starDisplayName('bgm', null, 'HenryTheBobJr'), 'HenryTheBobJr')
  assert.equal(starDisplayName('bgm', '  ', 'HenryTheBobJr'), 'HenryTheBobJr')
  // An opponent keeps the full gamertag, also when a name is passed by mistake.
  assert.equal(starDisplayName('opp', null, 'xX_Sniper_Xx99'), 'xX_Sniper_Xx99')
  assert.equal(starDisplayName('opp', 'Igor Orlov', 'xX_Sniper_Xx99'), 'xX_Sniper_Xx99')
})

void test('the card and the panel show the same name, for every kind of star', () => {
  const noNameMember = performer({ playerId: NO_NAME_MEMBER, gamertag: 'HenryTheBobJr' })
  const cases: [TopPerformerWithDelta, string][] = [
    [member, 'Orlov'],
    [noNameMember, 'HenryTheBobJr'],
    [aiGoalie, 'Lehmann'],
    [guest, 'Bill'],
    [opponent, 'xX_Sniper_Xx99'],
  ]
  for (const [p, expected] of cases) {
    const star = starAt(buildStarViews(WIN, [p], 'OPP', data))
    assert.equal(star.name, expected)
    assert.equal(star.card.name, star.name)
  }
})

void test('with no card data every name comes from the gamertag', () => {
  const star = starAt(buildStarViews(WIN, [member], 'OPP', NO_STAR_CARD_DATA))
  // displayAlias('Stick Menace') with no profile name: the first chunk.
  assert.equal(star.name, 'Stick')
  assert.equal(star.card.name, 'Stick')
})

// ─── Member card or plain card ────────────────────────────────────────────────

void test('a team member gets his own card: theme, tier, badge, flag and platform', () => {
  const star = starAt(buildStarViews(WIN, [member], 'OPP', data))
  assert.equal(star.cardKind, 'member')
  assert.equal(star.isBgm, true)
  assert.equal(star.teamLabel, 'BGM')
  const c = star.card
  assert.equal(c.playerId, MEMBER)
  assert.equal(c.theme, 'home')
  assert.equal(c.tier, 3)
  assert.equal(c.level, 7)
  assert.deepEqual(c.badge, { familyId: 'p6g', level: 2 })
  assert.equal(c.nationality, 'US')
  assert.equal(c.platform, 'xbox')
  // This game's numbers, not the season's.
  assert.equal(c.jersey, '28')
  assert.equal(c.position, 'C')
  assert.equal(c.record, 'GS 12.34')
  assert.equal(c.winPct, '⭐ 1st')
  assert.deepEqual(c.stats, [
    { label: 'G', value: '2' },
    { label: 'A', value: '1' },
    { label: '+/-', value: '+3' },
    { label: 'PTS', value: '3' },
  ])
})

void test('a team member with no card yet still counts as a member (tier 1, Away)', () => {
  const noNameMember = performer({ playerId: NO_NAME_MEMBER, gamertag: 'HenryTheBobJr' })
  const star = starAt(buildStarViews(WIN, [noNameMember], 'OPP', data))
  assert.equal(star.cardKind, 'member')
  assert.equal(star.card.theme, 'away')
  assert.equal(star.card.tier, 1)
  assert.equal(star.card.badge, null)
})

void test('an AI goalie gets the plain card, though it has a roster row and a card', () => {
  const star = starAt(buildStarViews(WIN, [member, aiGoalie], 'OPP', data), 1)
  assert.equal(star.cardKind, 'plain')
  assert.equal(star.teamLabel, 'BGM')
  const c = star.card
  assert.equal(c.theme, 'away')
  assert.equal(c.tier, 1)
  assert.equal(c.level, 1)
  assert.equal(c.badge, null)
  assert.equal(c.nationality, null)
  assert.equal(c.platform, null)
  // Still its own record: the id (for the page link), number and goalie numbers.
  assert.equal(c.playerId, AI_GOALIE)
  assert.equal(c.jersey, '31')
  assert.equal(c.role, 'goalie')
  assert.equal(c.position, 'G')
  assert.equal(c.winPct, '⭐ 2nd')
  assert.deepEqual(c.stats, [
    { label: 'SV', value: '27' },
    { label: 'SV%', value: '.931' },
    { label: 'GA', value: '3' },
    { label: 'SA', value: '29' },
  ])
})

void test('a guest on our side gets the plain card', () => {
  const star = starAt(buildStarViews(WIN, [guest], 'OPP', data))
  assert.equal(star.cardKind, 'plain')
  assert.equal(star.isBgm, true)
  assert.equal(star.card.theme, 'away')
  assert.equal(star.card.tier, 1)
  assert.equal(star.card.badge, null)
  assert.equal(star.card.jersey, '##')
  assert.equal(star.card.playerId, GUEST)
})

void test('an opponent gets the plain card and the opponent team label', () => {
  // The opponent's row must never pick up one of our players' card data.
  const clash: StarCardData = {
    ...data,
    memberIds: new Set([...data.memberIds, -1]),
  }
  const star = starAt(buildStarViews(LOSS, [opponent], '4TH', clash))
  assert.equal(star.cardKind, 'plain')
  assert.equal(star.isBgm, false)
  assert.equal(star.teamLabel, '4TH')
  assert.equal(star.card.playerId, -1)
  assert.equal(star.card.theme, 'away')
  assert.equal(star.card.tier, 1)
  assert.equal(star.card.position, 'RW')
  assert.equal(star.card.winPct, '⭐ 1st')
})

void test('an opponent with a stray player id is still an opponent: plain card, full gamertag', () => {
  const stray = { ...opponent, playerId: MEMBER }
  const star = starAt(buildStarViews(LOSS, [stray], '4TH', data))
  assert.equal(star.cardKind, 'plain')
  assert.equal(star.name, 'xX_Sniper_Xx99')
  assert.equal(star.card.playerId, -1)
  assert.equal(star.card.theme, 'away')
})

void test('an unknown skater position leaves the card tag empty', () => {
  const star = starAt(buildStarViews(WIN, [performer({ position: null })], 'OPP', data))
  assert.equal(star.card.position, null)
  assert.equal(star.card.role, 'skater')
})

// ─── Card position ────────────────────────────────────────────────────────────

void test('card position: EA position to the card tag; a goalie is always G', () => {
  assert.equal(cardPositionKey('center', false), 'C')
  assert.equal(cardPositionKey('leftWing', false), 'LW')
  assert.equal(cardPositionKey('rightWing', false), 'RW')
  assert.equal(cardPositionKey('defenseMen', false), 'D')
  assert.equal(cardPositionKey('leftDefenseMen', false), 'LD')
  assert.equal(cardPositionKey('rightDefenseMen', false), 'RD')
  assert.equal(cardPositionKey(null, true), 'G')
  assert.equal(cardPositionKey('center', true), 'G')
  assert.equal(cardPositionKey(null, false), null)
  assert.equal(cardPositionKey('rover', false), null)
})

// ─── Stat line ────────────────────────────────────────────────────────────────

void test('skater stat line: G, A, +/−, SOG, FO% for a centre, TOI', () => {
  assert.deepEqual(statItems({ isGoalie: false, position: 'center', stats: skaterStats }), [
    { label: 'G', value: '2' },
    { label: 'A', value: '1' },
    { label: '+/−', value: '+3', tone: 'pos' },
    { label: 'SOG', value: '5', dim: true },
    { label: 'FO%', value: '62', dim: true },
    { label: 'TOI', value: '21:34', dim: true },
  ])
})

void test('skater stat line: Hits for a winger, and for a centre with no faceoffs', () => {
  const labels = (position: string, faceoffPct: number | null) =>
    statItems({ isGoalie: false, position, stats: { ...skaterStats, faceoffPct } }).map(
      (i) => i.label,
    )
  assert.deepEqual(labels('leftWing', 61.5), ['G', 'A', '+/−', 'SOG', 'Hits', 'TOI'])
  assert.deepEqual(labels('center', null), ['G', 'A', '+/−', 'SOG', 'Hits', 'TOI'])
})

void test('skater stat line: a minus is red, zero has no tone, no TOI is a dash', () => {
  const items = (plusMinus: number) =>
    statItems({
      isGoalie: false,
      position: 'leftWing',
      stats: { ...skaterStats, plusMinus, toiSeconds: null },
    })
  assert.deepEqual(items(-2)[2], { label: '+/−', value: '-2', tone: 'neg' })
  assert.deepEqual(items(0)[2], { label: '+/−', value: '0' })
  assert.equal(items(0)[5]?.value, '—')
})

void test('goalie stat line: SV, SA, SV% and the STORED goals against', () => {
  assert.deepEqual(statItems({ isGoalie: true, position: 'goalie', stats: goalieStats }), [
    { label: 'SV', value: '27' },
    { label: 'SA', value: '29' },
    { label: 'SV%', value: '.931' },
    // 29 − 27 is 2; the stored value is 3 and it is the one shown.
    { label: 'GA', value: '3' },
  ])
})

void test('goalie stat line: values the game did not record are dashes, never zero', () => {
  const stats = { ...goalieStats, saves: null, shotsAgainst: null, goalsAgainst: null }
  assert.deepEqual(
    statItems({ isGoalie: true, position: 'goalie', stats }).map((i) => i.value),
    ['—', '—', '—', '—'],
  )
  const noShots = { ...goalieStats, saves: 0, shotsAgainst: 0, goalsAgainst: 0 }
  assert.deepEqual(
    statItems({ isGoalie: true, position: 'goalie', stats: noShots }).map((i) => i.value),
    ['0', '0', '—', '0'],
  )
})
