import { formatUsdShort } from './checks.ts'
import {
  FO_LINES,
  goalWords,
  ppgWords,
  rateWords,
  type FoBrief,
  type FoDealFact,
  type FoLineKey,
} from './prompts.ts'
import type { FoSpeaker } from './voices.ts'

/**
 * The fixed lines (plan task F8): what is posted when the writer fails (two bad lines, a model
 * error, a spend stop) and for every situation that must not use a model (money out, safety,
 * the deadline). A template holds only numbers the brief allows, and passes `lineProblems` like any
 * model line: a test runs every template of every speaker and key through the check, for both
 * press levels.
 *
 * One entry per (key, speaker). A template returns null when the brief lacks the data it needs
 * (an offer, a cap sheet, a goal); the writer then posts nothing rather than a half line.
 * Several variants are allowed; `seed` picks one (the caller passes the round number).
 */

type Variants = (b: FoBrief) => readonly string[] | null

// ── the "why" sentences (talk v2): the player's own numbers, a goal, the term, the push ─────────

const statNum = (b: FoBrief, x: number): string =>
  b.facts.stats?.kind === 'savePct' ? rateWords(x) : ppgWords(x)

/** The player's own numbers this season against his career, as Ray says it; null when there are none. */
function statsSentence(b: FoBrief): string | null {
  const st = b.facts.stats
  if (st === undefined) return null
  const now = statNum(b, st.now)
  const usual = statNum(b, st.usual)
  const what = st.kind === 'ppg' ? 'points a game' : 'save percentage'
  if (st.direction === 'level') {
    return st.kind === 'ppg'
      ? `You are level with your career pace, ${now} ${what}.`
      : `Your save percentage is level with your career, ${now}.`
  }
  const word = st.direction === 'down' ? 'lower' : 'higher'
  return st.kind === 'ppg'
    ? `Your points a game are ${word} this season, ${now} against ${usual} for your career, and that is in my number.`
    : `Your save percentage is ${word} this season, ${now} against ${usual} for your career, and that is in my number.`
}

function goalSentence(b: FoBrief): string | null {
  if (b.facts.goalEffect === 'up') return 'The goal you met this season counts for you.'
  if (b.facts.goalEffect === 'down') return 'The goal you did not reach this season counts too.'
  return null
}

/** The goal sentence when Ray speaks to the agent ABOUT the player: only from the facts. */
function gmGoalSentence(b: FoBrief): string | null {
  if (b.facts.goalEffect === 'up') return 'The goal he met this season counts for him.'
  if (b.facts.goalEffect === 'down') return 'The goal he did not reach this season counts too.'
  if (b.facts.goalOpen === true) return 'He has a season goal open, and I am watching it.'
  return null
}

/** The first reason Ray can give for the number: his own numbers, else a season goal. */
const whySentence = (b: FoBrief): string | null => statsSentence(b) ?? goalSentence(b)

const TERM_SENTENCE = 'A shorter deal pays more a season.'
const termSentence = (b: FoBrief): string | null =>
  b.facts.termTrade === true ? TERM_SENTENCE : null

/** Where the two deals are when they are not posted under the line (talk v2 fix). */
export const DEALS_ABOVE_SENTENCE = 'Both deals are still above.'
const aboveSentence = (b: FoBrief): string | null => (b.dealsAbove ? DEALS_ABOVE_SENTENCE : null)

/** The push: one sentence of the patience cue (never the word, never a count). */
function patienceSentence(b: FoBrief): string | null {
  const p = b.facts.patience
  if (p === undefined) return null
  if (p.level === 'warn') {
    return p.why === 'repeat'
      ? `Same number, no new reason: give me one or take a deal ${b.dealsAbove ? 'above' : 'below'}, or I bring in Hal.`
      : 'That number is out of reach, and one more like it brings in Hal.'
  }
  return p.why === 'repeat'
    ? "I've told you why: give me a reason or take one of the two deals."
    : 'That number is not on the table, so take one of the two deals or give me a real reason.'
}

/**
 * The push of the neutral hold (after a failed AI turn): the same warning before Hal, in words
 * that speak of the number only. The ladder counts "the same ask again" and "an ask far out"; it
 * cannot tell whether he gave a reason, so the line does not say that he gave none.
 */
function neutralPush(b: FoBrief): string | null {
  const p = b.facts.patience
  if (p === undefined) return null
  if (p.level === 'warn') {
    return p.why === 'repeat'
      ? 'That is the same number again, and if we keep circling I bring in Hal.'
      : 'That number is out of reach, and one more like it brings in Hal.'
  }
  return p.why === 'repeat'
    ? 'That is the same number again, and my offer does not move for it.'
    : 'That number is not on the table, and my offer does not move for it.'
}

const REASON_SENTENCES: Readonly<Record<string, string>> = {
  goal_met: 'The goal you met counts for you.',
  contract_year: 'It is your contract year, and that counts.',
  stat_cited: 'Your numbers back you up.',
  comparable_asked: 'Your comparison holds.',
  term_trade: 'The term you offered changes the price.',
}

/** Why Ray moved: the reason the code checked, in one sentence. */
function reasonSentence(b: FoBrief): string | null {
  if (b.reasonKeys.length === 0) return null
  if (b.reasonKeys.length > 1) return 'Those reasons check out.'
  return REASON_SENTENCES[b.reasonKeys[0] ?? ''] ?? null
}

/** Sentences joined into one line of at most three. */
const lineOf = (...parts: (string | null)[]): string =>
  parts
    .filter((x): x is string => x !== null)
    .slice(0, 3)
    .join(' ')

const n = (b: FoBrief): string => b.playerName

const seasons = (k: number): string => `${String(k)} ${k === 1 ? 'season' : 'seasons'}`

/** "$4M a season for 3 seasons" */
function offerPhrase(b: FoBrief): string | null {
  if (b.offer === null) return null
  return `${formatUsdShort(b.offer.capHit)} a season for ${seasons(b.offer.seasons)}`
}

const withOffer =
  (f: (b: FoBrief, offer: string) => readonly string[]): Variants =>
  (b) => {
    const o = offerPhrase(b)
    return o === null ? null : f(b, o)
  }

const typeWord = (t: string): string => t

function dealLine(label: string, d: FoDealFact): string | null {
  if (d.who === 'anonymous') return null
  const left = d.seasonsLeft === undefined ? '' : `, ${seasons(d.seasonsLeft)} left`
  const last = d.lastSeasonLabel === undefined ? '' : `, last season ${d.lastSeasonLabel}`
  return `${label}: ${typeWord(d.contractType)}, ${formatUsdShort(d.capHit)} a season${left}${last}.`
}

const goalOf = (b: FoBrief): string | null =>
  b.facts.goal === undefined ? null : goalWords(b.facts.goal)

const withGoal =
  (f: (b: FoBrief, goal: string) => readonly string[]): Variants =>
  (b) => {
    const g = goalOf(b)
    return g === null ? null : f(b, g)
  }

const SEVERE: Variants = () => [
  'That is over the line. These talks are over. Your current deal stands.',
]

type Table = Partial<Record<FoLineKey, Partial<Record<FoSpeaker, Variants>>>>

export const FO_TEMPLATES: Table = {
  // ── Ray, in a talk ─────────────────────────────────────────────────────
  opening: {
    ray: (b) =>
      b.offer === null
        ? null
        : [
            lineOf(
              `${n(b)}, I want you here.`,
              whySentence(b) ?? 'Here is what I can do.',
              termSentence(b) ?? 'Pick the deal that suits you.',
            ),
            lineOf(
              `I want you here, ${n(b)}.`,
              whySentence(b) ?? 'These are my numbers for you.',
              termSentence(b) ?? 'Pick the deal that suits you.',
            ),
          ],
  },
  // FIX-G: Ray opens at the current deal when he can pay it; these two say why he cannot quite.
  opening_max: {
    ray: (b) =>
      b.offer === null
        ? null
        : [
            lineOf(
              `${n(b)}, I want you here.`,
              'The first deal below is as close to your current deal as I can go.',
              whySentence(b) ?? termSentence(b),
            ),
            lineOf(
              `I want you here, ${n(b)}.`,
              'I can go as far as the first deal below, as close to your current deal as I can get.',
              whySentence(b) ?? termSentence(b),
            ),
          ],
  },
  opening_above: {
    ray: (b) =>
      b.offer === null
        ? null
        : [
            lineOf(
              `Your numbers don't support your current deal, ${n(b)}.`,
              whySentence(b) ?? 'What they support is below.',
              termSentence(b) ?? 'What they support is below.',
            ),
            lineOf(
              `${n(b)}, your numbers don't support your current deal.`,
              'What they support is below.',
              whySentence(b) ?? termSentence(b),
            ),
          ],
  },
  // talk v2: the exchange before the opening offer
  gm_sully: {
    sully: (b) => {
      const st = b.facts.stats
      if (st === undefined) {
        return [
          `Ray, ${n(b)} wants to stay and has earned a serious look. Put a serious offer in front of him.`,
          `Ray, my client wants to stay. Give ${n(b)} an offer that shows you want him.`,
        ]
      }
      const now = statNum(b, st.now)
      const usual = statNum(b, st.usual)
      const what = st.kind === 'ppg' ? 'points a game' : 'save percentage'
      if (st.direction === 'down') {
        return [
          `Ray, I will be straight with you: ${n(b)} is at ${now} ${what} this season against ${usual} for his career. A down year. The career is what speaks for him.`,
          `Ray, this season is lower for ${n(b)}, ${now} ${what} against ${usual} over his career. I will not hide it. I will ask you to weigh the whole career.`,
        ]
      }
      if (st.direction === 'up') {
        return [
          `Ray, look at ${n(b)}: ${now} ${what} this season against ${usual} for his career. He is having a strong year. Put that in front of him.`,
          `Ray, ${n(b)} is up on his career, ${now} ${what} against ${usual}. That should show in your offer.`,
        ]
      }
      return [
        `Ray, ${n(b)} is right on his career line, ${now} ${what} against ${usual}. He is steady. Give him the credit.`,
        `Ray, steady and reliable: ${n(b)} sits at ${now} ${what}, level with his career. Put a serious offer in front of him.`,
      ]
    },
  },
  // Talk v2 fix: Ray answers Sully's point about the numbers, in one or two sentences. A goal is
  // named only when the facts carry one (met, missed or open); Ray speaks ABOUT the player here.
  gm_ray: {
    ray: (b) => {
      const st = b.facts.stats
      const goal = gmGoalSentence(b)
      // With a goal to name, the answer is one sentence and the goal the second.
      const two = (opener: string, point: string, joined: string): string =>
        goal === null ? `${opener} ${point}` : `${joined} ${goal}`
      if (st === undefined) {
        return [
          two('I hear you, Sully.', 'He will see my numbers in a moment.', 'I hear you, Sully.'),
          two('Understood, Sully.', 'The offer is coming.', 'Understood, Sully.'),
        ]
      }
      if (st.direction === 'down') {
        return [
          two(
            'I see it, Sully.',
            'The down year is in my number, and so is the career.',
            'The down year is in my number, Sully, and so is the career.',
          ),
          two(
            'I will not argue with the numbers, Sully.',
            'This season weighs on the offer, and the career weighs with it.',
            'This season weighs on the offer, Sully, and the career weighs with it.',
          ),
        ]
      }
      if (st.direction === 'up') {
        return [
          two(
            'I see it, Sully.',
            'A strong season counts, and it is in my number.',
            'A strong season counts, Sully, and it is in my number.',
          ),
          two(
            'Good year, Sully.',
            'It is in my number.',
            'Good year, Sully, and it is in my number.',
          ),
        ]
      }
      return [
        two(
          'I see it, Sully.',
          'Steady is worth something to me.',
          'Steady is worth something to me, Sully.',
        ),
        two(
          'Understood, Sully.',
          'He is on his career line, and I weigh that.',
          'He is on his career line, Sully, and I weigh that.',
        ),
      ]
    },
  },
  gm_sully_close: {
    sully: () => [
      'Then put it in front of him, Ray. We will read it carefully.',
      'Fine, Ray. Put the offer in front of him and we will see what it says.',
    ],
  },
  hold: {
    ray: (b) => {
      if (b.offer === null) return null
      // The third sentence: the push (Ray says his time is short), else the reason for the number.
      const extra = patienceSentence(b) ?? whySentence(b)
      // The term changed: the number moved with it, so the offer does not "stand" (FIX-F).
      if (b.termChanged) {
        const cap = formatUsdShort(b.offer.capHit)
        const term = seasons(b.offer.seasons)
        return [
          lineOf(`For ${term}, my offer is ${cap} a season.`, 'Walk me through it.', extra),
          lineOf(`Over ${term}, I can do ${cap} a season.`, `Give me a reason, ${n(b)}.`, extra),
        ]
      }
      const o = offerPhrase(b)
      if (o === null) return null
      // The deals did not change and are not posted again: the last sentence points up to them.
      // With a reason or a push to say, the opener gives way (three sentences at most).
      const above = aboveSentence(b)
      if (above !== null && extra !== null) {
        return [
          lineOf(`My offer stands at ${o}.`, extra, above),
          lineOf(`The offer stays at ${o}.`, extra, above),
        ]
      }
      return [
        lineOf(`That's a number, not an argument.`, `My offer stands at ${o}.`, extra ?? above),
        lineOf(`Walk me through it, ${n(b)}.`, `The offer stays at ${o}.`, extra ?? above),
      ]
    },
  },
  // Live fixes 1: the hold after a failed AI turn (talk v3). Neutral: it judges nothing the player
  // said (he may have made a real argument that the fixed ladder cannot read). The warning before
  // Hal stays, in words that say only what code knows (the number), not what his reasons are worth.
  hold_neutral: {
    ray: (b) => {
      if (b.offer === null) return null
      const tail = neutralPush(b) ?? aboveSentence(b)
      // The term changed: the number moved with it, so the offer does not "stand" (FIX-F).
      if (b.termChanged) {
        const cap = formatUsdShort(b.offer.capHit)
        const term = seasons(b.offer.seasons)
        return [
          lineOf(
            `Let me look at that, ${n(b)}.`,
            `For ${term}, my offer is ${cap} a season.`,
            tail,
          ),
          lineOf(
            `I hear you, ${n(b)}, and I will look at it.`,
            `Over ${term}, I can do ${cap} a season.`,
            tail,
          ),
        ]
      }
      const o = offerPhrase(b)
      if (o === null) return null
      return [
        lineOf(`Let me look at that, ${n(b)}.`, `My offer stands at ${o}.`, tail),
        lineOf(`I hear you, ${n(b)}, and I will look at it.`, `The offer stays at ${o}.`, tail),
      ]
    },
  },
  move: {
    ray: withOffer((b, o) => [
      lineOf(`You made a case, ${n(b)}.`, `I can come up to ${o}.`, reasonSentence(b)),
      lineOf('That is a fair point.', `I can move to ${o}.`, reasonSentence(b)),
    ]),
  },
  final: {
    ray: withOffer((b, o) => {
      const above = aboveSentence(b)
      const push = patienceSentence(b)
      if (above !== null) {
        return [
          lineOf(`That is as far as I go: ${o}.`, push ?? 'It will not move.', above),
          lineOf(`My best and last number is ${o}.`, push ?? 'It stays there.', above),
        ]
      }
      return [
        lineOf(`That is as far as I go: ${o}.`, 'It will not move.', push),
        lineOf(`My best and last number is ${o}.`, 'It stays there.', push),
      ]
    }),
  },
  agree: {
    ray: () => [
      'That works for me. The term sheet is below. Read it, and press Accept if you want it.',
      'I can live with that. Look at the term sheet below, and press Accept when you are ready.',
    ],
  },
  walk: {
    ray: (b) => [
      `Understood, ${n(b)}. These talks are over for this season. Your current deal stands.`,
    ],
  },
  press_accept: {
    ray: (b) => [
      `Typing it does not make it so, ${n(b)}. Press the Accept button on the term sheet.`,
      'Words in this thread do not count. Press Accept on the term sheet.',
    ],
  },
  parked: {
    ray: () => ['The last offer stands. Press Accept when you want it.'],
  },
  ended: {
    ray: (b) => [`The talks are over for this season, ${n(b)}. Your current deal stands.`],
  },
  frozen: {
    ray: () => ['The front office has paused these talks. Nothing moves until they reopen.'],
  },
  idle: {
    ray: (b) => {
      const when = b.facts.deadlineLabel
      return [
        when === undefined
          ? `I will park this talk, ${n(b)}. You can write here any time and we pick it up again.`
          : `I will park this talk, ${n(b)}. You can write here any time before ${when} and we pick it up again.`,
      ]
    },
  },
  blocked: {
    ray: (b) => [
      `The term sheet cannot be used, ${n(b)}. These talks are over for this season. Your current deal stands.`,
    ],
  },
  aborted: {
    ray: (b) => [
      `The front office has closed these talks, ${n(b)}. Your current deal stands. You can open new talks any time with /deal.`,
    ],
  },
  reopened: {
    ray: (b) => [
      `The front office has cleared your talks for this season, ${n(b)}. This thread is closed. You can open new talks any time with /deal.`,
    ],
  },
  severe: {
    ray: SEVERE,
    dot: () => [
      'That is over the line. I am finished here. The talks are over and your current deal stands.',
    ],
    bunk: () => [
      'That is over the line. We are finished here. The talks are over and your current deal stands.',
    ],
    sully: (b) => [
      `That is over the line, ${n(b)}. I will not continue. The talks are over and your current deal stands.`,
    ],
  },

  // ── Dot ────────────────────────────────────────────────────────────────
  cap_ok: {
    dot: (b) => {
      const c = b.facts.cap
      if (c === undefined) return null
      return [
        `That puts us at ${formatUsdShort(c.payroll)}. Cap is ${formatUsdShort(c.cap)}. Fine.`,
      ]
    },
  },
  cap_blocked: {
    dot: (b) => {
      const c = b.facts.cap
      if (c?.overBy === undefined) return null
      const when = c.seasonLabel === undefined ? '' : ` in ${c.seasonLabel}`
      return [
        `No. That puts us at ${formatUsdShort(c.payroll)}${when}. Cap is ${formatUsdShort(c.cap)}, ${formatUsdShort(c.overBy)} over.`,
      ]
    },
  },
  compare: {
    dot: (b) => {
      const deals = (b.facts.deals ?? []).flatMap((d) => {
        const line = dealLine(
          d.who === 'own' ? 'Yours' : d.who === 'named' ? (d.name ?? '') : '',
          d,
        )
        return line === null ? [] : [line]
      })
      return deals.length === 0 ? null : [deals.join(' ')]
    },
  },

  // ── Hal ────────────────────────────────────────────────────────────────
  close_talk: {
    hal: () => ['I have heard enough. Ray, give him your final number.'],
  },
  toast: {
    hal: (b) => [`A toast to ${n(b)}. The Boogeymen are built on players like this.`],
  },

  // ── Sully ──────────────────────────────────────────────────────────────
  final_advice: {
    sully: (b) => [`That is the best number in the room, ${n(b)}. I would take it.`],
  },
  nudge: {
    sully: () => ['My client is thinking. Ray, hold the number.'],
  },
  agent_round: {
    sully: withOffer((_b, o) => [
      `Ray, I hear ${o}. My client is a generational talent. Let me put the case differently.`,
    ]),
  },
  addressed: {
    sully: (b) => [
      `I am on it, ${n(b)}. Tell me what speaks for you: a goal you met, your contract year, your numbers, or a shorter deal. I will push Ray on it.`,
      `I hear you, ${n(b)}. Give me your best reason: a goal you met, your contract year, your numbers, or a different term. I will take it to Ray.`,
    ],
  },
  // Live fixes 1: Sully was due to back his client's argument and his card line failed. He stands
  // behind the argument. He does not ask for a reason: the client just gave one.
  case_backup: {
    sully: (b) => [
      `Ray, you heard ${n(b)}. That is a real reason, and I stand behind it. Give him a straight answer.`,
      `${n(b)} made his point, Ray, and I am with him on it. Answer the point, not only the number.`,
    ],
  },
  step_back: {
    sully: (b) => [`Understood, ${n(b)}. You speak for yourself. I will be here when it matters.`],
  },
  deadline: {
    sully: withOffer((b, o) => [`Sully Price, for ${n(b)}: we take the standing offer. ${o}.`]),
  },

  // ── goals ──────────────────────────────────────────────────────────────
  goal_pitch: {
    ray: withGoal((b, g) => [
      `${n(b)}, here is your target: ${g}. Press Accept, or name your own number.`,
    ]),
    hal: withGoal((b, g) => [
      `${n(b)}, I expect results. Your target: ${g}. Press Accept, or name your own number.`,
    ]),
    bunk: withGoal((b, g) => [
      `Here is your job, ${n(b)}: ${g}. Press Accept, or name your own number.`,
    ]),
  },
  goal_met: {
    ray: (b) => [`You said you would do it, ${n(b)}, and you did. That counts.`],
    hal: (b) => [`Splendid, ${n(b)}. That is what a champion does.`],
    bunk: () => ['Good. Do it again tomorrow.'],
  },
  goal_partly: {
    ray: (b) => [`Close, ${n(b)}. Not quite there, but I saw the work.`],
    hal: (b) => [`Almost, ${n(b)}. Almost does not hang banners.`],
    bunk: () => ['Close. Close does not win games.'],
  },
  goal_missed: {
    ray: (b) => [`You did not get there this time, ${n(b)}. We will set another.`],
    hal: (b) => [`I expected more, ${n(b)}. Try again.`],
    bunk: (b) => [`Not good enough, ${n(b)}. What is going to change?`],
  },
  goal_missed_soft: {
    ray: () => ['Not this time. We set another.'],
    hal: (b) => [`Not this time, ${n(b)}. There is always the next one.`],
    bunk: (b) => [`Not this time. We set another. Keep competing, ${n(b)}.`],
  },
  goal_too_soft: {
    ray: (b) => [`That is too soft, ${n(b)}. Give me a harder number.`],
  },
  goal_reminder: {
    ray: (b) => [
      `Still thinking about that target, ${n(b)}? Press Accept, or name your own number.`,
    ],
    hal: (b) => [`${n(b)}, I am waiting. Press Accept, or name your own number.`],
    bunk: (b) => [`${n(b)}, the target is waiting. Press Accept, or name your own number.`],
  },

  goal_expired: {
    ray: (b) => [
      `I am taking this goal off the table, ${n(b)}. It costs you nothing. I may set another later.`,
    ],
    hal: (b) => [`${n(b)}, no answer, so the goal is off the table. There is no penalty.`],
    bunk: (b) => [`The goal is off the table, ${n(b)}. No penalty. Keep competing.`],
  },
  goal_void: {
    ray: (b) => [
      `There were too few games to count, ${n(b)}. The goal is closed with no result and no penalty.`,
    ],
    hal: (b) => [`Not enough games, ${n(b)}, so the goal is closed. No result and no penalty.`],
    bunk: (b) => [`Not enough games to count, ${n(b)}. The goal is closed. No penalty.`],
  },

  // ── after the deal ─────────────────────────────────────────────────────
  announce: {
    ray: withOffer((b, o) => [`We have a deal. ${n(b)} is signed at ${o}.`]),
  },
  override: {
    ray: withOffer((b, o) => [
      `After a long talk with ownership, here is where we landed for ${n(b)}: ${o}.`,
    ]),
  },
  undo: {
    ray: (b) => [`After a review, the front office has put ${n(b)}'s earlier deal back in place.`],
  },
}

/**
 * The fixed line for a brief, or null when the table has none for this speaker and key, or the
 * brief lacks the data the line needs. `seed` picks a variant (modulo the number of variants).
 */
export function templateLine(b: FoBrief, seed = 0): string | null {
  const make = FO_TEMPLATES[b.key]?.[b.speaker]
  if (make === undefined) return null
  const variants = make(b)
  if (variants === null || variants.length === 0) return null
  const i = ((Math.trunc(seed) % variants.length) + variants.length) % variants.length
  return variants[i] ?? null
}

/** Every variant of a brief's template (for tests that run each one through the checks). */
export function templateVariants(b: FoBrief): readonly string[] {
  return FO_TEMPLATES[b.key]?.[b.speaker]?.(b) ?? []
}

/** Keys and speakers that have a template: every (key, speaker) of `FO_LINES` must have one. */
export function templatePairs(): [FoLineKey, FoSpeaker][] {
  return (Object.keys(FO_LINES) as FoLineKey[]).flatMap((k) =>
    FO_LINES[k].speakers.map((s): [FoLineKey, FoSpeaker] => [k, s]),
  )
}

/**
 * The sentence that ends a talk after a deal line (task clear-endings). The announce, override and
 * undo lines say what was done; this says the talks are over and what the player has now. It is
 * added by code to the line that was written (a model line or the template), after the checks.
 */
export const FO_CLOSERS: Partial<Record<FoLineKey, string>> = {
  announce: 'The deal is live and these talks are closed.',
  override: 'The new deal is live and these talks are closed.',
  undo: 'These talks are closed for this season.',
}

/** The line with its closing sentence; the line itself when its key has none. */
export function withCloser(key: FoLineKey, line: string): string {
  const closer = FO_CLOSERS[key]
  return closer === undefined ? line : `${line} ${closer}`
}
