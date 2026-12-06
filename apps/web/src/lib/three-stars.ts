// View model for the Three Stars module on /games/[id] (task
// 2026-12-06-three-stars-podium): a 2-1-3 podium of player cards with one
// breakdown panel for each star.
//
// Pure: no React and no db client, so this file runs under `node --test`. The
// stars themselves come from `starsForMatch` (match-recap.ts); nothing here
// ranks or filters players.

import type { Match } from '@eanhl/db'
import type { CardRosterRow, CardSummaryInput } from '../components/cards/card-adapters.ts'
import type { CardFront } from '../components/cards/card-model.ts'
import { cardForGame } from './discord/game-card.ts'
import type { LineupPositionKey } from './lineup-shape.ts'
import {
  attachSeasonAvgs,
  formatSavePct,
  formatSeconds,
  performerKey,
  type PlayerScoreEntry,
  type TopPerformerWithDelta,
} from './match-recap.ts'

// ─── Where the stars go on the game sheet ─────────────────────────────────────

/**
 * Whether the game has OCR data (operator, 2026-12-06): the page's lineup is
 * the OCR loadout lineup, or the game has event timeline rows. Such a game
 * needs the main column for the loadouts and the timeline.
 */
export function hasOcrData(game: {
  /** `lineupsForMatch(...).variant`. */
  lineupVariant: 'ocr' | 'boxScore'
  /** How many event rows the game has (`getMatchEvents`). */
  eventCount: number
}): boolean {
  return game.lineupVariant === 'ocr' || game.eventCount > 0
}

/**
 * - `podium`: the Three Stars podium in the main column; the rail has no Top
 *   Performers module. A game with stars and no OCR data.
 * - `rail-tiles`: no podium; the rail's Top Performers module shows the stars
 *   as tiles. A game with stars and OCR data.
 * - `rail-list`: the plain ranked list in the rail, no stars shown as stars. A
 *   game with ranked players and no stars: a DNF game.
 * - `none`: no ranked player, so nothing to show.
 */
export type StarsPlacement = 'podium' | 'rail-tiles' | 'rail-list' | 'none'

export function starsPlacement(game: {
  hasOcr: boolean
  /** `buildStarViews(...).length`: 0 for a DNF game. */
  starCount: number
  /** `buildAllTeamScores(...).length`. */
  rankedCount: number
}): StarsPlacement {
  if (game.starCount > 0) return game.hasOcr ? 'rail-tiles' : 'podium'
  return game.rankedCount > 0 ? 'rail-list' : 'none'
}

// ─── Season difference for every ranked player ────────────────────────────────

/**
 * `performerKey` → the difference from the player's season average, for every
 * ranked player who has one (our players with an earlier game this title). The
 * same formula as the stars' "vs season avg" (`attachSeasonAvgs`).
 */
export function scoreDeltas(
  entries: readonly PlayerScoreEntry[],
  seasonAvgs: Map<number, { avgScore: number; gp: number }>,
): Record<string, number> {
  const deltas: Record<string, number> = {}
  for (const p of attachSeasonAvgs([...entries], seasonAvgs)) {
    if (p.vsSeasonAvg !== null) deltas[performerKey(p)] = p.vsSeasonAvg
  }
  return deltas
}

// ─── Star rank ────────────────────────────────────────────────────────────────

export type StarRank = 1 | 2 | 3

export const RANK_NAME: Record<StarRank, string> = {
  1: 'First Star',
  2: 'Second Star',
  3: 'Third Star',
}

/** Glyph count goes DOWN with the rank number: the first star has three. */
export const RANK_STARS: Record<StarRank, string> = { 1: '★★★', 2: '★★', 3: '★' }

/** Podium order, left to right: 2nd, 1st, 3rd. Missing stars are left out. */
export function podiumOrder<T extends { rank: StarRank }>(stars: readonly T[]): T[] {
  const order: StarRank[] = [2, 1, 3]
  return order.flatMap((rank) => stars.filter((s) => s.rank === rank))
}

// ─── Name ─────────────────────────────────────────────────────────────────────

/**
 * The one name a star shows, on the card and on the breakdown panel: the name
 * the roster depth chart cards show (card-adapters.ts `cardFromRosterRow`).
 *
 * Our side: the profile name (the site name) when there is one, else the
 * gamertag. A guest has no profile name here, so he shows his full gamertag.
 * An opponent always shows the full gamertag.
 */
export function starDisplayName(
  side: 'bgm' | 'opp',
  playerName: string | null,
  gamertag: string,
): string {
  const siteName = side === 'bgm' ? (playerName?.trim() ?? '') : ''
  return siteName === '' ? gamertag : siteName
}

// ─── Stat line (the old star card's stats) ────────────────────────────────────

export interface StatItem {
  label: string
  value: string
  /** Secondary stats are drawn one step dimmer. */
  dim?: boolean
  tone?: 'pos' | 'neg'
}

const signed = (n: number) => (n > 0 ? `+${n.toString()}` : n.toString())

/**
 * The old star card's stat line. Skaters: G, A, +/−, SOG, then FO% for a centre
 * with faceoffs (Hits for all others), then TOI. Goalies: SV, SA, SV% and GA.
 * GA is the stored value, never SA − SV (an AI goalie's saves are derived, so
 * the difference can be wrong); a goalie row with no stored value shows "—".
 */
export function statItems(
  performer: Pick<TopPerformerWithDelta, 'isGoalie' | 'position' | 'stats'>,
): StatItem[] {
  const s = performer.stats
  if (performer.isGoalie) {
    const { saves, shotsAgainst: sa, goalsAgainst: ga } = s
    return [
      { label: 'SV', value: saves === null ? '—' : saves.toString() },
      { label: 'SA', value: sa === null ? '—' : sa.toString() },
      {
        label: 'SV%',
        value: saves !== null && sa !== null && sa > 0 ? formatSavePct(saves / sa) : '—',
      },
      { label: 'GA', value: ga === null ? '—' : ga.toString() },
    ]
  }
  return [
    { label: 'G', value: s.goals.toString() },
    { label: 'A', value: s.assists.toString() },
    {
      label: '+/−',
      value: signed(s.plusMinus),
      ...(s.plusMinus > 0
        ? { tone: 'pos' as const }
        : s.plusMinus < 0
          ? { tone: 'neg' as const }
          : {}),
    },
    { label: 'SOG', value: s.shots.toString(), dim: true },
    performer.position === 'center' && s.faceoffPct !== null
      ? { label: 'FO%', value: s.faceoffPct.toFixed(0), dim: true }
      : { label: 'Hits', value: s.hits.toString(), dim: true },
    { label: 'TOI', value: s.toiSeconds !== null ? formatSeconds(s.toiSeconds) : '—', dim: true },
  ]
}

// ─── Player card ──────────────────────────────────────────────────────────────

const EA_TO_CARD_POSITION: Record<string, LineupPositionKey> = {
  center: 'C',
  leftWing: 'LW',
  rightWing: 'RW',
  defenseMen: 'D',
  leftDefenseMen: 'LD',
  rightDefenseMen: 'RD',
  goalie: 'G',
}

/** The card's position tag for a star; null when a skater's position is unknown. */
export function cardPositionKey(
  position: string | null,
  isGoalie: boolean,
): LineupPositionKey | null {
  if (isGoalie) return 'G'
  return EA_TO_CARD_POSITION[position ?? ''] ?? null
}

/** What the cards need from the database (three-stars-load.ts reads it). */
export interface StarCardData {
  /**
   * Team members, present and past (getClubMemberIds). The two AI goalies are
   * in this set: they have a roster row and a card as every member has.
   */
  memberIds: ReadonlySet<number>
  /** Roster rows (the game's title and its carry-overs) by player id. */
  rosterById: ReadonlyMap<number, CardRosterRow>
  /** Card tier, level, theme and badge by player id (the roster's card rule). */
  cardProgress: ReadonlyMap<number, CardSummaryInput>
}

/** No data: every star gets the plain card and a name from the gamertag. */
export const NO_STAR_CARD_DATA: StarCardData = {
  memberIds: new Set(),
  rosterById: new Map(),
  cardProgress: new Map(),
}

/**
 * - `member`: the player's own card (theme, tier, badge, flag, platform), for a
 *   team member and for an AI goalie: the card the roster depth chart shows.
 * - `plain`: the plain Away card, for a guest or an opponent.
 */
export type StarCardKind = 'member' | 'plain'

export interface StarView {
  rank: StarRank
  performer: TopPerformerWithDelta
  isBgm: boolean
  /** 'BGM' or the opponent's short name. */
  teamLabel: string
  /** The one name of this star: the card and the panel both show it. */
  name: string
  cardKind: StarCardKind
  /** The card with this game's numbers; `card.name` is `name`. */
  card: CardFront
}

/**
 * The module's stars, in rank order: at most three, fewer when the game has
 * fewer ranked players, none for a DNF game (the module is then left out).
 * `performers` is `starsForMatch` with the season difference attached.
 */
export function buildStarViews(
  match: Pick<Match, 'result'>,
  performers: readonly TopPerformerWithDelta[],
  opponentAbbrev: string,
  data: StarCardData,
): StarView[] {
  if (match.result === 'DNF') return []
  return performers.slice(0, 3).map((performer, index) => {
    const rank = (index + 1) as StarRank
    const isBgm = performer.side === 'bgm'
    const playerId = isBgm ? performer.playerId : null
    const rosterRow = playerId === null ? null : (data.rosterById.get(playerId) ?? null)
    // Set only for a team member (an AI goalie is one): he gets his own card.
    const memberId = playerId !== null && data.memberIds.has(playerId) ? playerId : null
    const name = starDisplayName(performer.side, rosterRow?.playerName ?? null, performer.gamertag)
    const position = cardPositionKey(performer.position, performer.isGoalie)
    const card = cardForGame({
      // The card needs a slot; an unknown skater position is blanked just below.
      position: position ?? 'C',
      stat: {
        playerId,
        gamertag: performer.gamertag,
        goals: performer.stats.goals,
        assists: performer.stats.assists,
        plusMinus: performer.stats.plusMinus,
        saves: performer.stats.saves,
        shotsAgainst: performer.stats.shotsAgainst,
        goalsAgainst: performer.stats.goalsAgainst,
      },
      identity: memberId === null ? null : rosterRow,
      summary: memberId === null ? undefined : data.cardProgress.get(memberId),
      jerseyNumber: performer.jerseyNumber,
      score: performer.score,
      starRank: rank,
      positionLabel: null,
    }).front
    return {
      rank,
      performer,
      isBgm,
      teamLabel: isBgm ? 'BGM' : opponentAbbrev,
      name,
      cardKind: memberId === null ? 'plain' : 'member',
      card: { ...card, name, ...(position === null ? { position: null } : {}) },
    }
  })
}
