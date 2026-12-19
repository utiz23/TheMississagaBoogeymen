// Today's skater game score, moved unchanged from apps/web/src/lib/match-recap.ts so the worker
// can use it too. Pure: no database, no clock.

export interface ScoreFactor {
  label: string
  /** Raw stat value (integer or decimal). */
  value: number
  /** Weight applied to produce contribution. */
  weight: number
  /** value × weight — positive helps, negative hurts. */
  contribution: number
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

/** The bonus for a win, added to every player on the winning side. */
export const WIN_BONUS = 1.0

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

/** Today's score: the factors added up, plus the win bonus when the player's side won. */
export function todaySkaterScore(p: SkaterScoreInput, won: boolean): number {
  const sum = skaterBreakdown(p).reduce((s, fac) => s + fac.contribution, 0)
  return won ? sum + WIN_BONUS : sum
}
