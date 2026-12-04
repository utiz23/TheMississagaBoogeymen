// Front office limits (step 1). Every default of design 5, 6, 9 and 10 lives in this one object,
// so a change of a number is a change of one line. No imports: this file is safe on any side.
// Pure data. Nothing here reads a clock, a database or the environment.

export const FO_LIMITS = Object.freeze({
  // --- Range, offers, ladder (design 5) ---
  /** The range is F x (1 - rangePct) to F x (1 + rangePct) (5.2). */
  rangePct: 0.15,
  /** Cap hits are rounded to this step, in dollars (5.2). */
  capStep: 25_000,
  /** The contract rules' lowest cap hit, in dollars (5.2; `MIN_CAP_HIT` in the web app's size.ts). */
  minCapHit: 850_000,
  /** The contract rules' highest cap hit, in dollars (5.2; `MAX_CAP_HIT` in size.ts). */
  maxCapHit: 20_800_000,
  /** An entry-level deal never pays more than this, in dollars (5.2; `ELC_MAX_CAP_HIT` in size.ts). */
  elcMaxCapHit: 1_000_000,
  /** Shortest and longest term, in seasons (5.2). */
  minSeasons: 1,
  maxSeasons: 7,
  /** Ray's opening offer is this share of his ceiling C (5.4). */
  openingShare: 0.92,
  /** Each season longer than the fair term T lowers the accepted cap hit by this share of F; each shorter raises it (5.3). */
  termStepPct: 0.02,
  /** Each good will point moves the ceiling by this share of F (5.4, 5.6). */
  goodwillStepPct: 0.02,
  /** The coach's word (-1, 0, +1) moves the ceiling by this share of F (5.4). */
  coachStepPct: 0.02,
  /** Good will points are clamped to this range (5.6). */
  goodwillMin: -3,
  goodwillMax: 3,
  /** A talk starts with this much patience (6.5). */
  patienceStart: 3,
  /** A later wild ask, or the same ask again with no new reason, costs this much patience (6.5). */
  patienceAskCost: 1,
  /** Strong abuse (swearing, a vulgar name, several insults) costs this much patience; severe ends the talk at once (6.5). */
  patienceStrongAbuseCost: 2,
  /** Mild abuse (plain name-calling, e.g. "useless clown") costs this much patience (operator 2026-12-03: "2 yes"). */
  patienceMildAbuseCost: 1,
  /** At this patience (or lower) Ray posts the final offer and Hal may close the talk (6.5). */
  patienceFinalAt: 1,
  /** Rounds per talk (6.4, 9). The settings row can lower or raise it; this is the default. */
  roundCap: 8,
  /** Ray gives the final offer (C) after this many rounds (5.4). */
  finalOfferRound: 4,
  /** A valid reason closes this share of the gap between Ray's offer and C (5.4). */
  moveShare: 0.5,

  // --- Money (design 9) ---
  /** Model spend per talk, in USD (default of the settings row). */
  talkCapUsd: 1.25,
  /** Model spend per month for the whole front office, in USD (default of the settings row). */
  monthCapUsd: 10,
  /** A new talk needs the month's news spend under this share of NEWS_MONTHLY_LIMIT_USD. */
  newTalkLimitShare: 0.8,
  /** A running talk needs the month's news spend under this share of NEWS_MONTHLY_LIMIT_USD. */
  runningTalkLimitShare: 0.95,

  // --- Time (design 6, 7) ---
  /** The deadline is the season's ends_at minus this many hours (7.4). */
  deadlineLeadHours: 24,
  /** A talk opens only when now is at least this many hours before the deadline (6.2). */
  minHoursBeforeDeadline: 12,
  /** One Sully line after this many hours of silence after an offer (6.5, 7.3). */
  silenceNudgeHours: 24,
  /** After this many hours of silence the talk is `idle` (6.5). */
  idleHours: 72,

  // --- Goals (design 10) ---
  /** A goal window is this many counted games... (10.1) */
  goalGames: 8,
  /** ...or this many days, whichever comes first (10.1). */
  goalDays: 21,
  /** Fewer counted games than this at the window end: the goal is void (10.3). */
  goalMinGames: 3,
  /** A new check-in for a player at most every this many days (10.2). */
  goalIntervalDays: 14,
  /** At most this many goals per player per season (10.2). */
  goalsPerSeason: 3,
  /** A counter-proposal is accepted from this multiple of the proposal... (10.2) */
  goalCounterLo: 0.8,
  /** ...up to this multiple (10.2). */
  goalCounterHi: 1.3,
  /** A goal is `partly` at this share of the target or better (10.3). */
  goalPartlyShare: 0.9,
  /** Hal sets goals for deals of this cap hit or more, in dollars (10.1). */
  halDealCapHit: 10_000_000,
  /** A production goal's target is the player's own number for the window plus this share (10.2). */
  goalUpliftPct: 0.05,
  /** A save percentage goal adds this to his own save percentage (a fraction: 0.005 = half a point); 5% of .900 would be out of reach (10.2). */
  goalSavePctUplift: 0.005,
  /** Bunk's position goal needs a second position in this share of the player's games or more (10.2). */
  goalRoleShare: 0.25,
  /** Bunk's games-played goal needs the player to have played this share of the club's games or less (10.2, my call). */
  goalAttendanceMax: 0.875,
} as const)

/**
 * Every state of a negotiation (design 6.3, 8.3, 8.4). The F3 migration CHECK uses this exact list.
 * Keep the order; a test pins it.
 */
export const FO_STATES = [
  'open',
  'offered',
  'accepted',
  'executed',
  'ended',
  'parked',
  'frozen',
  'cancelled',
  'blocked',
  'blocked_stale',
  'reversed',
  'overridden',
  'idle',
] as const

export type NegotiationState = (typeof FO_STATES)[number]
