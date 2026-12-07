// View-model builders for the /games/[id] match recap page.
//
// All formula logic and section-readiness rules live here so the page and
// components stay thin. Every "computed" output keeps its inputs visible so
// the UI can label and surface them honestly.

import type { Match, PlayerArchetype } from '@eanhl/db'
import type { GameMode } from '@eanhl/db/schema'
import type {
  LineupRow,
  MatchPeriodSummaryRow,
  getOpponentPlayerMatchStats,
  getPlayerMatchStats,
} from '@eanhl/db/queries'
import { eaPositionToSlot, rekeyLineupToLadder, type LineupPositionKey } from './lineup-shape.ts'

type PlayerStatBase = Awaited<ReturnType<typeof getPlayerMatchStats>>[number]
type OpponentPlayerStatBase = Awaited<ReturnType<typeof getOpponentPlayerMatchStats>>[number]

interface AdvancedSkaterFields {
  deflections: number
  interceptions: number
  possession: number
  penaltiesDrawn: number
  saucerPasses: number
}

export type PlayerStat = PlayerStatBase & AdvancedSkaterFields
export type OpponentPlayerStat = OpponentPlayerStatBase & AdvancedSkaterFields

// ─── Score factors & player score entries ─────────────────────────────────────
//
// Every score is decomposed into a visible list of weighted factors so the UI
// can show exactly where the number came from. No hidden multipliers.

export interface ScoreFactor {
  label: string
  /** Raw stat value (integer or decimal). */
  value: number
  /** Weight applied to produce contribution. */
  weight: number
  /** value × weight — positive helps, negative hurts. */
  contribution: number
}

export interface PlayerScoreInlineStats {
  goals: number
  assists: number
  plusMinus: number
  shots: number
  hits: number
  faceoffPct: number | null
  toiSeconds: number | null
  saves: number | null
  shotsAgainst: number | null
  /**
   * Stored goals against (goalies). Never SA − SV: an AI goalie's saves are
   * derived, so the difference can be wrong. null when the game has none.
   */
  goalsAgainst: number | null
}

export interface PlayerScoreEntry {
  /** 'bgm' = internal player, linkable to /roster/[id]. 'opp' = no profile. */
  side: 'bgm' | 'opp'
  /** BGM player DB id. null for opponent entries. */
  playerId: number | null
  /** EA persona id. Populated for opponent rows; null for BGM. */
  eaPlayerId: string | null
  gamertag: string
  position: string | null
  isGoalie: boolean
  score: number
  statLine: string
  breakdown: ScoreFactor[]
  /** Per-match raw stats — used by the flat ranked table's inline columns. */
  stats: PlayerScoreInlineStats
  /** This game's loadout number, else the profile number (BGM only). */
  jerseyNumber: number | null
  /** The build used in THIS game (loadout data). null when the game has none — never the profile archetype. */
  archetype: PlayerArchetype | null
}

function winningSide(
  match: Pick<Match, 'result' | 'scoreFor' | 'scoreAgainst'>,
): 'bgm' | 'opp' | null {
  if (match.result === 'DNF') return null
  if (match.scoreFor > match.scoreAgainst) return 'bgm'
  if (match.scoreAgainst > match.scoreFor) return 'opp'
  return null
}

function hasRecordedActivity(
  p: {
    isGoalie: boolean
    goals: number
    assists: number
    plusMinus: number
  } & SkaterScoreInput &
    GoalieScoreInput,
): boolean {
  if (p.isGoalie) {
    return (
      (p.saves ?? 0) > 0 ||
      (p.goalsAgainst ?? 0) > 0 ||
      (p.shotsAgainst ?? 0) > 0 ||
      (p.despSaves ?? 0) > 0 ||
      (p.breakawaySaves ?? 0) > 0 ||
      (p.penSaves ?? 0) > 0 ||
      (p.pokechecks ?? 0) > 0
    )
  }

  return (
    p.goals > 0 ||
    p.assists > 0 ||
    p.plusMinus !== 0 ||
    p.shots > 0 ||
    p.hits > 0 ||
    p.interceptions > 0 ||
    p.blockedShots > 0 ||
    p.takeaways > 0 ||
    p.giveaways > 0 ||
    p.faceoffWins > 0 ||
    p.faceoffLosses > 0 ||
    p.penaltiesDrawn > 0 ||
    p.pim > 0
  )
}

// ─── Skater scoring ───────────────────────────────────────────────────────────
//
// Philosophy: two-way / puck-management-sensitive.
// Offense still leads (goals + assists are the primary driver), but the score
// intentionally reinforces defensive habits and punishes sloppy possession.
//
// Tier 1 — core offense:        goals (+4.0), assists (+3.25)   ratio 1.23:1
// Tier 2 — strong positive:     takeaways (+0.55), interceptions (+0.45),
//                                blocked shots (+0.45), penalties drawn (+0.40)
// Tier 3 — strong negative:     giveaways (−0.45), penalty min (−0.30)
// Tier 4 — light context only:  shots (+0.12), +/- (+0.20), hits (+0.08),
//                                faceoff net (+0.08)
//
// G:A ratio 1.23:1 — Luszczyszyn-inspired range (1.15–1.56 across published models);
// EA does not distinguish primary vs secondary assists so one weight is used for both.
// Takeaways/interceptions/blocks replace Corsi as the possession-quality signal
// (published models use shot-attempt differential, which we do not have).
//
// Reference scores: 2G 1A +2, tidy → ~14  •  0G 5A, clean → ~18  •  grind D → ~5

export interface SkaterScoreInput {
  goals: number
  assists: number
  plusMinus: number
  shots: number
  hits: number
  interceptions: number
  blockedShots: number
  takeaways: number
  giveaways: number
  faceoffWins: number
  faceoffLosses: number
  penaltiesDrawn: number
  pim: number
}

export interface GoalieScoreInput {
  saves: number | null
  goalsAgainst: number | null
  shotsAgainst: number | null
  despSaves: number | null
  breakawaySaves: number | null
  penSaves: number | null
  pokechecks: number | null
}

function f(label: string, value: number, weight: number): ScoreFactor {
  return { label, value, weight, contribution: value * weight }
}

export function skaterBreakdown(p: SkaterScoreInput): ScoreFactor[] {
  const foNet = p.faceoffWins - p.faceoffLosses
  return [
    // Tier 1 — core offense
    f('Goals', p.goals, 4.0),
    f('Assists', p.assists, 3.25),
    // Tier 2 — strong positive support (puck-winning / defensive impact)
    f('Takeaways', p.takeaways, 0.55),
    f('Interceptions', p.interceptions, 0.45),
    f('Blocked Shots', p.blockedShots, 0.45),
    f('Penalties Drawn', p.penaltiesDrawn, 0.4),
    // Tier 3 — strong negative drag (sloppy possession / undisciplined play)
    f('Giveaways', p.giveaways, -0.45),
    f('Penalty Min', p.pim, -0.3),
    // Tier 4 — light context modifiers (present but not scoreboard drivers)
    f('Shots', p.shots, 0.12),
    f('+/-', p.plusMinus, 0.2),
    f('Hits', p.hits, 0.08),
    f('FO Net', foNet, 0.08),
  ]
}

/**
 * Shots faced for the SV% factor's full weight (operator, 2026-11-09, fix A).
 * Below it the weight shrinks with the shots: 2 saves on 4 shots (.500) no
 * longer scores like a busy night.
 */
export const GOALIE_FULL_WEIGHT_SHOTS = 15
/** A goalie is a star only at this SV% or better (operator, 2026-11-09). */
export const STAR_MIN_GOALIE_SV_PCT = 0.9

export function goalieBreakdown(p: GoalieScoreInput): ScoreFactor[] {
  const saves = p.saves ?? 0
  const ga = p.goalsAgainst ?? 0
  const sa = p.shotsAgainst ?? 0
  const svPct = sa > 0 ? saves / sa : 0
  const volume = Math.min(1, sa / GOALIE_FULL_WEIGHT_SHOTS)
  return [
    f('Saves', saves, 0.2),
    // SV% stored as 0–1; × 15 at 15+ shots so .920 → +13.8 (dominant
    // factor); fewer shots scale the weight down (4 shots → × 4).
    f('SV%', svPct, 15 * volume),
    f('Goals Against', ga, -0.8),
    f('Desp. Saves', p.despSaves ?? 0, 0.5),
    f('Breakaway Saves', p.breakawaySaves ?? 0, 0.8),
    f('Pen. Shot Saves', p.penSaves ?? 0, 0.8),
    f('Pokechecks', p.pokechecks ?? 0, 0.15),
  ]
}

// ─── Stat lines ───────────────────────────────────────────────────────────────

interface SkaterStatInput {
  goals: number
  assists: number
  plusMinus: number
}
interface GoalieStatInput {
  saves: number | null
  shotsAgainst: number | null
}

function skaterStatLine(p: SkaterStatInput): string {
  const pm = p.plusMinus >= 0 ? `+${p.plusMinus.toString()}` : p.plusMinus.toString()
  return `${p.goals.toString()}G ${p.assists.toString()}A ${pm}`
}

function goalieStatLine(p: GoalieStatInput): string {
  const saves = p.saves ?? 0
  const sa = p.shotsAgainst ?? 0
  if (sa <= 0) return `${saves.toString()} SV`
  return `${formatSavePct(saves / sa)} SV% · ${saves.toString()} SV`
}

// ─── Loadout-OCR overrides (position / jersey / archetype) ───────────────────
//
// Per-match position, jersey number, and player-archetype come from the
// pre-game loadout OCR when available (`getMatchLineups`). The EA payload
// only carries position; the jersey otherwise comes from the manual
// `player_profiles` table. We prefer OCR whenever it's present because it
// reflects what the player actually used in THIS match, not a stale profile
// entry.
//
// Precedence:
//   position / jersey: 1. loadout OCR (this match)
//                      2. EA `playerMatchStats.position` / `player_profiles.jerseyNumber`
//                      3. null
//   archetype:         loadout OCR (this match), else null. The profile
//                      archetype is NOT a fallback: on the game sheet it read
//                      as the build the player used in that game.

/** Loadout OCR uses short position codes; the rest of the app uses EA's full keys. */
const OCR_POSITION_TO_EA: Record<string, string> = {
  C: 'center',
  LW: 'leftWing',
  RW: 'rightWing',
  LD: 'leftDefenseMen',
  RD: 'rightDefenseMen',
  G: 'goalie',
}

/**
 * Map EA's canonical 9-build-class names (with optional "[Reference Player - ]"
 * prefix from the loadout view) to the project's 11-archetype taxonomy.
 * Returns null when the OCR string isn't a known build.
 */
const BUILD_TO_ARCHETYPE: Record<string, PlayerArchetype> = {
  Playmaker: 'playmaker',
  Sniper: 'sniper',
  Grinder: 'grinder',
  'Two-Way Forward': 'two-way-fwd',
  'Power Forward': 'power-forward',
  Enforcer: 'enforcer',
  'Puck Moving Defenseman': 'puckmover',
  'Defensive Defenseman': 'defensive-d',
  'Offensive Defenseman': 'offensive-d',
  'Two-Way Defenseman': 'two-way-d',
  'Enforcer Defenseman': 'enforcer-d',
}

/** The game sheet's short codes ("Connor McDavid-PLY"), as on the archetype pills. */
const CODE_TO_ARCHETYPE: Record<string, PlayerArchetype> = {
  PLY: 'playmaker',
  SNP: 'sniper',
  PWF: 'power-forward',
  GRN: 'grinder',
  TWF: 'two-way-fwd',
  ENF: 'enforcer',
  DFD: 'defensive-d',
  OFD: 'offensive-d',
  TWD: 'two-way-d',
  EFD: 'enforcer-d',
  PMD: 'puckmover',
}

/** OCR drops or adds spaces ("Two-WayDefenseman"): compare without them. */
const squash = (s: string) => s.replace(/[\s-]+/g, '').toLowerCase()
const BY_SQUASHED = new Map(Object.entries(BUILD_TO_ARCHETYPE).map(([k, v]) => [squash(k), v]))
const ARCHETYPE_TO_BUILD = new Map(Object.entries(BUILD_TO_ARCHETYPE).map(([k, v]) => [v, k]))

export function buildClassToArchetype(canonical: string | null): PlayerArchetype | null {
  if (canonical === null) return null
  const raw = canonical.trim()
  // "Reference Player-PLY": the sheet's short code, however the dash is spaced.
  const code = /-\s*([A-Z]{3})$/.exec(raw)?.[1]
  if (code !== undefined && code in CODE_TO_ARCHETYPE) return CODE_TO_ARCHETYPE[code] ?? null
  // Strip optional "Reference Player - " prefix: "Cole Caufield - Sniper" → "Sniper".
  // Only a spaced dash separates it — "Two-Way Forward" keeps its hyphen.
  const parts = raw.split(/\s+-\s+/)
  const build = (parts.length > 1 ? (parts[parts.length - 1] ?? raw) : raw).trim()
  return BY_SQUASHED.get(squash(build)) ?? null
}

/** The plain build name ("Playmaker") for any recognised form, else null. */
export function buildClassName(canonical: string | null): string | null {
  const archetype = buildClassToArchetype(canonical)
  return archetype === null ? null : (ARCHETYPE_TO_BUILD.get(archetype) ?? null)
}

/**
 * Augment player-stat rows with per-match loadout OCR overrides. Returns
 * new arrays — input arrays are not mutated. Each row's `position` and
 * `jerseyNumber` use the loadout value when available, otherwise the row's
 * existing value (EA position / profile number), else null. `archetype` is the
 * loadout build or null — the row's profile archetype never passes through.
 *
 * Matching key:
 *   - BGM rows: `playerId` (resolved on the loadout snapshot's `player.id`)
 *   - Opponent rows: case-insensitive gamertag
 */
export function applyLoadoutOverrides<
  T extends {
    playerId?: number | null
    eaPlayerId?: string | null
    gamertag: string
    position: string | null
    jerseyNumber?: number | null
    archetype?: PlayerArchetype | null
  },
>(rows: T[], lineupRows: LineupRow[]): T[] {
  const byPlayerId = new Map<number, LineupRow>()
  const byGamertag = new Map<string, LineupRow>()
  for (const row of lineupRows) {
    if (row.player?.id != null) byPlayerId.set(row.player.id, row)
    if (row.gamertagSnapshot) byGamertag.set(row.gamertagSnapshot.toLowerCase(), row)
  }
  return rows.map((row) => {
    const match =
      (row.playerId != null ? byPlayerId.get(row.playerId) : undefined) ??
      byGamertag.get(row.gamertag.toLowerCase())
    if (!match) return { ...row, archetype: null }
    const ocrPosition = match.position ? (OCR_POSITION_TO_EA[match.position] ?? null) : null
    return {
      ...row,
      position: ocrPosition ?? row.position,
      jerseyNumber: match.playerNumber ?? row.jerseyNumber ?? null,
      archetype: buildClassToArchetype(match.buildClassCanonical),
    }
  })
}

// ─── Box-score lineup fallback (matches with no pre-game loadout OCR) ─────────
//
// Only a handful of matches have OCR'd pre-game loadout snapshots. For every
// other match we still know who dressed and in what position from the box
// score, plus the jersey # from the manual profile (BGM only). We synthesize
// LineupRow[] from that so the Lineup & Loadouts section renders a real lineup
// (in its lean "box score" variant) instead of all-CPU placeholders. These
// rows carry NO build: the profile archetype is not the build of this game.

/** EA long-form skater/goalie positions → ladder slot (defense handled separately). */
const EA_POSITION_TO_LADDER_SLOT: Record<string, 'C' | 'LW' | 'RW' | 'G'> = {
  center: 'C',
  leftWing: 'LW',
  rightWing: 'RW',
  goalie: 'G',
}

/** Minimal stat shape both getPlayerMatchStats and getOpponentPlayerMatchStats satisfy. */
export interface LineupStatSource {
  playerId?: number | null
  gamertag: string
  position: string | null
  isGoalie: boolean
  jerseyNumber?: number | null
}

/**
 * Build a lineup (LineupRow[]) from box-score player stats. Everything
 * OCR-specific (build, X-Factors, attributes, H/W/H, level, platform) is null
 * — the section renders these rows in its lean "box score" variant.
 *
 * On 6s, EA reports both defencemen as `defenseMen` with no L/R split, so they
 * fill the LD then RD ladder slots in stat order; the section labels both "D".
 *
 * On 3s the ladder has one neutral D slot, so the split doesn't apply and the
 * mapping is a straight lookup (see `eaPositionToSlot`). This path covers 36 of
 * the 56 3s matches — the ones with no pre-game loadout OCR at all.
 */
export function buildLineupFromStats(
  rows: LineupStatSource[],
  side: 'bgm' | 'opp',
  capturedAt: Date,
  gameMode: GameMode | null = null,
): LineupRow[] {
  let defenseSeen = 0
  const out: LineupRow[] = []
  for (const r of rows) {
    let position: LineupPositionKey | null
    if (gameMode === '3s') {
      position = eaPositionToSlot(gameMode, r.position)
    } else if (r.position === 'defenseMen') {
      position = defenseSeen === 0 ? 'LD' : defenseSeen === 1 ? 'RD' : null
      defenseSeen++
    } else {
      position = EA_POSITION_TO_LADDER_SLOT[r.position ?? ''] ?? null
    }
    if (position === null) continue
    out.push({
      snapshotId: -(out.length + 1),
      gamertagSnapshot: r.gamertag,
      playerNameSnapshot: null,
      playerNamePersona: null,
      playerNumber: r.jerseyNumber ?? null,
      isCaptain: null,
      position,
      buildClass: null,
      buildClassCanonical: null,
      heightText: null,
      weightLbs: null,
      handedness: null,
      playerLevelNumber: null,
      playerLevelRaw: null,
      playerPrestigeNumber: null,
      platform: null,
      capturedAt,
      player:
        side === 'bgm' && r.playerId != null ? { id: r.playerId, gamertag: r.gamertag } : null,
      xFactors: [],
      attributes: null,
    })
  }
  return out
}

// ─── Top Performers (BGM-only, for the three star cards) ─────────────────────

export interface TopPerformer {
  side: 'bgm' | 'opp'
  playerId: number | null
  eaPlayerId: string | null
  gamertag: string
  position: string | null
  isGoalie: boolean
  statLine: string
  score: number
  /** Per-factor breakdown — fed to the star card's segment bar. */
  breakdown: ScoreFactor[]
  /** Per-match raw stats — fed to the card's inline stat line. */
  stats: PlayerScoreInlineStats
  jerseyNumber: number | null
  archetype: PlayerArchetype | null
}

/**
 * May this entry be one of the three stars? Skaters always; a goalie only
 * with shots faced and SV% ≥ STAR_MIN_GOALIE_SV_PCT.
 */
export function isStarEligible(e: Pick<PlayerScoreEntry, 'isGoalie' | 'stats'>): boolean {
  if (!e.isGoalie) return true
  const sa = e.stats.shotsAgainst ?? 0
  const saves = e.stats.saves ?? 0
  return sa > 0 && saves / sa >= STAR_MIN_GOALIE_SV_PCT
}

export function buildTopPerformers(
  match: Pick<Match, 'result' | 'scoreFor' | 'scoreAgainst'>,
  bgm: PlayerStat[],
  opponent: OpponentPlayerStat[],
): TopPerformer[] {
  return buildAllTeamScores(match, bgm, opponent)
    .slice(0, 3)
    .map((entry) => ({
      side: entry.side,
      playerId: entry.playerId,
      eaPlayerId: entry.eaPlayerId,
      gamertag: entry.gamertag,
      position: entry.position,
      isGoalie: entry.isGoalie,
      statLine: entry.statLine,
      score: entry.score,
      breakdown: entry.breakdown,
      stats: entry.stats,
      jerseyNumber: entry.jerseyNumber,
      archetype: entry.archetype,
    }))
}

/**
 * The three stars exactly as /games/[id] ranks them: loadout OCR overrides
 * applied first, then the shared score ladder. The match page and the Discord
 * post both call this, so they can never disagree.
 */
export function starsForMatch(
  match: Pick<Match, 'result' | 'scoreFor' | 'scoreAgainst'>,
  bgm: PlayerStat[],
  opponent: OpponentPlayerStat[],
  lineups: { bgm: LineupRow[]; opponent: LineupRow[] },
): TopPerformer[] {
  return buildTopPerformers(
    match,
    applyLoadoutOverrides(bgm, lineups.bgm),
    applyLoadoutOverrides(opponent, lineups.opponent),
  )
}

/**
 * The match page's lineup, both sides: OCR lobby slots when any OCR lineup
 * exists (re-keyed onto the ladder for 3s), else box-score positions. The
 * page and the Discord lineup image both call this.
 */
export function lineupsForMatch(
  match: Pick<Match, 'playedAt' | 'gameMode'>,
  bgmStats: PlayerStat[],
  oppStats: OpponentPlayerStat[],
  lineups: { bgm: LineupRow[]; opponent: LineupRow[] },
): { variant: 'ocr' | 'boxScore'; bgm: LineupRow[]; opponent: LineupRow[] } {
  const hasOcr = lineups.bgm.length > 0 || lineups.opponent.length > 0
  if (hasOcr) {
    return {
      variant: 'ocr',
      bgm: rekeyLineupToLadder(lineups.bgm, bgmStats, match.gameMode, 'bgm'),
      opponent: rekeyLineupToLadder(lineups.opponent, oppStats, match.gameMode, 'opp'),
    }
  }
  return {
    variant: 'boxScore',
    bgm: buildLineupFromStats(bgmStats, 'bgm', match.playedAt, match.gameMode),
    opponent: buildLineupFromStats(oppStats, 'opp', match.playedAt, match.gameMode),
  }
}

// ─── Season-to-date average composite score (for "vs season avg" delta) ──────
//
// The DB query returns raw player_match_stats rows for the BGM players plus
// the host match's score/result. We re-use the same skaterBreakdown /
// goalieBreakdown + Win Bonus rule the per-match score uses — single source
// of truth, no formula drift between "current match score" and "season avg".

/**
 * Shape of one row returned by `getSeasonPlayerMatchStats`. Only the fields
 * the score formula touches are required here; the query may return more.
 */
export interface SeasonPlayerMatchRow extends SkaterScoreInput, GoalieScoreInput {
  playerId: number | null
  isGoalie: boolean
  scoreFor: number
  scoreAgainst: number
  result: Match['result']
}

export function computeSeasonAvgs(
  rows: SeasonPlayerMatchRow[],
): Map<number, { avgScore: number; gp: number }> {
  const acc = new Map<number, { sum: number; gp: number }>()
  for (const row of rows) {
    if (row.playerId === null) continue
    const breakdown = row.isGoalie ? goalieBreakdown(row) : skaterBreakdown(row)
    // Win bonus mirrors `winningSide` + `toEntry`: DNF and ties get no bonus.
    const bgmWon = row.result !== 'DNF' && row.scoreFor > row.scoreAgainst
    const score = breakdown.reduce((s, fac) => s + fac.contribution, 0) + (bgmWon ? 1.0 : 0)
    const prev = acc.get(row.playerId) ?? { sum: 0, gp: 0 }
    acc.set(row.playerId, { sum: prev.sum + score, gp: prev.gp + 1 })
  }
  const result = new Map<number, { avgScore: number; gp: number }>()
  for (const [playerId, { sum, gp }] of acc) {
    result.set(playerId, { avgScore: gp > 0 ? sum / gp : 0, gp })
  }
  return result
}

export interface TopPerformerWithDelta extends TopPerformer {
  /**
   * Signed delta vs the player's season-to-date average score, before this
   * match. null for opponent players (no profile / no history tracked) and
   * for BGM players with zero prior games in the current game-title.
   */
  vsSeasonAvg: number | null
}

export function attachSeasonAvgs(
  performers: TopPerformer[],
  seasonAvgs: Map<number, { avgScore: number; gp: number }>,
): TopPerformerWithDelta[] {
  return performers.map((p) => {
    if (p.side !== 'bgm' || p.playerId === null) {
      return { ...p, vsSeasonAvg: null }
    }
    const avg = seasonAvgs.get(p.playerId)
    if (!avg || avg.gp === 0) {
      return { ...p, vsSeasonAvg: null }
    }
    return { ...p, vsSeasonAvg: p.score - avg.avgScore }
  })
}

// ─── All-team ranked scores (BGM + opponent) ──────────────────────────────────
//
// Used by the "Show all player scores" expanded section. Includes full
// breakdown for every entry. Opponent entries have playerId=null (no profile).

function toEntry(
  side: 'bgm' | 'opp',
  winner: 'bgm' | 'opp' | null,
  playerId: number | null,
  eaPlayerId: string | null,
  p: {
    gamertag: string
    position: string | null
    isGoalie: boolean
    goals: number
    assists: number
    plusMinus: number
    toiSeconds?: number | null
    jerseyNumber?: number | null
    archetype?: PlayerArchetype | null
  } & SkaterScoreInput &
    GoalieScoreInput,
): PlayerScoreEntry {
  const breakdown = p.isGoalie ? goalieBreakdown(p) : skaterBreakdown(p)
  if (winner === side) {
    breakdown.push(f('Win Bonus', 1, 1.0))
  }
  const score = breakdown.reduce((s, fac) => s + fac.contribution, 0)
  const foAttempts = p.faceoffWins + p.faceoffLosses
  const faceoffPct = foAttempts > 0 ? (p.faceoffWins / foAttempts) * 100 : null
  return {
    side,
    playerId,
    eaPlayerId,
    gamertag: p.gamertag,
    position: p.position,
    isGoalie: p.isGoalie,
    score,
    statLine: p.isGoalie ? goalieStatLine(p) : skaterStatLine(p),
    breakdown,
    stats: {
      goals: p.goals,
      assists: p.assists,
      plusMinus: p.plusMinus,
      shots: p.shots,
      hits: p.hits,
      faceoffPct,
      toiSeconds: p.toiSeconds ?? null,
      saves: p.saves,
      shotsAgainst: p.shotsAgainst,
      goalsAgainst: p.goalsAgainst,
    },
    jerseyNumber: p.jerseyNumber ?? null,
    archetype: p.archetype ?? null,
  }
}

/**
 * Stable identity for a scored player, independent of list position. BGM rows
 * key on the DB player id; opponents have no profile, so they key on the EA
 * persona id and fall back to the gamertag (the production identity anchor —
 * blazeId is absent from EA match payloads).
 */
export function performerKey(
  entry: Pick<PlayerScoreEntry, 'side' | 'playerId' | 'eaPlayerId' | 'gamertag'>,
): string {
  return entry.side === 'bgm'
    ? `bgm:${entry.playerId?.toString() ?? entry.gamertag}`
    : `opp:${entry.eaPlayerId ?? entry.gamertag}`
}

/**
 * The name each row of the "All player scores" table shows, by `performerKey`.
 * `nameOf` is the star cards' own rule (`starDisplayName`), so a player has the
 * same name in the table and on his star card. Only a row whose name differs
 * from its gamertag is listed: a row not in the map shows its gamertag.
 */
export function scoreRowNames(
  entries: readonly PlayerScoreEntry[],
  nameOf: (entry: PlayerScoreEntry) => string,
): Record<string, string> {
  const names: Record<string, string> = {}
  for (const entry of entries) {
    const name = nameOf(entry)
    if (name !== entry.gamertag) names[performerKey(entry)] = name
  }
  return names
}

export function buildAllTeamScores(
  match: Pick<Match, 'result' | 'scoreFor' | 'scoreAgainst'>,
  bgm: PlayerStat[],
  opponent: OpponentPlayerStat[],
): PlayerScoreEntry[] {
  const winner = winningSide(match)
  const bgmEntries = bgm
    .filter((p) => hasRecordedActivity(p))
    .map((p) => toEntry('bgm', winner, p.playerId, null, p))
  const oppEntries = opponent
    .filter((p) => hasRecordedActivity(p))
    .map((p) => toEntry('opp', winner, null, p.eaPlayerId, p))
  const ranked = [...bgmEntries, ...oppEntries].sort((a, b) => b.score - a.score)
  // The three stars lead (ranks 1-3 on the match page, the Discord post and
  // the news sheet all read the first three); everyone else follows by score.
  const stars: PlayerScoreEntry[] = []
  const rest: PlayerScoreEntry[] = []
  for (const e of ranked) {
    if (stars.length < 3 && isStarEligible(e)) stars.push(e)
    else rest.push(e)
  }
  return [...stars, ...rest]
}

// ─── Overtime derivation ──────────────────────────────────────────────────────
//
// No OT column exists in the schema; the hero's OT badge derives it from
// whichever signal is present. Any one of:
//   - result OTL — an overtime loss by definition,
//   - an OCR period summary past regulation (period 4+ = OT1..OT3; EASHL has
//     no shootout — a tied OT3 ends as a tie, never SO) — but only when the
//     row recorded actual play: the in-game box score always shows an OT
//     column, so OCR stores a zero/NULL placeholder period-4 row even for
//     games that never left regulation (match 972, a one-period game, has
//     one). A played OT always leaves a trace — its opening faceoff, a shot,
//     or the sudden-death goal.
//   - any player's TOI beyond regulation (EA-only path: toi_seconds counts
//     periods actually played, 3600 = a full three-period game).

export function wentToOvertime(
  match: Pick<Match, 'result'>,
  periodSummaries: Pick<
    MatchPeriodSummaryRow,
    | 'periodNumber'
    | 'goalsFor'
    | 'goalsAgainst'
    | 'shotsFor'
    | 'shotsAgainst'
    | 'faceoffsFor'
    | 'faceoffsAgainst'
  >[],
  playerToiSeconds: (number | null)[],
): boolean {
  if (match.result === 'OTL') return true
  const otPlayed = periodSummaries.some(
    (r) =>
      r.periodNumber >= 4 &&
      ((r.goalsFor ?? 0) > 0 ||
        (r.goalsAgainst ?? 0) > 0 ||
        (r.shotsFor ?? 0) > 0 ||
        (r.shotsAgainst ?? 0) > 0 ||
        (r.faceoffsFor ?? 0) > 0 ||
        (r.faceoffsAgainst ?? 0) > 0),
  )
  if (otPlayed) return true
  return playerToiSeconds.some((t) => t !== null && t > 3600)
}

// ─── Possession & Pressure Edge (computed) — the Deserve-to-Win score ─────────
//
// One comparison bar between BGM and opponent computed from team totals:
// a weighted sum of BGM's share of each input.
//
// Inputs:
//   1. Shot share    — the main signal.
//   2. TOA share     — time on attack; used only when both sides are recorded
//                      (time_on_attack + time_on_attack_against). Older matches
//                      may have only BGM's.
//   3. Faceoff share — a small term; left out when the match has no faceoff %.
//   4. Hit share     — weight 0 in every set. Hit counts stay in `inputs`, but
//                      they do not move the score.
//
// Active weight set depends on data availability (`DTW_WEIGHT_SETS`):
//   TOA + faceoff (full):  shots 0.70 · toa 0.25 · faceoffs 0.05
//   TOA, no faceoff:       shots 0.75 · toa 0.25
//   Faceoff, no TOA:       shots 0.95 · faceoffs 0.05
//   Neither:               shots 1.00
//
// Source of the full set: the operator's BTMA 431 study (2026-12-06). 310
// finished NHL 26/27 games, a grid search over 1,771 weight sets in 5% steps,
// 10-fold cross-validation repeated 20 times. Best set: 70 / 25 / 5 / 0, stable
// across the 200 training splits (shots 60-85%, hits 0-5%). The fallback sets
// are the full set with the missing input removed, renormalised and rounded to
// 5%.
//
// Before 2026-12-06 the weights were 0.40 / 0.30 / 0.20 / 0.10 (fallbacks
// 0.50/0.35/0.15, 0.55/0.30/0.15 and 0.70/0.30). Those were a judgment call,
// not fitted to data. They predicted results about as well; the new set is the
// one the data points to.
//
// If total shots are zero the section is hidden (returns null): every set is
// mostly shots, so the score would be a flat number from no real input.

/** Weight of each input in a Deserve-to-Win score. Each set sums to 1. */
export interface DtwWeights {
  shots: number
  toa: number
  faceoff: number
  hits: number
}

/**
 * The four weight sets, by which inputs the match recorded. The single source
 * for every readout of the weights (gauge, tooltips, feed notes).
 */
export const DTW_WEIGHT_SETS = {
  /** Time on attack (both sides) and faceoff % recorded. */
  full: { shots: 0.7, toa: 0.25, faceoff: 0.05, hits: 0 },
  /** No faceoff %. */
  noFaceoff: { shots: 0.75, toa: 0.25, faceoff: 0, hits: 0 },
  /** No time on attack for both sides. */
  noToa: { shots: 0.95, toa: 0, faceoff: 0.05, hits: 0 },
  /** Neither: shots only. */
  shotsOnly: { shots: 1, toa: 0, faceoff: 0, hits: 0 },
} as const satisfies Record<string, DtwWeights>

/** The full model: what a match with every input is scored with. */
export const DTW_FULL_WEIGHTS: DtwWeights = DTW_WEIGHT_SETS.full

const DTW_WEIGHT_LABELS: [keyof DtwWeights, string][] = [
  ['shots', 'shots'],
  ['toa', 'time on attack'],
  ['faceoff', 'faceoffs'],
  ['hits', 'hits'],
]

/**
 * A weight set in words, for tooltips and notes. Lists only the inputs that
 * count (weight > 0): "shots 70%, time on attack 25%, faceoffs 5%".
 */
export function describeDtwWeights(weights: DtwWeights): string {
  return DTW_WEIGHT_LABELS.filter(([key]) => weights[key] > 0)
    .map(([key, label]) => `${label} ${String(Math.round(weights[key] * 100))}%`)
    .join(', ')
}

export interface PossessionEdge {
  /** Composite share for BGM, 0-100 (rounded). */
  bgmShare: number
  /** Composite share for opponent, 0-100. (= 100 - bgmShare) */
  oppShare: number
  /** Unrounded composite × 100, one decimal — for display precision. */
  bgmRaw: number
  oppRaw: number
  inputs: {
    shots: { us: number; them: number }
    /** BGM faceoff percentage (0-100), or null if unknown. */
    faceoffPct: number | null
    hits: { us: number; them: number }
    /** BGM time on attack in seconds. */
    timeOnAttackSeconds: number | null
    /** Opponent time on attack in seconds. */
    timeOnAttackSecondsAgainst: number | null
  }
  /** Active weights so the page can render a transparent footnote. */
  weights: DtwWeights
}

/**
 * Team shot totals are EA's (operator decision 2026-10-26: EA has precedence
 * over OCR). Reviewed OCR shots stay in the per-period table only, so the game
 * sheet, the list cards and the news sheets all use the same count.
 */
export function buildPossessionEdge(match: Match): PossessionEdge | null {
  const shotsFor = match.shotsFor
  const shotsAgainst = match.shotsAgainst

  const totalShots = shotsFor + shotsAgainst
  if (totalShots === 0) return null

  const shotShare = shotsFor / totalShots
  const totalHits = match.hitsFor + match.hitsAgainst
  const hitShare = totalHits > 0 ? match.hitsFor / totalHits : 0.5
  const faceoffPctNum = match.faceoffPct !== null ? parseFloat(match.faceoffPct) : null
  const foShare = faceoffPctNum !== null ? faceoffPctNum / 100 : null

  const toaUs = match.timeOnAttack
  const toaThem = match.timeOnAttackAgainst
  const toaShare =
    toaUs !== null && toaThem !== null && toaUs + toaThem > 0 ? toaUs / (toaUs + toaThem) : null

  const weights: DtwWeights =
    toaShare !== null && foShare !== null
      ? DTW_WEIGHT_SETS.full
      : toaShare !== null
        ? DTW_WEIGHT_SETS.noFaceoff
        : foShare !== null
          ? DTW_WEIGHT_SETS.noToa
          : DTW_WEIGHT_SETS.shotsOnly

  // A missing input always has weight 0 in the set picked above, so the 0.5
  // stand-in below never moves the score.
  const composite =
    shotShare * weights.shots +
    (toaShare ?? 0.5) * weights.toa +
    (foShare ?? 0.5) * weights.faceoff +
    hitShare * weights.hits

  const bgmRaw = Math.max(0, Math.min(100, composite * 100))
  const bgmShare = Math.round(bgmRaw)
  return {
    bgmShare,
    oppShare: 100 - bgmShare,
    bgmRaw: Math.round(bgmRaw * 10) / 10,
    oppRaw: Math.round((100 - bgmRaw) * 10) / 10,
    inputs: {
      shots: { us: shotsFor, them: shotsAgainst },
      faceoffPct: faceoffPctNum,
      hits: { us: match.hitsFor, them: match.hitsAgainst },
      timeOnAttackSeconds: match.timeOnAttack,
      timeOnAttackSecondsAgainst: match.timeOnAttackAgainst,
    },
    weights: { ...weights },
  }
}

// ─── Box score / team comparison rows ─────────────────────────────────────────
//
// Trusted match-level totals only. Hidden rows: anything where the source
// field is null or zero in a way that would mislead (e.g. all-zero PIM).

export interface BoxScoreRow {
  label: string
  /** BGM value (already formatted). */
  us: string
  /** Opponent value (formatted). null = unknown / not comparable. */
  them: string | null
  /**
   * Indicates the stat's semantic direction.
   * 'higher-better' (default) — more is good for BGM (goals, shots, hits).
   * 'lower-better' — less is good for BGM (giveaways, penalties).
   * Used by team-stats.tsx to show a "↓ better" indicator on inverted rows.
   */
  polarity?: 'higher-better' | 'lower-better'
}

export interface BoxScoreGroup {
  title: string
  rows: BoxScoreRow[]
  /** Small caption under the group, used to disclose OCR overrides etc. */
  footnote?: string
}

export function buildBoxScore(
  match: Match,
  bgm: PlayerStat[],
  opponent: OpponentPlayerStat[],
  periodSummaries: MatchPeriodSummaryRow[] = [],
): BoxScoreGroup[] {
  const bgmAgg = aggregatePlayerSide(bgm)
  const oppAgg = aggregateOpponentSide(opponent)

  // Team shots are EA's (EA has precedence over OCR, 2026-10-26).
  const shotsFor = match.shotsFor
  const shotsAgainst = match.shotsAgainst

  const offenseRows: BoxScoreRow[] = [
    row('Goals', match.scoreFor, match.scoreAgainst),
    row('Assists', bgmAgg.assists, oppAgg.assists),
    row('Shots', shotsFor, shotsAgainst),
    pctRow('Shooting %', pct(match.scoreFor, shotsFor), pct(match.scoreAgainst, shotsAgainst)),
    pctRow(
      'Shot On Net %',
      pct(shotsFor, bgmAgg.shotAttempts),
      pct(shotsAgainst, oppAgg.shotAttempts),
    ),
    row('Deflections', bgmAgg.deflections, oppAgg.deflections),
    powerPlayRow(
      'Power Play',
      match.ppGoals,
      match.ppOpportunities,
      match.ppGoalsAgainst,
      match.ppOpportunitiesAgainst,
    ),
  ]
    .filter(nonNullable)
    .filter(nonEmptyRow)

  const possessionRows: BoxScoreRow[] = [
    faceoffRow(bgmAgg, oppAgg),
    passPctRow(
      'Pass %',
      bgmAgg.passCompletions,
      bgmAgg.passAttempts,
      oppAgg.passCompletions,
      oppAgg.passAttempts,
    ),
    timeRow('Possession', bgmAgg.possession, oppAgg.possession),
    timeRow('Time on Attack', match.timeOnAttack, match.timeOnAttackAgainst),
  ]
    .filter(nonNullable)
    .filter(nonEmptyRow)

  const defenseRows: BoxScoreRow[] = [
    row('Hits', match.hitsFor, match.hitsAgainst),
    row('Blocked Shots', bgmAgg.blockedShots, oppAgg.blockedShots),
    row('Takeaways', bgmAgg.takeaways, oppAgg.takeaways),
    row('Interceptions', bgmAgg.interceptions, oppAgg.interceptions),
    row('Short Handed Goals', bgmAgg.shGoals, oppAgg.shGoals),
  ].filter(nonEmptyRow)

  const disciplineRows: BoxScoreRow[] = [
    { ...row('Giveaways', bgmAgg.giveaways, oppAgg.giveaways), polarity: 'lower-better' as const },
    {
      ...row('Penalties', match.penaltyMinutes ?? 0, match.penaltyMinutesAgainst ?? 0),
      polarity: 'lower-better' as const,
    },
  ].filter(nonEmptyRow)

  // Goalie group only appears when aggregate goalie data is non-trivially present.
  const goalieRows: BoxScoreRow[] = [
    row('Saves', bgmAgg.saves, oppAgg.saves),
    row('Goals Against', bgmAgg.goalsAgainst, oppAgg.goalsAgainst),
    pctRow(
      'Save %',
      pct(bgmAgg.saves, bgmAgg.shotsAgainst),
      pct(oppAgg.saves, oppAgg.shotsAgainst),
      true,
    ),
  ].filter(nonEmptyRow)

  const groups: BoxScoreGroup[] = []
  if (offenseRows.length > 0) {
    groups.push({ title: 'Offense', rows: offenseRows })
  }
  if (possessionRows.length > 0) groups.push({ title: 'Possession', rows: possessionRows })
  if (defenseRows.length > 0) groups.push({ title: 'Defense', rows: defenseRows })
  if (disciplineRows.length > 0) groups.push({ title: 'Discipline', rows: disciplineRows })
  if (goalieRows.length > 0) groups.push({ title: 'Goalie', rows: goalieRows })
  return groups
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/** Format save percentage as ".917" hockey style (no leading zero). */
export function formatSavePct(pct: number): string {
  if (pct >= 1) return '1.000'
  if (pct < 0) return '.000'
  return pct.toFixed(3).slice(1)
}

/** Format seconds as "mm:ss". */
export function formatSeconds(seconds: number): string {
  const m = Math.floor(seconds / 60)
  const s = seconds % 60
  return `${m.toString()}:${s.toString().padStart(2, '0')}`
}

/** BGM team totals summed from the player rows (exported for the R data feed). */
export function aggregatePlayerSide(rows: PlayerStat[]) {
  return rows.reduce(
    (acc, p) => {
      acc.assists += p.assists
      acc.shotAttempts += p.shotAttempts
      acc.deflections += p.deflections
      acc.passAttempts += p.passAttempts
      acc.passCompletions += p.passCompletions
      acc.possession += p.possession
      acc.blockedShots += p.blockedShots
      acc.takeaways += p.takeaways
      acc.giveaways += p.giveaways
      acc.interceptions += p.interceptions
      acc.shGoals += p.shGoals
      acc.saves += p.saves ?? 0
      acc.goalsAgainst += p.goalsAgainst ?? 0
      acc.shotsAgainst += p.shotsAgainst ?? 0
      acc.faceoffWins += p.faceoffWins
      acc.faceoffLosses += p.faceoffLosses
      return acc
    },
    {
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
      saves: 0,
      goalsAgainst: 0,
      shotsAgainst: 0,
      faceoffWins: 0,
      faceoffLosses: 0,
    },
  )
}

/** Opponent team totals summed from the opponent player rows. */
export function aggregateOpponentSide(rows: OpponentPlayerStat[]) {
  return rows.reduce(
    (acc, p) => {
      acc.assists += p.assists
      acc.shotAttempts += p.shotAttempts
      acc.deflections += p.deflections
      acc.passAttempts += p.passAttempts
      acc.passCompletions += p.passCompletions
      acc.possession += p.possession
      acc.blockedShots += p.blockedShots
      acc.takeaways += p.takeaways
      acc.giveaways += p.giveaways
      acc.interceptions += p.interceptions
      acc.shGoals += p.shGoals
      acc.saves += p.saves ?? 0
      acc.goalsAgainst += p.goalsAgainst ?? 0
      acc.shotsAgainst += p.shotsAgainst ?? 0
      acc.faceoffWins += p.faceoffWins
      acc.faceoffLosses += p.faceoffLosses
      return acc
    },
    {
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
      saves: 0,
      goalsAgainst: 0,
      shotsAgainst: 0,
      faceoffWins: 0,
      faceoffLosses: 0,
    },
  )
}

/**
 * Faceoffs won by each side, replacing the old `Face Off %` row — two counts
 * duel honestly on a share bar, where two percentages that always sum to 100
 * only restated the bar's own geometry.
 *
 * BOTH numbers come from ONE side's counters: every draw BGM lost is a draw
 * the opponent won, so `bgm.faceoffLosses` IS the opponent's win count. EA's
 * two per-player counter sets disagree on 25 of 199 stored matches — usually
 * by a draw or two, occasionally wildly (match 12 records 3 BGM draws against
 * the opponent roster's 49) — and mixing them would produce a pair whose sum
 * is neither side's actual number of draws. Deriving both from ours also keeps
 * this row an exact decomposition of the FO% shown elsewhere on the site,
 * which `matches.faceoff_pct` computes the same way.
 *
 * Falls back to the opponent's counters, mirrored, on the handful of matches
 * where our side recorded no draws at all.
 */
export function faceoffsWon(
  bgm: { faceoffWins: number; faceoffLosses: number },
  opp: { faceoffWins: number; faceoffLosses: number },
): { us: number; them: number } | null {
  if (bgm.faceoffWins + bgm.faceoffLosses > 0)
    return { us: bgm.faceoffWins, them: bgm.faceoffLosses }
  if (opp.faceoffWins + opp.faceoffLosses > 0)
    return { us: opp.faceoffLosses, them: opp.faceoffWins }
  return null
}

function faceoffRow(
  bgm: { faceoffWins: number; faceoffLosses: number },
  opp: { faceoffWins: number; faceoffLosses: number },
): BoxScoreRow | null {
  const won = faceoffsWon(bgm, opp)
  return won === null ? null : row('Faceoffs Won', won.us, won.them)
}

function row(label: string, us: number, them: number): BoxScoreRow {
  return { label, us: us.toString(), them: them.toString() }
}

function pctRow(
  label: string,
  us: number | null,
  them: number | null,
  hockeyPct = false,
): BoxScoreRow | null {
  if (us === null && them === null) return null
  // `pct()` values are 0–100; formatSavePct takes a 0–1 fraction.
  const fmt = (n: number | null) =>
    n === null ? null : hockeyPct ? formatSavePct(n / 100) : `${n.toFixed(1)}%`
  return { label, us: fmt(us) ?? '—', them: fmt(them) }
}

function passPctRow(
  label: string,
  usC: number,
  usA: number,
  themC: number,
  themA: number,
): BoxScoreRow | null {
  if (usA <= 0 && themA <= 0) return null
  const us = usA > 0 ? `${((usC / usA) * 100).toFixed(1)}%` : '—'
  const them = themA > 0 ? `${((themC / themA) * 100).toFixed(1)}%` : null
  return { label, us, them }
}

function timeRow(label: string, us: number | null, them: number | null): BoxScoreRow | null {
  if (us === null && them === null) return null
  return {
    label,
    us: us !== null ? formatSeconds(us) : '—',
    them: them !== null ? formatSeconds(them) : null,
  }
}

function powerPlayRow(
  label: string,
  usG: number | null,
  usO: number | null,
  themG: number | null,
  themO: number | null,
): BoxScoreRow | null {
  if ((usO ?? 0) <= 0 && (themO ?? 0) <= 0) return null
  return {
    label,
    us: `${(usG ?? 0).toString()}/${(usO ?? 0).toString()}`,
    them: `${(themG ?? 0).toString()}/${(themO ?? 0).toString()}`,
  }
}

function pct(numerator: number, denominator: number): number | null {
  if (denominator <= 0) return null
  return (numerator / denominator) * 100
}

function nonEmptyRow(row: BoxScoreRow | null): row is BoxScoreRow {
  if (row === null) return false
  const empty = (v: string | null) => v === null || v === '0' || v === '0.0%' || v === '.000'
  return !(empty(row.us) && empty(row.them))
}

function nonNullable<T>(value: T | null): value is T {
  return value !== null
}
