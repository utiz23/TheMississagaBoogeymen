import { formatUsdShort } from './checks.ts'
import { FO_LINES, goalWords, type FoBrief, type FoDealFact, type FoLineKey } from './prompts.ts'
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
    ray: withOffer((b, o) => [
      `I want you here, ${n(b)}. At the right number: ${o}. Sully is here for you.`,
      `${n(b)}, I want you here. My offer is ${o}. Sully Price is in the room for you.`,
    ]),
  },
  // FIX-G: Ray opens at the current deal when he can pay it; these two say why he cannot quite.
  opening_max: {
    ray: withOffer((b, o) => [
      `I want you here, ${n(b)}. ${o} is as close to your current deal as I can go. Sully is here for you.`,
      `${n(b)}, I want you here. I can go as far as ${o}, as close to your current deal as I can get. Sully Price is in the room for you.`,
    ]),
  },
  opening_above: {
    ray: withOffer((b, o) => [
      `Your numbers don't support your current deal, ${n(b)}. What they support: ${o}. Sully is here for you.`,
      `${n(b)}, your numbers don't support your current deal. What they support: ${o}. Sully Price is in the room for you.`,
    ]),
  },
  hold: {
    ray: (b) => {
      if (b.offer === null) return null
      // The term changed: the number moved with it, so the offer does not "stand" (FIX-F).
      if (b.termChanged) {
        const cap = formatUsdShort(b.offer.capHit)
        const term = seasons(b.offer.seasons)
        return [
          `For ${term}, my offer is ${cap} a season. Walk me through it.`,
          `Over ${term}, I can do ${cap} a season. Give me a reason, ${n(b)}.`,
        ]
      }
      const o = offerPhrase(b)
      return o === null
        ? null
        : [
            `That's a number, not an argument. My offer stands at ${o}.`,
            `Walk me through it, ${n(b)}. The offer stays at ${o}.`,
          ]
    },
  },
  move: {
    ray: withOffer((b, o) => [
      `You made a case, ${n(b)}. I can come up to ${o}.`,
      `That is a fair point. I can move to ${o}.`,
    ]),
  },
  final: {
    ray: withOffer((_b, o) => [
      `That is as far as I go: ${o}. It will not move.`,
      `My best and last number is ${o}. It stays there.`,
    ]),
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
      `I am on it, ${n(b)}. Ray moves for reasons he can check: a goal you met, your contract year, your numbers, or a shorter deal. Tell him one and I will push.`,
      `I hear you, ${n(b)}. Give Ray something he can check: a goal you met, your contract year, your numbers, or a different term. I will back you.`,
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
