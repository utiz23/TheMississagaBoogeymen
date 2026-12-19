import test from 'node:test'
import assert from 'node:assert/strict'
import type { DiscordGameResult, DiscordNightCard } from '@eanhl/db/discord'
import {
  NIGHT_FILENAME,
  buildGameResultPayload,
  buildNightPayload,
  buildUnlockPayload,
  escapeMarkdown,
  resultLabel,
} from './message.ts'

const SITE = 'https://boogeymen.app'
const r: DiscordGameResult = {
  matchId: 900,
  result: 'WIN',
  overtime: false,
  scoreFor: 4,
  scoreAgainst: 2,
  opponentName: 'XYZ Hockey Club',
  gameTitleName: 'NHL 26',
  gameMode: '6s',
  playedAt: '2026-10-10T03:42:00.000Z',
  stars: [
    {
      rank: 1,
      gamertag: 'x_Sniper_x',
      kind: 'member',
      playerId: 7,
      score: 8.4,
      statLine: '2G 1A +2',
      teamAbbrev: null,
    },
    {
      rank: 2,
      gamertag: 'OppGuy',
      kind: 'opponent',
      playerId: null,
      score: 6.1,
      statLine: '1G 1A',
      teamAbbrev: 'XYZ',
    },
    {
      rank: 3,
      gamertag: '@everyone',
      kind: 'guest',
      playerId: 50,
      score: 5.25,
      statLine: '1A 4 HITS',
      teamAbbrev: null,
    },
  ],
  lineupCardCount: 6,
}

void test('labels', () => {
  assert.equal(resultLabel('WIN', false), 'WIN')
  assert.equal(resultLabel('WIN', true), 'WIN (OT)')
  assert.equal(resultLabel('LOSS', false), 'LOSS')
  assert.equal(resultLabel('OTL', true), 'OT LOSS')
  assert.equal(resultLabel('DNF', false), 'DNF')
})

void test('escapeMarkdown neutralises Discord formatting', () => {
  assert.equal(escapeMarkdown('x_Sniper_x'), 'x\\_Sniper\\_x')
  assert.equal(escapeMarkdown('[BGM] *Ace*'), '\\[BGM\\] \\*Ace\\*')
})

void test('win post: colour, title link, timestamp, three star lines, image, nobody pinged', () => {
  const p = buildGameResultPayload(r, { siteUrl: SITE, hasImage: true })
  const e = p.embeds[0]!
  assert.deepEqual(p.allowed_mentions, { parse: [] })
  assert.equal(e.color, 0x10b981)
  assert.equal(e.url, `${SITE}/games/900`)
  assert.equal(e.title, 'BGM 4 – 2 XYZ Hockey Club · WIN')
  assert.match(e.description, /NHL 26 · 6s · <t:1791603720:f>/)
  assert.match(
    e.description,
    /⭐ \*\*1st\*\* · \[x\\_Sniper\\_x\]\(https:\/\/boogeymen\.app\/roster\/7\) · \*\*8\.40\*\* · 2G 1A \+2/,
  )
  assert.match(e.description, /⭐ \*\*2nd\*\* · OppGuy \(XYZ\) · \*\*6\.10\*\*/)
  assert.match(e.description, /⭐ \*\*3rd\*\* · @everyone · \*\*5\.25\*\*/)
  assert.ok(!e.description.includes('/roster/50'))
  assert.match(e.description, /\[Full box score →\]\(https:\/\/boogeymen\.app\/games\/900\)/)
  // The image goes under the box (a plain attachment), where Discord shows it larger.
  assert.equal(e.image, undefined)
  assert.deepEqual(p.attachments, [{ id: 0, filename: 'cards.png' }])
})

void test('no image ⇒ no image field, no attachments', () => {
  const p = buildGameResultPayload(r, { siteUrl: SITE, hasImage: false })
  assert.equal(p.embeds[0]!.image, undefined)
  assert.equal(p.attachments, undefined)
})

void test('loss / OT loss / OT win colours and titles', () => {
  assert.equal(
    buildGameResultPayload({ ...r, result: 'LOSS' }, { siteUrl: SITE, hasImage: false }).embeds[0]!
      .color,
    0xe84131,
  )
  assert.equal(
    buildGameResultPayload({ ...r, result: 'OTL' }, { siteUrl: SITE, hasImage: false }).embeds[0]!
      .color,
    0xf59e0b,
  )
  assert.match(
    buildGameResultPayload({ ...r, overtime: true }, { siteUrl: SITE, hasImage: false }).embeds[0]!
      .title,
    / · WIN \(OT\)$/,
  )
})

void test('DNF: grey, no stars, says it ended early', () => {
  const p = buildGameResultPayload(
    { ...r, result: 'DNF', stars: [], lineupCardCount: 0 },
    { siteUrl: SITE, hasImage: false },
  )
  const e = p.embeds[0]!
  assert.equal(e.color, 0x3a3839)
  assert.ok(!e.description.includes('⭐'))
  assert.match(e.description, /Game ended early/)
})

void test('missing game mode is omitted, not printed as null', () => {
  const p = buildGameResultPayload({ ...r, gameMode: null }, { siteUrl: SITE, hasImage: false })
  assert.match(p.embeds[0]!.description, /^NHL 26 · <t:/)
})

void test('unlock texts: bold linked capital name, no link preview, one line per kind, image under', () => {
  const u = (kind: 'card_level' | 'tier' | 'mythic', subject: string) =>
    buildUnlockPayload(
      {
        eventId: 1,
        playerId: 2,
        name: 'X_SNIPER_X',
        kind,
        subject,
        graphic: 'card',
        discordUserId: null,
      },
      { siteUrl: 'https://boogeymen.app', hasImage: true },
    )
  assert.equal(
    u('tier', 'ALL-STAR').content,
    '**[X\\_SNIPER\\_X](<https://boogeymen.app/roster/2>)** has unlocked the **ALL\\-STAR** card!',
  )
  assert.match(u('tier', 'STARTER').content, / has unlocked the \*\*STARTER\*\* card!$/)
  assert.match(u('mythic', 'INFERNO').content, / has unlocked the \*\*INFERNO\*\* card!$/)
  assert.match(u('card_level', '5').content, / has reached \*\*card level 5\*\*!$/)
  const p = u('card_level', '5')
  assert.deepEqual(p.allowed_mentions, { parse: [] })
  assert.deepEqual(p.attachments, [{ id: 0, filename: 'unlock.png' }])
  assert.equal('embeds' in p, false)
  assert.equal(
    buildUnlockPayload(
      {
        eventId: 1,
        playerId: 2,
        name: 'A',
        kind: 'tier',
        subject: 'STARTER',
        graphic: 'none',
        discordUserId: null,
      },
      { siteUrl: 'https://boogeymen.app', hasImage: false },
    ).attachments,
    undefined,
  )
})

void test('new-card unlocks ping exactly their player; nothing else pings', () => {
  const base = {
    eventId: 1,
    playerId: 2,
    name: 'SILKY',
    graphic: 'card' as const,
    discordUserId: '447213088828030998',
  }
  const tier = buildUnlockPayload(
    { ...base, kind: 'tier', subject: 'STARTER' },
    { siteUrl: 'https://boogeymen.app', hasImage: true },
  )
  assert.equal(
    tier.content,
    '**[SILKY](<https://boogeymen.app/roster/2>)** <@447213088828030998> has unlocked the **STARTER** card!',
  )
  assert.deepEqual(tier.allowed_mentions, { parse: [], users: ['447213088828030998'] })
  const mythic = buildUnlockPayload(
    { ...base, kind: 'mythic', subject: 'CYBER' },
    { siteUrl: 'https://boogeymen.app', hasImage: true },
  )
  assert.deepEqual(mythic.allowed_mentions, { parse: [], users: ['447213088828030998'] })
  const level = buildUnlockPayload(
    { ...base, kind: 'card_level', subject: '5' },
    { siteUrl: 'https://boogeymen.app', hasImage: true },
  )
  assert.deepEqual(level.allowed_mentions, { parse: [] })
  assert.doesNotMatch(level.content, /<@/)
  const none = buildUnlockPayload(
    { ...base, kind: 'tier', subject: 'STARTER', discordUserId: null },
    { siteUrl: 'https://boogeymen.app', hasImage: true },
  )
  assert.deepEqual(none.allowed_mentions, { parse: [] })
})

// ── Club Finals line (CF2) ───────────────────────────────────────────────────

const finals = {
  attempt: 3,
  round: 1,
  gameInRound: 5,
  roundWinsAfter: 4,
  roundLossesAfter: 1,
  attemptWinsAfter: 4,
  attemptLossesAfter: 1,
  isFinal: false,
  roundWon: true,
  eliminated: false,
  finalWon: false,
}

void test('Club Finals: the line is the first line of the post, only CF1 values, nothing else changes', () => {
  const plain = buildGameResultPayload(r, { siteUrl: SITE, hasImage: true })
  const withLine = buildGameResultPayload(r, { siteUrl: SITE, hasImage: true, clubFinals: finals })
  const e = withLine.embeds[0]!
  assert.equal(
    e.description.split('\n')[0],
    '**Club Finals** · Attempt 3 · Round 1 · Game 5 · Series 4–1 · **ROUND WON**',
  )
  // The rest of the post is the same: title, colour, box score link, image, nobody pinged.
  assert.equal(e.description.split('\n').slice(1).join('\n'), plain.embeds[0]!.description)
  assert.equal(e.title, plain.embeds[0]!.title)
  assert.equal(e.color, plain.embeds[0]!.color)
  assert.deepEqual(withLine.attachments, plain.attachments)
  assert.deepEqual(withLine.allowed_mentions, { parse: [] })
})

void test('Club Finals: null or absent state = the post as before', () => {
  const plain = buildGameResultPayload(r, { siteUrl: SITE, hasImage: false })
  assert.deepEqual(
    buildGameResultPayload(r, { siteUrl: SITE, hasImage: false, clubFinals: null }),
    plain,
  )
  assert.ok(!plain.embeds[0]!.description.includes('Club Finals'))
})

void test('Club Finals: an eliminating loss in the final names the run record', () => {
  const p = buildGameResultPayload(
    { ...r, result: 'OTL', overtime: true, scoreFor: 2, scoreAgainst: 3 },
    {
      siteUrl: SITE,
      hasImage: false,
      clubFinals: {
        ...finals,
        attempt: 1,
        round: 4,
        gameInRound: 5,
        roundWinsAfter: 1,
        roundLossesAfter: 4,
        attemptWinsAfter: 13,
        attemptLossesAfter: 9,
        isFinal: true,
        roundWon: false,
        eliminated: true,
      },
    },
  )
  assert.equal(
    p.embeds[0]!.description.split('\n')[0],
    '**Club Finals · THE FINAL** · Attempt 1 · Game 5 · Series 1–4 · **ELIMINATED** · run ends 13–9',
  )
})

// ── The night card message ──────────────────────────────────────────────────────────────────────

const night = (over: Partial<DiscordNightCard> = {}): DiscordNightCard => ({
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
  results: [],
  scorers: [],
  milestones: [],
  title: { name: 'NHL 27', record: { wins: 137, losses: 62, otl: 9 } },
  lastGameEndedAt: '2026-12-19T05:00:00.000Z',
  coversUntil: '2026-12-19T05:00:00.000Z',
  soFar: false,
  ...over,
})

void test('night payload: embed title, article link, games link, the card as a plain attachment', () => {
  const p = buildNightPayload(night(), {
    siteUrl: SITE,
    articleUrl: `${SITE}/news/2026-12-18-a-night`,
    hasImage: true,
  })
  assert.equal(p.embeds.length, 1)
  const e = p.embeds[0]!
  assert.equal(e.title, 'Friday night: 8-2-1')
  assert.equal(e.url, `${SITE}/news/2026-12-18-a-night`)
  assert.equal(
    e.description,
    `[Read the night recap →](${SITE}/news/2026-12-18-a-night)\n[All games →](${SITE}/games)`,
  )
  assert.equal(e.color, 0x10b981)
  assert.deepEqual(p.attachments, [{ id: 0, filename: NIGHT_FILENAME }])
  assert.equal(NIGHT_FILENAME, 'night.png')
  assert.equal(e.image, undefined)
})

void test('night payload: no article ⇒ the title links to /games and there is no recap line', () => {
  const p = buildNightPayload(night(), { siteUrl: SITE, articleUrl: null, hasImage: true })
  const e = p.embeds[0]!
  assert.equal(e.url, `${SITE}/games`)
  assert.equal(e.description, `[All games →](${SITE}/games)`)
})

void test('night payload: colour by the record (win, OTL colour on equal, loss)', () => {
  const color = (record: DiscordNightCard['record']) =>
    buildNightPayload(night({ record }), { siteUrl: SITE, articleUrl: null, hasImage: true })
      .embeds[0]!.color
  assert.equal(color({ wins: 3, losses: 1, otl: 1 }), 0x10b981)
  assert.equal(color({ wins: 2, losses: 1, otl: 1 }), 0xf59e0b)
  assert.equal(color({ wins: 0, losses: 0, otl: 0 }), 0xf59e0b)
  assert.equal(color({ wins: 1, losses: 3, otl: 0 }), 0xe84131)
  assert.equal(color({ wins: 1, losses: 1, otl: 1 }), 0xe84131)
})

void test('night payload: a night in progress says so in the title', () => {
  const p = buildNightPayload(night({ soFar: true }), {
    siteUrl: SITE,
    articleUrl: null,
    hasImage: true,
  })
  assert.equal(p.embeds[0]!.title, 'Friday night so far: 8-2-1')
})

void test('night payload: never mentions anybody, whatever the card holds', () => {
  const p = buildNightPayload(
    night({
      scorers: [
        { name: '@everyone <@123456789012345678>', gp: 1, goals: 1, assists: 0, points: 1 },
      ],
      milestones: [{ name: '@here', stat: 'goals', value: 50 }],
      results: [{ result: 'WIN', opponent: '@everyone', scoreFor: 1, scoreAgainst: 0 }],
    }),
    { siteUrl: SITE, articleUrl: null, hasImage: false },
  )
  assert.deepEqual(p.allowed_mentions, { parse: [] })
  const text = JSON.stringify(p)
  assert.ok(!text.includes('@everyone'))
  assert.ok(!text.includes('@here'))
  assert.equal(p.attachments, undefined)
})
