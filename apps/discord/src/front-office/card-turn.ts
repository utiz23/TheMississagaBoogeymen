import {
  FO_LIMITS,
  dealOptions,
  type Abuse,
  type DealTerms,
  type Decision,
  type FoClubSeason,
  type FoPlayer,
  type Intent,
  type NegotiationRow,
  type ReasonKey,
  type Snapshot,
  type TurnRow,
} from '@eanhl/db/front-office'
import { fencedAnswer } from '../news/prompts.ts'
import type { ModelCall } from '../news/writer.ts'
import { textNumbers, type FoProblem } from './checks.ts'
import type { FoBotId } from './config.ts'
import { buildDossier, dossierGoalSetters } from './cards/dossier.ts'
import { loadDossierBundle, type DossierSource } from './cards/dossier-load.ts'
import {
  journalOf,
  journalText,
  renderJournal,
  summarizeIfLong,
  type Journal,
  type JournalLine,
  type JournalSummary,
} from './cards/journal.ts'
import { limitFor, offerBreaches, talkLimits, type TalkLimits } from './cards/limits.ts'
import { characterCards } from './cards/load.ts'
import { rayTurn, sideLine, type RayAnswer, type RayFail } from './cards/ray-turn.ts'
import { replyProblems } from './cards/reply-check.ts'
import { raySystem, sideSystem } from './cards/system.ts'
import {
  cardPrompt,
  renderRayTaskCard,
  renderSideTaskCard,
  type ReferenceMove,
} from './cards/task-card.ts'
import { optionsDue, type Rt, type TalkHistory, type TurnCtx } from './turn.ts'

/**
 * Talk v3, the card-based turn: what Ray, Sully and Hal say in one turn is decided by AI calls that
 * read cards (character card, player dossier, interaction journal, task card). Code keeps the hard
 * limits (`cards/limits.ts`), the text checks (`cards/reply-check.ts`), the money gate and every
 * state change. This file makes the texts and Ray's decision; `turn.ts` stores and posts them.
 */

/** The most messages of Ray per talk that an AI call may write (a spend stop; the talk is parked after). */
export const DEFAULT_MAX_AI_TURNS = 14

/** Sully backs a player's argument at most this often per talk (he always answers when he is called). */
export const SULLY_CASE_LINES = 2

// ── what the cards of one turn are ─────────────────────────────────────────

export interface TurnCards {
  dossier: string
  journal: Journal
  /** Every number the dossier states: a reply may carry these. */
  numbers: number[]
  /** Who set the season goals of the dossier (`ray`, `hal`, `bunk`): a reply names no other setter. */
  goalSetters: string[]
}

export interface LoadCardsArgs {
  rt: Rt
  talk: NegotiationRow
  player: FoPlayer
  name: string
  season: FoClubSeason
  turns: readonly TurnRow[]
  hist: TalkHistory
}

/** Builds the dossier (from the database) and the journal (from the stored turns) of one turn. */
export async function loadTurnCards(a: LoadCardsArgs): Promise<TurnCards> {
  const { rt, talk, hist } = a
  const bundle = await loadDossierBundle({
    src: rt.deps.store as DossierSource,
    player: a.player,
    name: a.name,
    season: a.season,
    snapshotInputs: talk.snapshot.inputs,
    talk: {
      mode: talk.mode,
      turns: hist.turnCount,
      table: hist.latestOptions ?? (hist.offers.at(-1) === undefined ? [] : hist.offers.slice(-1)),
      sheetOpen: talk.state === 'offered' && talk.sheet !== null ? talk.sheet.terms : null,
      latestAsk: hist.latestAsk,
      finalGiven: hist.finalGiven,
      rudeMessages: hist.rude,
    },
    now: rt.deps.now(),
    onError: (part, err) => {
      rt.deps.log(
        `[frontoffice] talk ${String(talk.id)}: dossier part "${part}" not read (${err instanceof Error ? err.message : String(err)})`,
      )
    },
  })
  const dossier = buildDossier(bundle)
  return {
    dossier,
    journal: journalOf(a.turns),
    numbers: [...textNumbers(dossier)],
    goalSetters: dossierGoalSetters(bundle),
  }
}

// ── Sully and Hal ──────────────────────────────────────────────────────────

/** Words that make a message an argument and not only a number or a question. */
const CASE_WORDS =
  /\b(?:because|since|deserve[sd]?|earn(?:ed|s)?|worth|needs?\s+me|without\s+me|i\s+play|i'?m\s+playing|i\s+(?:am|was)\s+(?:playing|moved)|position|defen[cs]e(?:man)?|d-?man|forward|cent(?:er|re)|wing(?:er)?|goalie|points?|ppg|goals?|assists?|saves?|record|wins?|team|carry|carried|contract\s+year|unfair|fair)\b/i

/**
 * True when the player's message makes a case: a reason the intent reader found, or a sentence of
 * some length with an argument word. A bare number or a short question is no case.
 */
export function makesCase(text: string, intent: Pick<Intent, 'reasons'>): boolean {
  // A trade of term for money is a counter-offer, not an argument.
  if (intent.reasons.some((r) => r.kind !== 'term_trade')) return true
  const words = text
    .trim()
    .split(/\s+/)
    .filter((w) => w !== '')
  return words.length >= 8 && CASE_WORDS.test(text)
}

export type SullyPre = 'agent' | 'addressed' | 'case'

/**
 * A number the player wrote himself (a streak, an average at one position) is not in the dossier.
 * Sully may carry it to Ray, but only as his client's word.
 */
const CLIENT_NUMBER =
  'A hockey number he wrote himself that the dossier does not hold is his claim: say it only as his ("he tells me ...", "my client says ...").'

const SULLY_JOBS: Readonly<Record<SullyPre | 'advice' | 'opening', (name: string) => string>> = {
  agent: (n) =>
    `You speak for ${n} in this talk (he asked you to). He just wrote the message below. Put his point to Ray in your own words, with his best fact from the dossier. ${CLIENT_NUMBER} One to three sentences.`,
  addressed: (n) =>
    `${n} just called on you in the message below. Answer him in one or two sentences as his agent, and put his best point to Ray. ${CLIENT_NUMBER} If the dossier speaks against his point, say what his best ground is instead.`,
  case: (n) =>
    `${n} just gave Ray a reason in the message below. Back HIS reason: put it to Ray in your own words, as the agent who believes his client, and press Ray to answer it. ${CLIENT_NUMBER} Add the fact of the dossier that supports him when there is one; if the dossier speaks against his point, say what his best ground is instead. Leave his money and his term to him and Ray. One or two sentences.`,
  advice: (n) =>
    `Ray just gave his final offer (the last lines of the journal). Give ${n} your honest advice in one or two sentences: is it time to take one of the deals? You state no number.`,
  opening: (n) =>
    `The talk opens now. Before ${n} is asked anything, make his case to Ray in two or three sentences: his best facts from the dossier, or an honest word about a down year and what still speaks for him. If you speak of a season goal, name the person the dossier says set it. Speak to Ray. Name no deal.`,
}

const HAL_JOB =
  'Ray asked you to step in: this talk goes in circles. Say one short thing that ends the circling, and tell Ray to put his last offer on the table. One or two sentences.'

export interface SideArgs {
  rt: Rt
  c: TurnCtx
  cards: TurnCards
  speaker: Extract<FoBotId, 'sully' | 'hal'>
  job: string
  /** Lines said earlier in this turn (not stored yet): the speaker sees them after the journal. */
  pending: readonly JournalLine[]
  /** The player's message of this turn (data), or null. */
  text: string | null
  call: ModelCall
}

function pendingBlock(pending: readonly JournalLine[]): string {
  if (pending.length === 0) return ''
  return [
    '',
    'This turn so far:',
    ...pending.map((l) => `- ${l.who === 'player' ? 'Player' : l.who}: "${l.text}"`),
  ].join('\n')
}

/** One card-based line of Sully or Hal; null when no usable line came (the caller uses a template). */
export async function cardSideLine(a: SideArgs): Promise<string | null> {
  const { rt, c, cards } = a
  const system = sideSystem(a.speaker, rt.deps.cards ?? characterCards())
  const user = cardPrompt({
    dossier: cards.dossier,
    journal: `${renderJournal(cards.journal, false)}${pendingBlock(a.pending)}`,
    taskCard: renderSideTaskCard(a.job),
    message: a.text === null ? null : fencedAnswer(a.text),
    closing: 'Task: answer with {"reply": "..."}.',
  })
  return sideLine({
    system,
    user,
    call: a.call,
    record: rt.record,
    gate: rt.gateFor(c.talk.id),
    spend: { kind: 'talk', refId: c.talk.id },
    check: (reply) =>
      replyProblems(reply, {
        speaker: a.speaker,
        allowedNumbers: cards.numbers,
        allowedNames: [c.name, ...c.askedNames],
        rosterNames: c.rosterNames,
        pressLevel: c.player.pressLevel,
        goalSetters: cards.goalSetters,
        ...(a.text === null ? {} : { playerText: a.text }),
      }),
    // Which check stopped the line (codes only): the next live fault is read from the log.
    onFail: (why, codes) => {
      rt.deps.log(
        `[frontoffice] talk ${String(c.talk.id)}: the card line of ${a.speaker} gave nothing usable (${failWords(why, codes)})`,
      )
    },
  })
}

/** "bad_answer: number_not_allowed, per_point" for a log line. Codes only, never a word of the line. */
export function failWords(why: string, codes: readonly string[]): string {
  return codes.length === 0 ? why : `${why}: ${codes.join(', ')}`
}

export const sullyJob = (kind: keyof typeof SULLY_JOBS, name: string): string =>
  SULLY_JOBS[kind](name)
export const halJob = (): string => HAL_JOB

// ── from Ray's answer to a decision ────────────────────────────────────────

/** The reference move of the task card: what the fixed ladder decided, as Ray's JSON. */
export function referenceOf(ladder: Decision): ReferenceMove {
  const offers =
    ladder.stance === 'agree'
      ? ladder.offer === null
        ? []
        : [ladder.offer]
      : ladder.stance === 'reply_only' || ladder.stance === 'close'
        ? []
        : (ladder.options ?? (ladder.offer === null ? [] : [ladder.offer]))
  return { offers, final: ladder.stance === 'final', bringInHal: ladder.halLine }
}

/**
 * True when Ray's first deal gives the player what he asked for at that term, so code posts the
 * term sheet at once: the deal is exactly his ask (an ask above Ray's standing offer, of this or an
 * earlier message), or he asked in THIS message for no more than the standing offer and Ray names
 * that offer.
 */
export function meetsAsk(first: DealTerms, limits: TalkLimits, askedNow: boolean): boolean {
  const lim = limitFor(limits, first.seasons)
  const ask = lim?.ask ?? null
  if (lim === null || ask === null || ask > lim.max) return false
  if (ask > lim.floor) return first.capHit === ask
  return askedNow && first.capHit === lim.floor
}

export interface AnswerDecisionInput {
  answer: Pick<RayAnswer, 'offers' | 'final' | 'bringInHal'>
  /** The limits BEFORE this turn's offers. */
  limits: TalkLimits
  snap: Snapshot
  goodwill: number
  coach: -1 | 0 | 1
  hist: Pick<TalkHistory, 'offers' | 'shown' | 'latestOptions' | 'finalGiven' | 'halSpoke'>
  /** The fixed ladder's decision of this turn: its patience count and checked reasons are kept. */
  ladder: Decision
  /** The player's ask of this message (cap hit named), or null. */
  askNow: { capHit: number; seasons?: number } | null
  /** The message names terms (an ask or a counter). */
  carries: boolean
}

/**
 * Ray's checked answer as the `Decision` the rest of the turn works with. The offers were made
 * legal before (`checkOffers`). One deal gets its second deal from the term rule (`dealOptions`),
 * held under the limits of its own term.
 */
export function decisionFromAnswer(a: AnswerDecisionInput): Decision {
  const { answer, limits, hist, ladder } = a
  const last = hist.offers.at(-1) ?? null
  const table = hist.latestOptions ?? []
  const first = answer.offers[0]
  const numbers = new Set<number>()
  if (a.askNow !== null) {
    numbers.add(a.askNow.capHit)
    if (a.askNow.seasons !== undefined) numbers.add(a.askNow.seasons)
  }
  const base = {
    patienceDelta: ladder.patienceDelta,
    ...(ladder.patienceWhy === undefined ? {} : { patienceWhy: ladder.patienceWhy }),
    halLine: answer.bringInHal && !hist.halSpoke,
  }
  const finish = (
    stance: Decision['stance'],
    offer: DealTerms | null,
    options: DealTerms[] | undefined,
    reasonKeys: ReasonKey[],
  ): Decision => {
    for (const o of [...(offer === null ? [] : [offer]), ...(options ?? [])]) {
      numbers.add(o.capHit)
      numbers.add(o.seasons)
    }
    return {
      stance,
      offer,
      reasonKeys,
      allowedNumbers: [...numbers],
      sullyLine: stance === 'final' && !hist.finalGiven ? 'final_advice' : 'none',
      ...base,
      ...(last !== null && offer !== null && offer.seasons !== last.seasons
        ? { termChanged: true }
        : {}),
      ...(options === undefined ? {} : { options }),
    }
  }
  if (first === undefined) {
    const stance = answer.final ? 'final' : a.carries ? 'hold' : 'reply_only'
    return finish(stance, last, table.length > 1 ? [...table] : undefined, [])
  }
  if (meetsAsk(first, limits, a.askNow !== null))
    return finish('agree', first, undefined, ladder.reasonKeys)
  let options: DealTerms[]
  if (answer.offers.length >= 2) options = answer.offers.slice(0, 2)
  else {
    options = dealOptions({
      snap: a.snap,
      goodwill: a.goodwill,
      coach: a.coach,
      offer: first,
      offers: hist.offers,
      shown: hist.shown,
    })
    const second = options[1]
    if (second !== undefined) {
      // The term rule's second deal never passes the limits of its own term (his ask there, Ray's maximum).
      const lim = limitFor(limits, second.seasons)
      const capped: DealTerms =
        lim === null ? second : { ...second, capHit: Math.min(second.capHit, lim.top) }
      options = offerBreaches([first, capped], limits).length === 0 ? [first, capped] : [first]
    }
  }
  const moved = options.some((o) => o.capHit > (limitFor(limits, o.seasons)?.floor ?? o.capHit))
  const stance = answer.final ? 'final' : moved ? 'move' : a.carries ? 'hold' : 'reply_only'
  return finish(stance, first, options, moved ? ladder.reasonKeys : [])
}

/**
 * The fixed ladder's decision, held under the hard limits of talk v3. The ladder's own offer obeys
 * them by its rules. Its second deal (the term rule) can pass the player's ask at that second term:
 * it is capped there, and dropped if it still breaks a limit. So the fallback after a failed AI call
 * obeys the same limits as an AI answer.
 */
export function ladderWithinLimits(d: Decision, limits: TalkLimits): Decision {
  const [first, second] = d.options ?? []
  if (first === undefined || second === undefined) return d
  const lim = limitFor(limits, second.seasons)
  const capped: DealTerms =
    lim === null
      ? second
      : { ...second, capHit: Math.max(lim.floor, Math.min(second.capHit, lim.top)) }
  const options = offerBreaches([capped], limits).length === 0 ? [first, capped] : [first]
  return {
    ...d,
    options,
    allowedNumbers: [
      ...new Set([...d.allowedNumbers, ...options.flatMap((o) => [o.capHit, o.seasons])]),
    ],
  }
}

// ── the turn ───────────────────────────────────────────────────────────────

const REASON_WORDS: Readonly<Record<ReasonKey, string>> = {
  goal_met: 'he met a season goal',
  contract_year: 'this is the last season of his deal',
  term_trade: 'he offers another term for other money',
  stat_cited: 'the stat he quoted matches his record',
  comparable_asked: 'he pointed at a teammate who is on the cap sheet',
}

export interface CardTurnInput {
  rt: Rt
  c: TurnCtx
  talk: NegotiationRow
  player: FoPlayer
  season: FoClubSeason
  turns: readonly TurnRow[]
  hist: TalkHistory
  /** The player's message. */
  text: string
  intent: Intent
  abuse: Abuse
  /** What the fixed ladder decided for this message: the reference, and the fallback. */
  ladder: Decision
  goodwill: number
  coach: -1 | 0 | 1
  verified: readonly ReasonKey[]
  /** The negotiating round this message is. */
  round: number
  /** Patience after this message (the ladder's count). */
  patience: number
  /** Sully speaks before Ray this turn, and why; null when he does not. */
  sully: SullyPre | null
  maxAiTurns: number
}

export interface CardTurnResult {
  /** Ray's decision; null when his call gave nothing usable (the caller keeps the ladder's). */
  decision: Decision | null
  /** Ray's reply; null with no decision. */
  reply: string | null
  /** Ray's private reason. */
  reason: string
  why: RayFail | null
  /** With `why`: the check codes of the last answer that failed (which check stopped the turn). */
  codes: string[]
  calls: number
  /** Sully's line before Ray; null when he says nothing or his call failed and no template is due. */
  sully: string | null
  /** True when Sully was due but his card line failed: the caller posts his template. */
  sullyTemplate: boolean
  /** A newer summary of the older turns, to store with this turn; null when none was made. */
  summary: JournalSummary | null
  /** What the AI read, for the admin page. */
  seen: { dossier: string; journal: string }
  cards: TurnCards
}

/** The ask as the limits read it: an illegal term counts for the term of Ray's latest offer. */
export function askForLimits(
  askNow: { capHit: number; seasons?: number } | null,
  latest: { capHit: number; seasons?: number } | null,
): { capHit: number; seasons?: number } | null {
  const ask = askNow ?? latest
  if (ask === null) return null
  const s = ask.seasons
  const legal =
    s !== undefined && Number.isInteger(s) && s >= FO_LIMITS.minSeasons && s <= FO_LIMITS.maxSeasons
  return legal ? { capHit: ask.capHit, seasons: s } : { capHit: ask.capHit }
}

export async function cardTurn(a: CardTurnInput): Promise<CardTurnResult> {
  const { rt, c, talk, hist, text, intent, ladder } = a
  const cards = await loadTurnCards({
    rt,
    talk,
    player: a.player,
    name: c.name,
    season: a.season,
    turns: a.turns,
    hist,
  })
  // An over-long journal is summarized first (the fast model), so every call of this turn is short.
  const summary = await summarizeIfLong({
    journal: cards.journal,
    call: rt.deps.fastCall,
    record: rt.record,
    gate: rt.gateFor(talk.id),
    spend: { kind: 'talk', refId: talk.id },
  })
  if (summary !== null) cards.journal = { entries: cards.journal.entries, summary }

  const pending: JournalLine[] = []
  let sully: string | null = null
  let sullyTemplate = false
  if (a.sully !== null) {
    sully = await cardSideLine({
      rt,
      c,
      cards,
      speaker: 'sully',
      job: sullyJob(a.sully, c.name),
      pending,
      text,
      call: rt.deps.call,
    })
    if (sully === null) sullyTemplate = true
    else pending.push({ who: 'sully', text: journalText(sully) })
  }

  const askNow =
    (intent.kind === 'ask' || intent.kind === 'counter') && intent.terms?.capHit !== undefined
      ? {
          capHit: intent.terms.capHit,
          ...(intent.terms.seasons === undefined ? {} : { seasons: intent.terms.seasons }),
        }
      : null
  const carries = intent.kind === 'ask' || intent.kind === 'counter'
  const limits = talkLimits({
    snap: talk.snapshot,
    goodwill: a.goodwill,
    coach: a.coach,
    offers: hist.offers,
    shown: hist.shown,
    latestAsk: askForLimits(askNow, hist.latestAsk),
  })
  const table = hist.latestOptions ?? []
  const known = rt.blocks.get(talk.id)
  const ahead = sully === null && !sullyTemplate ? 0 : 1
  const unchangedDue = optionsDue({
    options: table,
    shown: hist.latestOptions,
    seq: hist.optionPosts,
    known,
    ahead,
    stance: 'hold',
    finalShown: hist.finalShown,
  })
  const taskCard = renderRayTaskCard({
    job: `Answer ${c.name}'s new message, and decide what is on the table after it.`,
    limits,
    table,
    round: a.round,
    aiTurns: hist.aiTurns,
    aiTurnCap: a.maxAiTurns,
    patience: a.patience,
    patienceStart: FO_LIMITS.patienceStart,
    patienceNote:
      ladder.patienceWhy === 'repeat'
        ? 'It fell now: the same number again with no new reason.'
        : ladder.patienceWhy === 'wild'
          ? 'It fell now: another ask far outside what the club can pay.'
          : null,
    abuse: a.abuse,
    finalGiven: hist.finalGiven,
    halSpoke: hist.halSpoke,
    verified: a.verified.map((k) => REASON_WORDS[k]),
    reference: referenceOf(ladder),
    block: table.length < 2 ? 'none' : unchangedDue ? 'below' : 'above',
    spokeBefore: sully === null ? [] : ['Sully'],
  })
  const user = cardPrompt({
    dossier: cards.dossier,
    journal: `${renderJournal(cards.journal, true)}${pendingBlock(pending)}`,
    taskCard,
    message: fencedAnswer(text),
    closing:
      'Task: answer with the JSON object: "reply", "offers", "final", "bringInHal", "reason".',
  })
  const baseNumbers = [
    ...cards.numbers,
    ...table.flatMap((o) => [o.capHit, o.seasons]),
    ...hist.offers.flatMap((o) => [o.capHit, o.seasons]),
    ...(hist.latestAsk === null ? [] : [hist.latestAsk.capHit, hist.latestAsk.seasons]),
    ...(askNow === null ? [] : [askNow.capHit, askNow.seasons]),
    intent.terms?.seasons,
  ].filter((n): n is number => n !== undefined)
  const decide = (answer: Pick<RayAnswer, 'offers' | 'final' | 'bringInHal'>): Decision =>
    decisionFromAnswer({
      answer,
      limits,
      snap: talk.snapshot,
      goodwill: a.goodwill,
      coach: a.coach,
      hist,
      ladder,
      askNow,
      carries,
    })
  const check = (reply: string, offers: readonly DealTerms[]): FoProblem[] => {
    const d = decide({ offers: [...offers], final: false, bringInHal: false })
    const due = optionsDue({
      options: d.options,
      shown: hist.latestOptions,
      seq: hist.optionPosts,
      known,
      ahead,
      stance: d.stance,
      finalShown: hist.finalShown,
    })
    return replyProblems(reply, {
      speaker: 'ray',
      allowedNumbers: [...baseNumbers, ...d.allowedNumbers],
      allowedNames: [c.name, ...c.askedNames],
      rosterNames: c.rosterNames,
      pressLevel: c.player.pressLevel,
      playerText: text,
      goalSetters: cards.goalSetters,
      dealsAbove: (d.options?.length ?? 0) > 1 && !due,
    })
  }
  const res = await rayTurn({
    system: raySystem(rt.deps.cards ?? characterCards()),
    user,
    limits,
    call: rt.deps.rayCall ?? rt.deps.call,
    record: rt.record,
    gate: rt.gateFor(talk.id),
    spend: { kind: 'talk', refId: talk.id },
    check,
  })
  const seen = { dossier: cards.dossier, journal: renderJournal(cards.journal, true) }
  if (!res.ok) {
    return {
      decision: null,
      reply: null,
      reason: '',
      why: res.why,
      codes: res.codes,
      calls: res.calls,
      sully,
      sullyTemplate,
      summary,
      seen,
      cards,
    }
  }
  return {
    decision: decide(res.answer),
    reply: res.answer.reply,
    reason: res.answer.reason,
    why: null,
    codes: [],
    calls: res.calls,
    sully,
    sullyTemplate,
    summary,
    seen,
    cards,
  }
}

// ── the opening ────────────────────────────────────────────────────────────

const FAIR_HINT = 'Your first deal is your opening number.'
const OPENING_HINT: Readonly<Record<string, string>> = {
  current: 'Your first deal is at his current pay.',
  max: 'Your first deal is as close to his current deal as you can go, and it is below his current pay: say why, with his record.',
  above:
    'Your first deal is below his current deal, because his record does not support the current one: say so kindly, with his record.',
  fair: FAIR_HINT,
}

export interface CardOpeningInput {
  rt: Rt
  c: TurnCtx
  talk: NegotiationRow
  player: FoPlayer
  season: FoClubSeason
  /** The opening deals (code-made): the offer first. */
  options: readonly DealTerms[]
  /** How the opening offer was found (`openingPlan`). */
  kind: string
  goodwill: number
  coach: -1 | 0 | 1
}

export interface CardOpeningResult {
  /** Sully's case for his client; null: post his template. */
  sully: string | null
  /** Ray's answer and his opening words; null: post his template. */
  ray: string | null
  reason: string
  calls: number
  seen: { dossier: string; journal: string }
}

/**
 * The opening exchange of a talk, written by AI from the cards: Sully makes his client's case,
 * then Ray answers him and presents the opening deals. The deals are code's (the opening rule):
 * whatever the model returns as offers is ignored here.
 */
export async function cardOpening(a: CardOpeningInput): Promise<CardOpeningResult> {
  const { rt, c, talk } = a
  const first = a.options[0]
  const hist: TalkHistory = {
    offers: first === undefined ? [] : [first],
    wildSoFar: 0,
    prevAsk: null,
    usedReasons: new Set(),
    nudged: false,
    latestAsk: null,
    turnCount: 0,
    lastSullyTurn: null,
    shown: a.options.slice(1),
    optionPosts: 0,
    latestOptions: [...a.options],
    finalShown: false,
    why: null,
    aiTurns: 0,
    finalGiven: false,
    halSpoke: false,
    rude: 0,
    sullyCases: 0,
  }
  const cards = await loadTurnCards({
    rt,
    talk,
    player: a.player,
    name: c.name,
    season: a.season,
    turns: [],
    hist,
  })
  const pending: JournalLine[] = []
  const sully = await cardSideLine({
    rt,
    c,
    cards,
    speaker: 'sully',
    job: sullyJob('opening', c.name),
    pending,
    text: null,
    call: rt.deps.call,
  })
  if (sully !== null) pending.push({ who: 'sully', text: journalText(sully) })
  const limits = talkLimits({
    snap: talk.snapshot,
    goodwill: a.goodwill,
    coach: a.coach,
    offers: hist.offers,
    shown: hist.shown,
    latestAsk: null,
  })
  const taskCard = renderRayTaskCard({
    job: `The talk opens. ${sully === null ? '' : 'Sully just made his case (see "This turn so far"): answer his point in one sentence. '}Then present your opening deals to ${c.name} in one to three sentences: speak to him, and say with his own record why the first deal is what it is. ${OPENING_HINT[a.kind] ?? FAIR_HINT} A shorter deal pays more a season. The deals are fixed for this turn.`,
    limits,
    table: a.options,
    tableFixed: true,
    round: 1,
    aiTurns: 0,
    aiTurnCap: rt.deps.config.maxAiTurns ?? DEFAULT_MAX_AI_TURNS,
    patience: FO_LIMITS.patienceStart,
    patienceStart: FO_LIMITS.patienceStart,
    patienceNote: null,
    abuse: 'none',
    finalGiven: false,
    halSpoke: false,
    verified: [],
    reference: null,
    block: a.options.length > 1 ? 'below' : 'none',
    spokeBefore: sully === null ? [] : ['Sully'],
  })
  const journalMd = renderJournal(cards.journal, true)
  const res = await rayTurn({
    system: raySystem(rt.deps.cards ?? characterCards()),
    user: cardPrompt({
      dossier: cards.dossier,
      journal: `${journalMd}${pendingBlock(pending)}`,
      taskCard,
      message: null,
      closing:
        'Task: answer with the JSON object: "reply", "offers" (empty), "final", "bringInHal", "reason".',
    }),
    limits,
    tableFixed: true,
    call: rt.deps.rayCall ?? rt.deps.call,
    record: rt.record,
    gate: rt.gateFor(talk.id),
    spend: { kind: 'talk', refId: talk.id },
    check: (reply) =>
      replyProblems(reply, {
        speaker: 'ray',
        allowedNumbers: [...cards.numbers, ...a.options.flatMap((o) => [o.capHit, o.seasons])],
        allowedNames: [c.name],
        rosterNames: c.rosterNames,
        pressLevel: c.player.pressLevel,
        goalSetters: cards.goalSetters,
      }),
  })
  return {
    sully,
    ray: res.ok ? res.answer.reply : null,
    reason: res.ok ? res.answer.reason : '',
    calls: res.calls + 1,
    seen: { dossier: cards.dossier, journal: journalMd },
  }
}
