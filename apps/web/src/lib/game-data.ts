import type { Match } from '@eanhl/db'
import {
  aggregateOpponentSide,
  aggregatePlayerSide,
  buildPossessionEdge,
  describeDtwWeights,
  DTW_WEIGHT_SETS,
  faceoffsWon,
  type OpponentPlayerStat,
  type PlayerStat,
} from './match-recap.ts'

/**
 * Machine-readable game data for the public read-only feed (`/api/v1/games`)
 * and the JSON block embedded in each game page (`<script id="game-data">`).
 *
 * Built for R (`jsonlite::fromJSON`): one flat object per game, every field
 * always present, `bgm_*` / `opp_*` pairs, numbers as numbers. `null` means
 * "not recorded", never "zero" — unlike the page, which hides all-zero rows.
 * The values are the same ones the game page shows (same sources, same
 * faceoff rule, same Deserve-to-Win function), so the two never disagree.
 *
 * Only data the public game pages already show. Bump `FEED_VERSION` and the
 * `/api/v1` path if a field is renamed or removed; adding fields is fine.
 */
export const FEED_VERSION = 1

const LOCAL_TZ = 'America/Edmonton'

export interface GameSummary {
  game_id: number
  title: string
  mode: '6s' | '3s' | null
  /** Game end, ISO 8601 UTC. */
  played_at: string
  /** Game end as a club-local calendar date (America/Edmonton), YYYY-MM-DD. */
  played_date: string
  /** WIN, LOSS, OTL (overtime loss) or DNF (did not finish). */
  result: Match['result']
  finals: boolean
  opponent: string
  opponent_club_id: string
  goals_for: number
  goals_against: number
  url: string
}

/** One side's team stats. `null` = the source did not record it. */
type SideFields<P extends string> = Record<
  `${P}_${
    | 'goals'
    | 'assists'
    | 'shots'
    | 'shot_attempts'
    | 'deflections'
    | 'pp_goals'
    | 'pp_chances'
    | 'faceoffs_won'
    | 'pass_attempts'
    | 'pass_completions'
    | 'possession_sec'
    | 'time_on_attack_sec'
    | 'hits'
    | 'blocked_shots'
    | 'takeaways'
    | 'interceptions'
    | 'sh_goals'
    | 'giveaways'
    | 'penalty_minutes'
    | 'saves'
    | 'goals_allowed'
    | 'shots_faced'}`,
  number | null
>

export type GameDetail = GameSummary &
  SideFields<'bgm'> &
  SideFields<'opp'> & {
    bgm_was_home: boolean | null
    /** BGM faceoff % stored on the match (0-100); the Deserve-to-Win input. */
    faceoff_pct_stored: number | null
    /** Deserve-to-Win score for BGM (0-100, one decimal), as on the page; null when hidden. */
    dtw_bgm: number | null
    /** Weights used for this game's score (they change when an input is missing). */
    dtw_weight_shots: number | null
    dtw_weight_toa: number | null
    dtw_weight_faceoffs: number | null
    dtw_weight_hits: number | null
  }

export function localDate(d: Date): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: LOCAL_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d)
}

export function buildGameSummary(match: Match, titleSlug: string, finals: boolean): GameSummary {
  return {
    game_id: match.id,
    title: titleSlug,
    mode: match.gameMode,
    played_at: match.playedAt.toISOString(),
    played_date: localDate(match.playedAt),
    result: match.result,
    finals,
    opponent: match.opponentName,
    opponent_club_id: match.opponentClubId,
    goals_for: match.scoreFor,
    goals_against: match.scoreAgainst,
    url: `/api/v1/games/${match.id.toString()}`,
  }
}

export function buildGameDetail(
  match: Match,
  titleSlug: string,
  finals: boolean,
  bgmRows: PlayerStat[],
  oppRows: OpponentPlayerStat[],
): GameDetail {
  const bgm = aggregatePlayerSide(bgmRows)
  const opp = aggregateOpponentSide(oppRows)
  // A side with no player rows has no player-derived totals at all.
  const bgmP = <T>(v: T): T | null => (bgmRows.length > 0 ? v : null)
  const oppP = <T>(v: T): T | null => (oppRows.length > 0 ? v : null)
  // Goalie totals: missing (not zero) when the other team shot but this
  // side's goalie rows faced nothing — the usual case for opponent goalies.
  const bgmGoalie = bgmRows.length > 0 && (bgm.shotsAgainst > 0 || match.shotsAgainst === 0)
  const oppGoalie = oppRows.length > 0 && (opp.shotsAgainst > 0 || match.shotsFor === 0)
  const fo = faceoffsWon(bgm, opp)
  const edge = buildPossessionEdge(match)

  return {
    ...buildGameSummary(match, titleSlug, finals),
    bgm_was_home: match.bgmWasHome,

    bgm_goals: match.scoreFor,
    opp_goals: match.scoreAgainst,
    bgm_assists: bgmP(bgm.assists),
    opp_assists: oppP(opp.assists),
    bgm_shots: match.shotsFor,
    opp_shots: match.shotsAgainst,
    bgm_shot_attempts: bgmP(bgm.shotAttempts),
    opp_shot_attempts: oppP(opp.shotAttempts),
    bgm_deflections: bgmP(bgm.deflections),
    opp_deflections: oppP(opp.deflections),
    bgm_pp_goals: match.ppGoals,
    opp_pp_goals: match.ppGoalsAgainst,
    bgm_pp_chances: match.ppOpportunities,
    opp_pp_chances: match.ppOpportunitiesAgainst,
    bgm_sh_goals: bgmP(bgm.shGoals),
    opp_sh_goals: oppP(opp.shGoals),

    bgm_faceoffs_won: fo?.us ?? null,
    opp_faceoffs_won: fo?.them ?? null,
    bgm_pass_attempts: bgmP(bgm.passAttempts),
    opp_pass_attempts: oppP(opp.passAttempts),
    bgm_pass_completions: bgmP(bgm.passCompletions),
    opp_pass_completions: oppP(opp.passCompletions),
    bgm_possession_sec: bgmP(bgm.possession),
    opp_possession_sec: oppP(opp.possession),
    bgm_time_on_attack_sec: match.timeOnAttack,
    opp_time_on_attack_sec: match.timeOnAttackAgainst,

    bgm_hits: match.hitsFor,
    opp_hits: match.hitsAgainst,
    bgm_blocked_shots: bgmP(bgm.blockedShots),
    opp_blocked_shots: oppP(opp.blockedShots),
    bgm_takeaways: bgmP(bgm.takeaways),
    opp_takeaways: oppP(opp.takeaways),
    bgm_interceptions: bgmP(bgm.interceptions),
    opp_interceptions: oppP(opp.interceptions),
    bgm_giveaways: bgmP(bgm.giveaways),
    opp_giveaways: oppP(opp.giveaways),
    // The worker stores 0 PIM as null (transform.ts), so null here is 0.
    bgm_penalty_minutes: match.penaltyMinutes ?? 0,
    opp_penalty_minutes: match.penaltyMinutesAgainst ?? 0,

    bgm_saves: bgmGoalie ? bgm.saves : null,
    opp_saves: oppGoalie ? opp.saves : null,
    bgm_goals_allowed: bgmGoalie ? bgm.goalsAgainst : null,
    opp_goals_allowed: oppGoalie ? opp.goalsAgainst : null,
    bgm_shots_faced: bgmGoalie ? bgm.shotsAgainst : null,
    opp_shots_faced: oppGoalie ? opp.shotsAgainst : null,

    faceoff_pct_stored: match.faceoffPct !== null ? parseFloat(match.faceoffPct) : null,
    dtw_bgm: edge?.bgmRaw ?? null,
    dtw_weight_shots: edge?.weights.shots ?? null,
    dtw_weight_toa: edge?.weights.toa ?? null,
    dtw_weight_faceoffs: edge?.weights.faceoff ?? null,
    dtw_weight_hits: edge?.weights.hits ?? null,
  }
}

/**
 * JSON for an inline `<script type="application/json">`. Opponent names are
 * typed by other players, so `<` is escaped: a name with `</script>` in it
 * cannot close the tag.
 */
export function inlineJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c')
}

/** Field descriptions served at `/api/v1` (a data dictionary for the report). */
export const FIELD_NOTES: Record<string, string> = {
  game_id: 'Site game id (the number in /games/<id>).',
  title: 'Game edition slug, e.g. nhl26, nhl27.',
  mode: '6s = 6 against 6, 3s = 3 against 3.',
  played_at: 'Game end time, ISO 8601 UTC.',
  played_date: 'Game end date in club time (America/Edmonton).',
  result: 'WIN, LOSS, OTL (overtime loss) or DNF (did not finish).',
  finals: 'true when the game is part of a Club Finals run.',
  'bgm_* / opp_*': 'The Boogeymen / the opponent. null = not recorded (never used for zero).',
  goals_for: 'Boogeymen goals (same as bgm_goals).',
  shots: 'Shots on goal.',
  shot_attempts: 'All shot attempts (on goal, missed, blocked).',
  pp_goals: 'Power-play goals; pp_chances = power-play opportunities.',
  faceoffs_won:
    'Draws won, both from the Boogeymen counters (the page row). Can differ from faceoff_pct_stored.',
  possession_sec: 'Puck possession, seconds (sum of the player rows).',
  time_on_attack_sec: 'Time with the puck in the attacking zone, seconds (team value).',
  penalty_minutes: 'Penalty minutes.',
  'saves / goals_allowed / shots_faced':
    "Goalie totals. Usually null for opponents: EA rarely records the opponent goalie's numbers.",
  faceoff_pct_stored: 'Boogeymen faceoff % stored on the match; the Deserve-to-Win input.',
  dtw_bgm:
    'Deserve-to-Win score for the Boogeymen, 0-100. Weighted shares of shots, time on attack and faceoffs; null when the game has no shots.',
  'dtw_weight_*': `Weights used for this game, as fractions (0.7 = 70%). All inputs: ${describeDtwWeights(DTW_WEIGHT_SETS.full)}. No FO%: ${describeDtwWeights(DTW_WEIGHT_SETS.noFaceoff)}. No TOA: ${describeDtwWeights(DTW_WEIGHT_SETS.noToa)}. Neither: ${describeDtwWeights(DTW_WEIGHT_SETS.shotsOnly)}. dtw_weight_hits is always 0. Changed 2026-12-06 (before: 0.40/0.30/0.20/0.10 shots/TOA/faceoffs/hits).`,
}
