import {
  FO_LIMITS,
  decide,
  goodwillOf,
  rangeOf,
  sheetHash,
  sheetOf,
  validateSheet,
  type Abuse,
  type Decision,
  type DealTerms,
  type FoPlayer,
  type FoSettings,
  type Intent,
  type NegotiationRow,
  type OwnStats,
  type ReasonKey,
  type Sheet,
  type Snapshot,
  type TurnRow,
} from '@eanhl/db/front-office'
import { seasonsLeftOf } from '@eanhl/db/news'
import type { ModelCall } from '../news/writer.ts'
import {
  OFFLIMITS_LOG,
  SCREEN_SCHEMA,
  parseScreen,
  screenPrompt,
  screenText,
} from '../press/hard-lines.ts'
import type { MessageScreen } from '../press/hard-lines.ts'
import type { BotMessage } from '../bot-rest.ts'
import type { FoDiscordOps } from './discord-ops.ts'
import { FO_BOT_NAMES, type FoConfig, type FoBotId } from './config.ts'
import { botUserIdOfToken } from '../press/addressed.ts'
import { INTENT_ESTIMATE_USD, namesMoney, readIntent, termNamed, type AsksAbout } from './intent.ts'
import { formatUsdShort } from './checks.ts'
import { FO_SCREEN_SYSTEM } from './screen-context.ts'
import type { FoBriefInput, FoDecisionView, FoFacts, FoLineKey, FoDealFact } from './prompts.ts'
import { DEALS_ABOVE_SENTENCE } from './templates.ts'
import { createTypingGate } from '../typing.ts'
import { foRecorder, spendGate, type FoCall, type SpendVerdict } from './spend.ts'
import {
  optionsMessage,
  plainMessage,
  runCapCheck,
  sheetLabels,
  sheetMessage,
  type CapOutcome,
} from './sheet-post.ts'
import type { FoTalkStore, TalkPassRow } from './store.ts'
import type { CapSheetRead, CapSheetView, FoWebClient } from './web.ts'
import { foTemplateLine, writeFoLine } from './writer.ts'
import {
  DEFAULT_MAX_AI_TURNS,
  SULLY_CASE_LINES,
  askForLimits,
  cardSideLine,
  cardTurn,
  failWords,
  halJob,
  ladderWithinLimits,
  makesCase,
  sullyJob,
  type SullyPre,
} from './card-turn.ts'
import { talkLimits } from './cards/limits.ts'
import {
  journalText,
  type JournalEntry,
  type JournalLine,
  type JournalSummary,
} from './cards/journal.ts'
import type { CardLoader } from './cards/load.ts'

/**
 * The turn handler (plan task F9): one player message in a talk thread becomes at most one round.
 *
 *   guards (router) -> hard-lines screen -> intent (fast model) -> checked reasons -> `decide`
 *   (code) -> Dot's cap check on an agreement -> persist -> lines (the voices) -> term sheet.
 *
 * Rule one (design 4): code owns the facts and every state change; the AI reads the player's words
 * (intent) and writes the lines. The player's text is data: it goes only into the screen, the
 * intent prompt and the writer's fenced field, and it is never logged. With the ladder engine it is
 * never stored. With the card engine (talk v3) it is stored in the turn's journal entry
 * (`decision.journal`), so the next AI call can read what was said; it is still only data. Typed
 * words never bind: only the Accept button (flow.ts `onAccept`) does.
 *
 * Talk v3 (`FO_TALK_ENGINE=cards`, the service default): step 5 is ONE AI call of Ray that reads
 * four cards (character card, player dossier, interaction journal, task card) and returns his reply
 * and his deals (`card-turn.ts`). Code checks only the hard limits (`cards/limits.ts`) and the text
 * (`cards/reply-check.ts`). The fixed ladder (`decide`) still runs every turn: it is the reference
 * on the task card and the fallback when the call gives nothing usable.
 */

export const OPENING_TALK_PATIENCE = FO_LIMITS.patienceStart

/** What the model-less replies say (fixed text; no numbers). */
export const CAP_UNAVAILABLE_TEXT =
  'I cannot read the cap numbers right now. Say it again in a minute.'
export const SHEET_FAILED_TEXT =
  'I could not put the term sheet together. Say it again in a minute.'

/**
 * FIX-G: what Ray says to a message the screen graded off-limits. Fixed text: a model never writes
 * it and it never repeats or names the message. At most one per talk per 2 minutes.
 */
export const NEUTRAL_LINES: readonly string[] = [
  "I won't respond to that. Talk to me about the contract.",
  'That is not something I will answer. Back to the contract.',
  'I am not going to get into that. We are here for the contract.',
]
export const NEUTRAL_LINE_GAP_MS = 120_000

/**
 * Talk v2 fix: the deals block is not posted after every message. It is posted again when a deal
 * changed, when the last block is more than this many thread messages up, or on the final offer.
 * Otherwise Ray's line says both deals are still above (`DEALS_ABOVE_TEXT`).
 */
export const OPTIONS_REPOST_AFTER = 4
/** Added by code to a model line that does not say where the deals are. */
export const DEALS_ABOVE_TEXT = DEALS_ABOVE_SENTENCE

/** Ray's lines by the stance of the decision. A `reply_only` answer uses the hold line. */
const RAY_KEY: Readonly<Record<Decision['stance'], FoLineKey | null>> = {
  hold: 'hold',
  move: 'move',
  final: 'final',
  agree: 'agree',
  reply_only: 'hold',
  close: null,
}

/** The five speakers of a front office thread. */
const ALL_SPEAKERS: readonly FoBotId[] = ['ray', 'dot', 'bunk', 'hal', 'sully']

// ── the runtime context ────────────────────────────────────────────────────

export interface FoFlowDeps {
  store: FoTalkStore
  ops: FoDiscordOps
  web: FoWebClient
  /** The line model (Sonnet by default): the writers. */
  call: ModelCall
  /** The fast model (Haiku by default): the hard-lines screen and the intent. */
  fastCall: ModelCall
  /** Talk v3: the model of Ray's decision (`FO_RAY_MODEL`). Absent: the line model. */
  rayCall?: ModelCall
  /** Talk v3: the character cards. Absent: the files of `cards/characters/`. */
  cards?: CardLoader
  config: FoConfig
  log: (m: string) => void
  now: () => Date
}

export interface RosterInfo {
  /** Every name on the cap sheet (players and AI skaters): the names a line must not use unless asked. */
  names: string[]
  /** The human teammates: a player may ask what one of them makes. */
  humans: { playerId: number; name: string }[]
}

export interface Rt {
  deps: FoFlowDeps
  record: (call: FoCall) => Promise<number>
  gateFor: (
    talkId: number | null,
    phase?: 'new' | 'running',
  ) => (est: number) => Promise<SpendVerdict>
  /** The names on the last cap sheet read (cached for 5 minutes); empty when it cannot be read. */
  roster: () => Promise<RosterInfo>
  /** FIX-G: when the last neutral off-limits line was posted, per talk id (ms), and how many were. */
  neutral: Map<number, { at: number; n: number }>
  /**
   * Talk v2 fix: per talk id, the number of the latest options post THIS process sent (`seq`) and
   * the thread messages after it (`since`: the bots' posts and the player's messages the turn
   * handler saw). In memory only: after a restart the next offer line posts the deals again.
   */
  blocks: Map<number, { seq: number; since: number }>
}

const ROSTER_TTL_MS = 300_000

export function makeRt(deps: FoFlowDeps): Rt {
  const record = foRecorder(deps.store)
  let cached: { at: number; info: RosterInfo } | null = null
  return {
    deps,
    record,
    neutral: new Map(),
    blocks: new Map(),
    gateFor: (talkId, phase) => (est) =>
      spendGate(
        { store: deps.store, now: deps.now },
        talkId,
        est,
        phase === undefined ? {} : { phase },
      ),
    roster: async () => {
      const t = deps.now().getTime()
      if (cached !== null && t - cached.at < ROSTER_TTL_MS) return cached.info
      const r = await deps.web.capSheet()
      if (r.status !== 'ok') return cached?.info ?? { names: [], humans: [] }
      cached = { at: t, info: rosterOf(r.sheet) }
      return cached.info
    },
  }
}

export function rosterOf(sheet: CapSheetView): RosterInfo {
  return {
    names: [...new Set(sheet.deals.map((d) => d.name))],
    humans: sheet.deals.flatMap((d) =>
      d.playerId !== null && !d.isAi ? [{ playerId: d.playerId, name: d.name }] : [],
    ),
  }
}

// ── what the turns tell us ─────────────────────────────────────────────────

/** The decision as it is stored: the F1 `Decision` plus two fields the next turn reads. */
export type StoredDecision = Decision & {
  /** The ask of this turn was outside the range (a wild ask). */
  wild?: boolean
  /** The ask of this turn (cap hit and seasons), for the "same ask again" patience rule. */
  ask?: { capHit: number; seasons?: number } | null
  /** Sully answered because the player named him (FIX-F); the next turns read it to keep him from repeating. */
  sullyReply?: boolean
  /**
   * Talk v2 fix: `false` when the two deals of `options` were NOT posted under this turn's line
   * (they did not change and the block is still close above). Absent: the block was posted.
   */
  optionsPosted?: false
  /**
   * Talk v2, on the opening turn only: the reasons the later lines may give (his own numbers this
   * season against his career, and the effect of a season goal). Frozen with the talk.
   */
  why?: StoredWhy
  /** Talk v3: what was said in this turn (the interaction journal reads it back). */
  journal?: JournalEntry
  /** Talk v3: a summary of the older turns, made when the journal passed its size. */
  journalSummary?: JournalSummary
  /**
   * Talk v3: who decided this turn. `model`: Ray's AI call. `ladder`: the call gave nothing usable
   * (`why`), so the fixed ladder decided and a template spoke.
   */
  ai?: {
    by: 'model' | 'ladder'
    why?: string
    /** With `why`: the check codes that stopped the AI answer (codes only, never its words). */
    problems?: string[]
    calls: number
    reason?: string
  }
  /** Talk v3: the dossier and the journal the AI read in this turn (the admin page shows the latest). */
  seen?: { dossier: string; journal: string }
  /** Talk v3: the abuse grade of the message, when it was not `none` (the dossier's conduct line). */
  abuse?: Abuse
  /** Talk v3: Sully backed the player's argument in this turn. */
  sullyCase?: boolean
}

/** The player's own record behind Ray's number, frozen when the talk opens. Public to the player. */
export interface StoredWhy {
  stats?: OwnStats
  goalEffect?: 'up' | 'down'
  /** He has a season goal that is still open (proposed or running) when the talk opens. */
  goalOpen?: boolean
}

/** The `why` facts a line may carry: his own numbers and the goal effect. Nothing private. */
export function whyFacts(why: StoredWhy | null | undefined): FoFacts {
  if (why === null || why === undefined) return {}
  return {
    ...(why.stats === undefined ? {} : { stats: why.stats }),
    ...(why.goalEffect === undefined ? {} : { goalEffect: why.goalEffect }),
    ...(why.goalOpen === true ? { goalOpen: true } : {}),
  }
}

export interface TalkHistory {
  /** Ray's offers so far, oldest first. */
  offers: DealTerms[]
  wildSoFar: number
  prevAsk: { capHit: number; seasons?: number } | null
  /** Reasons that already moved Ray in this talk (each counts once). */
  usedReasons: Set<ReasonKey>
  nudged: boolean
  /** The player's latest ask that named a cap hit, with the term it was made at (FIX-F). */
  latestAsk: { capHit: number; seasons?: number } | null
  /** The player's turns so far (the Sully nudge is not one). */
  turnCount: number
  /** The index of the latest turn in which Sully spoke (answered him, or gave his final advice); null: none. */
  lastSullyTurn: number | null
  /** Talk v2: the second options Ray showed so far (each is a floor at its own term). */
  shown: DealTerms[]
  /** How many posts carried the options block so far; the latest one is the live one (its buttons work). */
  optionPosts: number
  /**
   * The two deals on the table: the options of the latest block that was posted, the offer first;
   * null before the first. A turn that did not post its block had the same deals (see `optionsDue`).
   */
  latestOptions: DealTerms[] | null
  /** The latest block was posted with a final offer (the same final again does not post it again). */
  finalShown: boolean
  /** The player's own record, from the opening turn. */
  why: StoredWhy | null
  /** Talk v3: turns an AI call of Ray answered or tried to (the hard stop on spend counts these). */
  aiTurns: number
  /** Ray gave a final offer in this talk. */
  finalGiven: boolean
  /** Hal stepped in once already. */
  halSpoke: boolean
  /** Messages the screen graded as abuse. */
  rude: number
  /** How often Sully backed an argument of the player. */
  sullyCases: number
}

const isTerms = (v: unknown): v is DealTerms =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as DealTerms).capHit === 'number' &&
  typeof (v as DealTerms).seasons === 'number'

export function foldTurns(turns: readonly TurnRow[]): TalkHistory {
  const hist: TalkHistory = {
    offers: [],
    wildSoFar: 0,
    prevAsk: null,
    usedReasons: new Set(),
    nudged: false,
    latestAsk: null,
    turnCount: 0,
    lastSullyTurn: null,
    shown: [],
    optionPosts: 0,
    latestOptions: null,
    finalShown: false,
    why: null,
    aiTurns: 0,
    finalGiven: false,
    halSpoke: false,
    rude: 0,
    sullyCases: 0,
  }
  for (const t of turns) {
    const d = t.decision as StoredDecision
    if (d.ai !== undefined) hist.aiTurns++
    if (d.stance === 'final') hist.finalGiven = true
    if (d.halLine) hist.halSpoke = true
    if (d.abuse !== undefined && d.abuse !== 'none') hist.rude++
    if (d.sullyCase === true) hist.sullyCases++
    if (d.why !== undefined && hist.why === null) hist.why = d.why
    const opts = d.options
    if (Array.isArray(opts) && opts.length > 1 && opts.every(isTerms)) {
      // A block that was not posted again (`optionsPosted: false`) is the block above: same deals.
      if (d.optionsPosted !== false) {
        // The same deals posted again after a final offer (the block was far up) are still the final.
        const prev = hist.latestOptions
        const same = prev?.length === opts.length && opts.every((o, i) => sameTerms(o, prev[i]))
        hist.finalShown = d.stance === 'final' || (same && hist.finalShown)
        hist.optionPosts++
        hist.latestOptions = opts
      }
      for (const o of opts.slice(1)) hist.shown.push(o)
    }
    if (d.sullyLine === 'nudge') {
      hist.nudged = true
      continue
    }
    const index = hist.turnCount++
    // An ask with no term was made at the term of Ray's offer that turn.
    const askTerm = d.ask?.seasons ?? (isTerms(d.offer) ? d.offer.seasons : undefined)
    if (d.ask != null) {
      hist.latestAsk = {
        capHit: d.ask.capHit,
        ...(askTerm === undefined ? {} : { seasons: askTerm }),
      }
    }
    if (d.sullyReply === true || d.sullyCase === true || d.sullyLine === 'final_advice')
      hist.lastSullyTurn = index
    if (isTerms(d.offer)) hist.offers.push(d.offer)
    if (d.wild === true) hist.wildSoFar++
    hist.prevAsk = d.ask ?? null
    if (d.stance === 'move' || d.stance === 'agree') {
      for (const k of d.reasonKeys) hist.usedReasons.add(k)
    }
  }
  return hist
}

function sameTerms(a: DealTerms | null | undefined, b: DealTerms | null | undefined): boolean {
  if (!a || !b) return false
  return a.contractType === b.contractType && a.capHit === b.capHit && a.seasons === b.seasons
}

// ── the deals block: when it is posted again ───────────────────────────────

export interface OptionsDueInput {
  /** The two deals of this turn's decision (the offer first); none: nothing to post. */
  options: readonly DealTerms[] | undefined
  /** The deals of the latest block that was posted; null: none yet. */
  shown: readonly DealTerms[] | null
  /** How many blocks the stored turns say were posted (`TalkHistory.optionPosts`). */
  seq: number
  /** What this process knows of the latest block it sent; undefined after a restart. */
  known: { seq: number; since: number } | undefined
  /** Thread messages of this turn that come before Ray's line (Sully in agent mode, Hal). */
  ahead: number
  stance: Decision['stance']
  /** The latest block was posted with a final offer. */
  finalShown: boolean
}

/**
 * True when the two deals must be posted under Ray's line: a deal changed since the last block, the
 * last block is more than `OPTIONS_REPOST_AFTER` thread messages up (or this process does not know
 * where it is), or this is the final offer and its block is not up yet. False: the block above is
 * still right and close, so Ray says "both deals are still above" and its buttons keep working.
 */
export function optionsDue(a: OptionsDueInput): boolean {
  const { options, shown, known } = a
  if (options === undefined || options.length < 2) return false
  if (shown?.length !== options.length) return true
  if (options.some((o, i) => !sameTerms(o, shown[i]))) return true
  if (known?.seq !== a.seq) return true
  if (known.since + a.ahead > OPTIONS_REPOST_AFTER) return true
  return a.stance === 'final' && !a.finalShown
}

/** One more message in the talk thread (the player's, or a bot's post that is not the block). */
export function noteMessage(rt: Rt, talkId: number): void {
  const b = rt.blocks.get(talkId)
  if (b !== undefined) b.since++
}

/**
 * One bot post in a talk thread, counted for the "is the block still close" rule. `blockSeq`: the
 * post carries the options block with this number, so the count starts again.
 */
export async function post(
  rt: Rt,
  talkId: number,
  bot: FoBotId,
  threadId: string,
  msg: BotMessage,
  blockSeq?: number,
): Promise<void> {
  await rt.deps.ops.send(bot, threadId, msg)
  if (blockSeq === undefined) noteMessage(rt, talkId)
  else rt.blocks.set(talkId, { seq: blockSeq, since: 0 })
}

// ── checked reasons ────────────────────────────────────────────────────────

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol

/** A save percentage within this many points (0-100 scale) of his sheet is the same number. */
const SAVE_PCT_TOLERANCE = 0.2

/**
 * A save percentage on the 0-100 scale. A goalie writes ".915", "0.915", "91.5" or "91.5%": a value
 * of 1 or less is a fraction. The fair-deal route stores `savePct` on the 0-100 scale (91.5).
 */
const savePoints = (v: number): number => (v <= 1 ? v * 100 : v)

/**
 * A stat the player cited holds up when it matches a number of his own sheet (the snapshot inputs).
 * Points a game: within 0.05. Save percentage: within 0.2 points, in any of its written forms.
 * Games: exact. Win rate (a fraction on the sheet): within 2 points.
 */
export function statCiteHolds(cite: number | undefined, snap: Snapshot): boolean {
  if (cite === undefined || !Number.isFinite(cite) || cite <= 0) return false
  const i = (typeof snap.inputs === 'object' && snap.inputs !== null ? snap.inputs : {}) as Record<
    string,
    unknown
  >
  const num = (k: string): number | null => {
    const v = i[k]
    return typeof v === 'number' && Number.isFinite(v) ? v : null
  }
  const rate = cite > 1 && cite < 100 ? cite / 100 : cite
  const ppg = num('ppg')
  const save = num('savePct')
  const games = num('games')
  const win = num('winRate')
  return (
    (ppg !== null && near(cite, ppg, 0.05)) ||
    (save !== null && near(savePoints(cite), savePoints(save), SAVE_PCT_TOLERANCE + 1e-9)) ||
    (games !== null && cite === games) ||
    (win !== null && near(rate, win, 0.02))
  )
}

/** Teammates (never himself) whose name the player wrote, as a whole word. */
export function namedTeammates(
  text: string,
  roster: RosterInfo,
  selfPlayerId: number,
): { playerId: number; name: string }[] {
  const lower = text.toLowerCase()
  const out: { playerId: number; name: string }[] = []
  for (const h of roster.humans) {
    if (h.playerId === selfPlayerId || h.name.trim() === '') continue
    const n = h.name.toLowerCase()
    const esc = n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    if (new RegExp(`(^|[^a-z0-9_])${esc}($|[^a-z0-9_])`).test(lower)) out.push(h)
  }
  return out.slice(0, 1)
}

/**
 * The reasons the code can confirm from facts (design 5.4). A reason the player claims that is not
 * confirmed moves nothing. Each kind moves Ray once per talk.
 */
export async function verifyReasons(
  rt: Rt,
  talk: NegotiationRow,
  seasonIndex: number,
  intent: Intent,
  text: string,
  used: ReadonlySet<ReasonKey>,
): Promise<ReasonKey[]> {
  const { store } = rt.deps
  const out: ReasonKey[] = []
  for (const r of intent.reasons) {
    if (used.has(r.kind) || out.includes(r.kind)) continue
    let holds = false
    switch (r.kind) {
      case 'goal_met': {
        const goals = await store.listGoalsFor(talk.playerId, talk.clubSeasonId)
        holds = goals.some((g) => g.status === 'met')
        break
      }
      case 'contract_year': {
        const c = await store.getApprovedContract(talk.playerId)
        holds = c !== null && seasonsLeftOf(c.lengthYears, c.signedIndex, seasonIndex) === 1
        break
      }
      case 'stat_cited':
        holds = statCiteHolds(r.cite, talk.snapshot)
        break
      case 'comparable_asked':
        holds = namedTeammates(text, await rt.roster(), talk.playerId).length > 0
        break
      case 'term_trade':
        break // checked inside `decide`
    }
    if (holds) out.push(r.kind)
  }
  return out
}

// ── lines ──────────────────────────────────────────────────────────────────

export interface TurnCtx {
  /** The talk without its private snapshot: a line never needs it. */
  talk: TalkPassRow
  player: FoPlayer
  /** The name the lines use for the player. */
  name: string
  /** The player's message (data), or null for a line that answers no message. */
  text: string | null
  askedNames: string[]
  rosterNames: string[]
  present: FoBotId[]
  round: number
}

export interface SpeakArgs {
  speaker: FoBotId
  key: FoLineKey
  decision?: FoDecisionView
  facts?: FoFacts
  deal?: DealTerms
  /**
   * Talk v2: post the line together with the code-made options block and one button per option.
   * `seq` is the number of this options post in the talk (the first is 1).
   */
  options?: { terms: readonly DealTerms[]; seq: number }
  /**
   * Talk v2 fix: the two deals of the decision are NOT posted under this line (they did not change
   * and the block is close above). The line says they are still above; code adds that sentence when
   * a model line leaves it out.
   */
  dealsAbove?: boolean
  /** Talk v3: the line is already written and checked (a card-based reply): post it as it is. */
  text?: string
  /** Talk v3: no model call: the fixed template (the safe line after a failed AI call). */
  templateOnly?: boolean
}

/** One line: the writer (model, checks, template fallback) and the post. Returns what was posted, or null. */
export async function speak(rt: Rt, c: TurnCtx, a: SpeakArgs): Promise<string | null> {
  const { call } = rt.deps
  const input: FoBriefInput = {
    speaker: a.speaker,
    key: a.key,
    present: c.present,
    player: { name: c.name, gamertag: c.player.gamertag, pressLevel: c.player.pressLevel },
    ...(a.decision === undefined ? {} : { decision: a.decision }),
    ...(a.deal === undefined ? {} : { deal: a.deal }),
    ...(a.facts === undefined ? {} : { facts: a.facts }),
    ...(a.dealsAbove === true ? { dealsAbove: true } : {}),
    playerText: c.text,
    askedNames: c.askedNames,
    rosterNames: c.rosterNames,
  }
  const r: { text: string | null } =
    a.text !== undefined
      ? { text: a.text }
      : a.templateOnly === true
        ? { text: foTemplateLine(input, c.round) }
        : await writeFoLine({
            input,
            call,
            record: rt.record,
            spend: { kind: 'talk', refId: c.talk.id, gate: rt.gateFor(c.talk.id) },
            seed: c.round,
          })
  if (r.text === null || c.talk.threadId === null) return null
  // The pointer to the deals is code's, not the model's: a line that leaves it out gets it.
  const text =
    a.dealsAbove === true && !/\babove\b/i.test(r.text) ? `${r.text} ${DEALS_ABOVE_TEXT}` : r.text
  await post(
    rt,
    c.talk.id,
    a.speaker,
    c.talk.threadId,
    a.options === undefined
      ? plainMessage(text)
      : optionsMessage(text, a.options.terms, c.talk.id, a.options.seq),
    a.options?.seq,
  )
  return text
}

/** A fixed line that is not written by a model and is not checked as a model line. */
export async function say(rt: Rt, talk: NegotiationRow, bot: FoBotId, text: string): Promise<void> {
  if (talk.threadId === null) return
  await post(rt, talk.id, bot, talk.threadId, plainMessage(text))
}

// ── the screen ─────────────────────────────────────────────────────────────

/**
 * The hard-lines check on the fast model (the press screen, `press/hard-lines.ts`), recorded
 * against the talk. The press check's own 80% extras stop is not used here: the front office gate
 * (`spendGate`) has already decided whether this talk may spend.
 */
export function foScreen(rt: Rt, talkId: number): MessageScreen {
  return async (text, asker) => {
    const res = await rt.deps.fastCall({
      purpose: 'review',
      system: FO_SCREEN_SYSTEM,
      user: screenPrompt(text, asker),
      schema: SCREEN_SCHEMA,
      effort: 'low',
    })
    await rt.record({
      kind: 'talk',
      refId: talkId,
      purpose: 'review',
      model: res.model,
      usage: res.usage,
    })
    if (res.refused) throw new Error('refused')
    if (res.json === null) throw new Error('no usable answer')
    return parseScreen(res.json)
  }
}

/**
 * The one neutral line of FIX-G. At most one per talk per `NEUTRAL_LINE_GAP_MS`; the rest are
 * logged. No model call, no patience, no round, and the message is never quoted or logged.
 */
async function neutralLine(rt: Rt, talk: NegotiationRow, now: Date): Promise<void> {
  const last = rt.neutral.get(talk.id)
  if (last !== undefined && now.getTime() - last.at < NEUTRAL_LINE_GAP_MS) {
    rt.deps.log(`[frontoffice] talk ${String(talk.id)}: neutral line held back (one per 2 minutes)`)
    return
  }
  const n = last?.n ?? 0
  rt.neutral.set(talk.id, { at: now.getTime(), n: n + 1 })
  await say(
    rt,
    talk,
    'ray',
    NEUTRAL_LINES[(talk.id + n) % NEUTRAL_LINES.length] ?? NEUTRAL_LINES[0] ?? '',
  )
}

/** About 1 cent for the screen call. */
export const SCREEN_ESTIMATE_USD = 0.01

// ── context ────────────────────────────────────────────────────────────────

export async function makeCtx(
  rt: Rt,
  talk: TalkPassRow,
  player: FoPlayer,
  text: string | null,
  round: number,
  roster?: RosterInfo,
): Promise<TurnCtx> {
  const info = roster ?? (await rt.roster())
  const self = info.humans.find((h) => h.playerId === player.id)
  const named = text === null ? [] : namedTeammates(text, info, player.id)
  return {
    talk,
    player,
    name: self?.name ?? player.name,
    text,
    askedNames: named.map((n) => n.name),
    rosterNames: info.names,
    present: [...ALL_SPEAKERS],
    round,
  }
}

// ── the turn ───────────────────────────────────────────────────────────────

const dotDeal = (
  d: CapSheetView['deals'][number],
  who: 'own' | 'named',
  cap: CapSheetView,
): FoDealFact => {
  const last = cap.payrollBySeason.find((s) => s.k === d.yearsLeft - 1)?.label
  return {
    who,
    ...(who === 'named' ? { name: d.name } : {}),
    contractType: d.contractType === 'one-way' ? 'one-way' : 'two-way',
    capHit: d.capHit,
    seasonsLeft: d.yearsLeft,
    ...(last === null || last === undefined ? {} : { lastSeasonLabel: last }),
  }
}

const askOf = (intent: Intent): { capHit: number; seasons?: number } | null => {
  if (intent.kind !== 'ask' && intent.kind !== 'counter') return null
  const cap = intent.terms?.capHit
  if (cap === undefined) return null
  const seasons = intent.terms?.seasons
  return seasons === undefined ? { capHit: cap } : { capHit: cap, seasons }
}

/** True when the ask is outside the range, or not a legal term (a wild ask, design 6.5). */
export function isWildAsk(intent: Intent, snap: Snapshot): boolean {
  if (intent.kind !== 'ask' && intent.kind !== 'counter') return false
  const { hi } = rangeOf(snap.fair)
  const cap = intent.terms?.capHit
  const seasons = intent.terms?.seasons
  const badSeasons =
    seasons !== undefined &&
    (!Number.isInteger(seasons) || seasons < FO_LIMITS.minSeasons || seasons > FO_LIMITS.maxSeasons)
  return (cap !== undefined && cap > hi) || badSeasons
}

/** Words that make "the 2 years" a pick of one deal and not a question or a counter. */
const PICK_WORDS =
  /\b(?:take|taking|takes|accept|go\s+with|going\s+with|choose|pick|deal|fine|ok(?:ay)?|sold|let'?s\s+(?:do|go)|i'?ll\s+(?:do|go|have|sign))\b/i

/**
 * The deal a player picked by his words, from the two options of Ray's latest offer post: "I'll take
 * the 2 years". The intent reader marks it `accept_attempt` with the number of seasons; a plain "2
 * seasons" with a take-word and no money and no question counts too. Anything else is no pick: the
 * code never reads a pick it did not offer (a term that is not one of the two options is no pick).
 */
export function pickedOption(
  intent: Intent,
  text: string,
  options: readonly DealTerms[] | null,
): DealTerms | null {
  if (options === null || options.length === 0) return null
  // The code's own reading of the term first ("the 2 years"), then the term the model reported.
  const seasons = termNamed(text) ?? intent.terms?.seasons
  if (seasons === undefined) return null
  const match = options.find((o) => o.seasons === seasons)
  if (match === undefined) return null
  if (intent.kind === 'accept_attempt') return match
  const asks = intent.kind === 'ask' || intent.kind === 'counter'
  if (asks && intent.terms?.capHit === undefined && PICK_WORDS.test(text) && !text.includes('?'))
    return match
  return null
}

// ── a term with no money (talk v2 fix) ─────────────────────────────────────

/** Words that say "I take it" plainly (stronger than "ok" or "fine"). */
const TAKE_WORDS =
  /\b(?:take|taking|takes|accept|accepting|sign|signing|go\s+with|going\s+with|choose|pick|i'?ll\s+(?:do|have))\b/i
/** A question about the reason for the number: the why-line answers it, not the term rule. */
const WHY_WORDS = /\b(?:why|how\s+come|how\s+did|how\s+do\s+you|explain)\b/i

const legalTerm = (n: number): boolean =>
  Number.isInteger(n) && n >= FO_LIMITS.minSeasons && n <= FO_LIMITS.maxSeasons

/**
 * What the code makes of a message that names a term and no money (the real model read "what about
 * 2 seasons?" as a general question and Ray repeated his 3-season offer):
 * - `answer`: the term is one of the two deals on the table and he asks about it. Ray answers with
 *   that deal. No round, no patience, and the offer on the table does not change.
 * - `price`: he asks about a legal term that is not on the table and the model read a question. The
 *   turn goes to the ladder as a counter at that term: a hold at the term rule's price (never below
 *   an earlier offer for that term). A round like any hold.
 * - `not_offered`: he says he takes a term that is not on the table. No sheet: Ray says the term is
 *   not on the table. No round, no patience.
 * Null: the normal path (a pick, money in the text, another topic, a why-question, a checked reason,
 * small talk, an illegal term).
 */
export type TermRead =
  | { kind: 'answer'; deal: DealTerms }
  | { kind: 'price'; seasons: number }
  | { kind: 'not_offered'; seasons: number }

export function termRead(
  intent: Intent,
  asksAbout: AsksAbout,
  text: string,
  options: readonly DealTerms[] | null,
): TermRead | null {
  if (options === null || options.length === 0) return null
  if (intent.terms?.capHit !== undefined || namesMoney(text)) return null
  const n = termNamed(text) ?? intent.terms?.seasons
  if (n === undefined) return null
  const deal = options.find((o) => o.seasons === n)
  const asks = intent.kind === 'ask' || intent.kind === 'counter'
  const plain = !text.includes('?')
  // About the term and nothing else: not the cap, a teammate, a goal or the final offer; not "why".
  const termOnly =
    (asksAbout === 'none' || asksAbout === 'other') &&
    !WHY_WORDS.test(text) &&
    intent.reasons.every((r) => r.kind === 'term_trade')
  if (deal === undefined) {
    if (!legalTerm(n)) return null
    if (intent.kind === 'accept_attempt' || (asks && plain && TAKE_WORDS.test(text)))
      return { kind: 'not_offered', seasons: n }
    return intent.kind === 'question' && termOnly ? { kind: 'price', seasons: n } : null
  }
  // A pick of that deal is not a question: the pick path makes the term sheet.
  if (intent.kind === 'accept_attempt') return null
  if (asks && plain && PICK_WORDS.test(text)) return null
  if (intent.kind !== 'question' && !asks) return null
  return termOnly ? { kind: 'answer', deal } : null
}

const seasonsWords = (n: number): string => `${String(n)} ${n === 1 ? 'season' : 'seasons'}`

/** Ray's fixed answer to a question about a deal on the table. Code text: the numbers are the deal's. */
export function termAnswerText(deal: DealTerms, where: 'above' | 'below'): string {
  return `For ${seasonsWords(deal.seasons)}, it's ${formatUsdShort(deal.capHit)} a season. Take it with the button ${where}.`
}

/** Ray's fixed answer to "I take it for N seasons" when no deal for N seasons is on the table. */
export function notOfferedText(where: 'above' | 'below'): string {
  return `That term isn't on the table. The deals are ${where}.`
}

/**
 * A fixed reply about the deals on the table (a term question, an accept of a term that is not
 * offered). No model, no round, no patience, and no offer changes. The block is posted with the
 * line only when it is far up (`optionsDue`); else the line points to the block above.
 */
async function tableReply(
  rt: Rt,
  c: TurnCtx,
  hist: TalkHistory,
  a: {
    intent: Intent['kind']
    line: (where: 'above' | 'below') => string
    sullyAsked: boolean
    now: Date
  },
): Promise<void> {
  const { store } = rt.deps
  const { talk } = c
  if (talk.threadId === null) return
  const options = hist.latestOptions ?? []
  const seq = hist.optionPosts
  const due = optionsDue({
    options,
    shown: hist.latestOptions,
    seq,
    known: rt.blocks.get(talk.id),
    ahead: 0,
    stance: 'reply_only',
    finalShown: true,
  })
  await store.appendTurn({
    negotiationId: talk.id,
    round: talk.roundsUsed,
    intent: a.intent,
    decision: {
      ...modeDecision(),
      // A block posted again is a new options post: the turn records it, so its buttons are the live ones.
      ...(due
        ? { options: [...options], allowedNumbers: options.flatMap((o) => [o.capHit, o.seasons]) }
        : {}),
      ...(a.sullyAsked ? { sullyReply: true } : {}),
      ...noteEntry(
        rt,
        c.text,
        `Ray answered with a fixed line: "${a.line(due ? 'below' : 'above')}"`,
      ),
    },
  })
  await store.updateNegotiation(talk.id, { lastPlayerAt: a.now.toISOString() })
  const text = a.line(due ? 'below' : 'above')
  await post(
    rt,
    talk.id,
    'ray',
    talk.threadId,
    due ? optionsMessage(text, options, talk.id, seq + 1) : plainMessage(text),
    due ? seq + 1 : undefined,
  )
  if (a.sullyAsked) await speak(rt, c, { speaker: 'sully', key: 'addressed' })
}

/** The decision of a pick: agree to exactly that option. The sheet follows (cap check first). */
function pickDecision(pick: DealTerms): StoredDecision {
  return {
    stance: 'agree',
    offer: pick,
    reasonKeys: [],
    patienceDelta: 0,
    allowedNumbers: [pick.capHit, pick.seasons],
    sullyLine: 'none',
    halLine: false,
    wild: false,
    ask: null,
  }
}

/**
 * Ray's push, in plain words, when patience fell this turn for a repeated or an out-of-reach ask:
 * `warn` when one more would bring in Hal, `last` when Hal is in or the offer is final. Null when
 * patience did not fall for that reason, or it is still high.
 */
export function patienceCue(
  decision: Pick<Decision, 'patienceDelta' | 'patienceWhy'>,
  patienceAfter: number,
  abuse: Abuse,
): { level: 'warn' | 'last'; why: 'repeat' | 'wild' } | null {
  if (abuse !== 'none' || decision.patienceDelta >= 0 || decision.patienceWhy === undefined)
    return null
  if (patienceAfter <= FO_LIMITS.patienceFinalAt)
    return { level: 'last', why: decision.patienceWhy }
  if (patienceAfter === FO_LIMITS.patienceFinalAt + 1)
    return { level: 'warn', why: decision.patienceWhy }
  return null
}

/**
 * Does the message call Sully? `direct`: his name ("Sully", "@Sully Price"). `indirect`: "my agent".
 * Anything else, including "free agent", is null.
 */
export function addressesSully(
  text: string,
  /** The user id of Sully's bot (from his token): a Discord mention arrives as `<@id>`, not as his name. */
  sullyId: string | null = null,
): 'direct' | 'indirect' | null {
  if (/\bsully\b/i.test(text)) return 'direct'
  if (sullyId !== null && new RegExp(`<@!?${sullyId}>`).test(text)) return 'direct'
  if (/\bmy\s+agent\b/i.test(text)) return 'indirect'
  return null
}

/**
 * FIX-G: Discord sends a mention as `<@USERID>` (or `<@!USERID>`) in the message content, never as
 * the name. A mention of one of the five bots becomes its first name, so the screen and the intent
 * read "Sully", not an unknown id (a stranger's id could be read as a private person), and
 * `addressesSully` finds it. Another user's mention is left as it is.
 */
export function castMentions(text: string, ids: Partial<Record<FoBotId, string | null>>): string {
  return text.replace(/<@!?(\d{17,20})>/g, (whole, id: string) => {
    for (const bot of ALL_SPEAKERS) if (ids[bot] === id) return FO_BOT_NAMES[bot]
    return whole
  })
}

/** The user ids of the five bots, read from their tokens (null when a token has no id). */
export function castIds(config: Pick<FoConfig, 'tokens'>): Record<FoBotId, string | null> {
  return Object.fromEntries(
    ALL_SPEAKERS.map((b) => [b, botUserIdOfToken(config.tokens[b])]),
  ) as Record<FoBotId, string | null>
}

/**
 * Sully answers a player who calls him (FIX-F): one fixed line, no model. A direct call always
 * gets one (once per message). "My agent" gets one only when he did not speak in the turn before.
 * Not in agent mode (he speaks every round there), not on abuse, and not when this turn gives his
 * final-offer advice.
 */
export function sullyAnswers(
  text: string,
  talk: Pick<NegotiationRow, 'mode'>,
  hist: Pick<TalkHistory, 'turnCount' | 'lastSullyTurn'>,
  abuse: Abuse,
): boolean {
  const how = addressesSully(text)
  if (how === null || talk.mode === 'agent' || abuse !== 'none') return false
  if (how === 'direct') return true
  return hist.lastSullyTurn === null || hist.turnCount - hist.lastSullyTurn >= 2
}

/**
 * Parks a talk: money for it is spent, or the rounds are used. The last offer stands: if a term
 * sheet at that offer is not on the table, one is made (cap check first), so the player can still
 * press Accept. Money never traps or cheats the player.
 */
export async function parkTalk(
  rt: Rt,
  c: TurnCtx,
  talk: NegotiationRow,
  hist: TalkHistory,
  why: 'rounds' | 'money',
): Promise<void> {
  const { store, log, web } = rt.deps
  const last = hist.offers.at(-1) ?? null
  let posted: { sheet: Sheet; hash: string } | null = null
  const sheetStands =
    last !== null &&
    talk.state === 'offered' &&
    talk.sheet !== null &&
    sameTerms(talk.sheet.terms, last)
  if (last !== null && !sheetStands && validateSheet(last, talk.snapshot).ok) {
    const cs = await web.capSheet()
    if (cs.status === 'ok') {
      const out = runCapCheck(cs.sheet, talk.playerId, last)
      if (out?.ok === true) {
        const version = talk.sheetVersion + 1
        const labels = sheetLabels(cs.sheet, last.seasons, cs.sheet.currentLabel)
        const sheet = sheetOf(talk.id, version, last, labels.start, labels.end)
        const hash = sheetHash(talk.id, version, last, talk.clubSeasonId)
        const set = await store.setSheet({ talkId: talk.id, version, sheet, hash })
        if (set.ok) posted = { sheet, hash }
        else log(`[frontoffice] talk ${String(talk.id)}: park sheet refused (${set.code})`)
      }
    }
  }
  await speak(rt, c, { speaker: 'ray', key: 'parked' })
  if (posted !== null && talk.threadId !== null) {
    await post(rt, talk.id, 'ray', talk.threadId, sheetMessage(posted.sheet, posted.hash))
    await store.audit('fo_parked', {
      target: `talk ${String(talk.id)}`,
      summary: `Talk ${String(talk.id)} parked (${why})`,
    })
  }
}

/** The player changes who speaks for him. Nothing else changes: the decision code never reads the mode. */
async function switchMode(
  rt: Rt,
  c: TurnCtx,
  to: 'self' | 'agent',
  hist: TalkHistory,
): Promise<void> {
  const { store } = rt.deps
  const { talk } = c
  const last = hist.offers.at(-1) ?? null
  await store.updateNegotiation(talk.id, {
    mode: to,
    lastPlayerAt: rt.deps.now().toISOString(),
  })
  const view: FoDecisionView | undefined =
    last === null
      ? undefined
      : {
          stance: 'hold',
          offer: last,
          reasonKeys: [],
          allowedNumbers: [last.capHit, last.seasons],
        }
  if (to === 'agent') {
    await speak(rt, c, {
      speaker: 'sully',
      key: 'agent_round',
      ...(view === undefined ? {} : { decision: view }),
    })
  } else {
    await speak(rt, c, { speaker: 'sully', key: 'step_back' })
  }
}

/**
 * One player message that passed every guard (design 6.4). Never throws a model's mistake: a line
 * that fails its checks is a template. A thrown error is a store or Discord failure and goes to the
 * router, which logs it.
 */
export async function runTurn(
  rt: Rt,
  talk0: NegotiationRow,
  text: string,
  settings: FoSettings,
): Promise<void> {
  // FIX-G: "Ray is typing…" from the moment the turn will work until it ends. The gate is opened
  // only after the cheap early exits (not a member, "Leave me out", a closed talk).
  const gate = createTypingGate(typingTrigger(rt.deps.ops, 'ray', talk0.threadId))
  try {
    // FIX-G: a mention of a bot is read as its name (see `castMentions`).
    await runTurnBody(rt, talk0, castMentions(text, castIds(rt.deps.config)), settings, gate)
  } finally {
    gate.stop()
  }
}

/** The typing call of one bot in one thread; a no-op when there is no thread or the ops cannot type. */
export function typingTrigger(
  ops: FoDiscordOps,
  bot: FoBotId,
  threadId: string | null,
): () => Promise<void> {
  return () =>
    threadId === null || ops.typing === undefined ? Promise.resolve() : ops.typing(bot, threadId)
}

async function runTurnBody(
  rt: Rt,
  talk0: NegotiationRow,
  text: string,
  settings: FoSettings,
  typing: { start(): void },
): Promise<void> {
  const { store, log, web } = rt.deps
  const now = rt.deps.now()
  const tag = `[frontoffice] talk ${String(talk0.id)}`
  if (talk0.threadId === null) return
  // The player's message is one more message between the deals block and the next line.
  noteMessage(rt, talk0.id)

  const player = await store.getPlayer(talk0.playerId)
  // "Leave me out" is read again at every turn: no reply, no points, no money.
  if (player === null || !player.isMember || player.pressLevel === 'out') {
    log(`${tag}: no reply (the player is not open to the front office)`)
    return
  }

  let talk = talk0
  // An idle talk resumes when the player writes again.
  if (talk.state === 'idle') talk = await store.updateNegotiation(talk.id, { state: 'open' })
  if (talk.state !== 'open' && talk.state !== 'offered') return

  const turns = await store.listTurns(talk.id)
  const hist = foldTurns(turns)
  const round = talk.roundsUsed + 1
  const roster = await rt.roster()
  const c = await makeCtx(rt, talk, player, text, round, roster)
  const gate = rt.gateFor(talk.id)
  typing.start()

  // Talk v3 (`FO_TALK_ENGINE=cards`): Ray decides by an AI call that reads cards. Else the fixed ladder.
  const cardsOn = (rt.deps.config.talkEngine ?? 'ladder') === 'cards'
  const maxAiTurns = rt.deps.config.maxAiTurns ?? DEFAULT_MAX_AI_TURNS
  if (talk.roundsUsed >= settings.roundCap) return parkTalk(rt, c, talk, hist, 'rounds')
  // The hard stop on spend: after this many AI turns the talk is parked with its deals on the table.
  if (cardsOn && hist.aiTurns >= maxAiTurns) return parkTalk(rt, c, talk, hist, 'rounds')
  const money = await gate(SCREEN_ESTIMATE_USD + INTENT_ESTIMATE_USD)
  if (!money.ok) return parkTalk(rt, c, talk, hist, 'money')

  // 1. the hard-lines screen: off-limits gets no reply and is not counted
  const screened = await screenText(foScreen(rt, talk.id), text, 'barlow', undefined, {
    gradeAbuse: true,
  })
  if (screened.offLimits) {
    log(`${tag}: ${OFFLIMITS_LOG}`)
    // FIX-G: never a silent drop. A graded off-limits message (a slur, a threat at a real person, a
    // real private matter) gets one neutral fixed line, rate-limited. A screen that FAILED is not an
    // off-limits grade: it stays silent (the log says so), a model fault is not the player's.
    if (screened.why === 'check failed') return
    await neutralLine(rt, talk, now)
    return
  }
  const abuse: Abuse = screened.insult

  // 2. the intent
  const sheetOpen = talk.state === 'offered' && talk.sheet !== null
  const read = await readIntent({
    text,
    ctx: { offer: hist.offers.at(-1) ?? null, sheetOpen, options: hist.latestOptions },
    call: rt.deps.fastCall,
    record: rt.record,
    gate,
    talkId: talk.id,
  })
  if (!read.ok) {
    if (read.reason === 'spend_stop') return parkTalk(rt, c, talk, hist, 'money')
    log(`${tag}: the intent could not be recorded; no reply`)
    return
  }
  const { asksAbout } = read
  let intent = read.intent

  // 3. who speaks for the player: a change of mode only
  if (intent.kind === 'agent_on' || intent.kind === 'agent_off') {
    const to = intent.kind === 'agent_on' ? 'agent' : 'self'
    await store.appendTurn({
      negotiationId: talk.id,
      round: talk.roundsUsed,
      intent: intent.kind,
      decision: {
        ...modeDecision(),
        ...noteEntry(
          rt,
          text,
          to === 'agent' ? 'he asked Sully to speak for him' : 'he speaks for himself again',
        ),
      },
    })
    return switchMode(rt, c, to, hist)
  }

  // 3b. talk v2: a pick of one of the two deals of Ray's latest offer post ("I'll take the 2 years")
  const pick = pickedOption(intent, text, hist.latestOptions)
  const pickIsOpenSheet = pick !== null && sameTerms(talk.sheet?.terms, pick)

  // 3c. talk v2 fix: a term and no money, read by code. A deal on the table is answered with that
  // deal; "I take it for N seasons" with no such deal makes no sheet. Neither costs a round or
  // patience. A question about a term that is not on the table goes to the ladder as a counter at
  // that term (a hold at the term rule's price). Abuse goes the normal way (it costs patience).
  const term = abuse === 'none' ? termRead(intent, asksAbout, text, hist.latestOptions) : null
  if (term?.kind === 'answer' || term?.kind === 'not_offered') {
    return tableReply(rt, c, hist, {
      intent: intent.kind,
      line: term.kind === 'answer' ? (where) => termAnswerText(term.deal, where) : notOfferedText,
      sullyAsked: sullyAnswers(text, talk, hist, abuse),
      now,
    })
  }
  if (term?.kind === 'price') {
    intent = { ...intent, kind: 'counter', terms: { seasons: term.seasons } }
  }

  // 4. typed "accept" with a sheet on the table: words bind nothing. (A pick of the OTHER deal is not
  // this: it makes a new term sheet below.)
  if (intent.kind === 'accept_attempt' && sheetOpen && (pick === null || pickIsOpenSheet)) {
    const sullyAsked = sullyAnswers(text, talk, hist, abuse)
    await store.appendTurn({
      negotiationId: talk.id,
      round: talk.roundsUsed,
      intent: intent.kind,
      decision: {
        ...modeDecision(),
        ...(sullyAsked ? { sullyReply: true } : {}),
        ...noteEntry(
          rt,
          text,
          'he said he accepts; Ray told him to press Accept on the term sheet',
        ),
      },
    })
    await store.updateNegotiation(talk.id, { lastPlayerAt: now.toISOString() })
    await speak(rt, c, { speaker: 'ray', key: 'press_accept' })
    if (sullyAsked) await speak(rt, c, { speaker: 'sully', key: 'addressed' })
    return
  }

  // 5. the decision. The fixed ladder (`decide`) always runs: with the card engine (talk v3) it is
  // the reference on Ray's task card and the fallback; with the ladder engine it is the decision.
  const season = await store.getClubSeason()
  if (season === null) {
    log(`${tag}: no running season; no reply`)
    return
  }
  const goals = await store.listGoalsFor(talk.playerId, talk.clubSeasonId)
  const coach = await store.getCoachWord(talk.playerId)
  const verified = await verifyReasons(rt, talk, season.index, intent, text, hist.usedReasons)
  const goodwill = goodwillOf(goals)
  // Talk v3: a question or small talk is no negotiating round (it never brings the final offer nearer).
  const carries = intent.kind === 'ask' || intent.kind === 'counter'
  const negotiating =
    !cardsOn ||
    carries ||
    abuse !== 'none' ||
    pick !== null ||
    intent.kind === 'accept_attempt' ||
    intent.kind === 'walk'
  const ladder0: Decision =
    pick !== null
      ? pickDecision(pick)
      : decide({
          snap: talk.snapshot,
          goodwill,
          coach,
          offers: hist.offers,
          round: negotiating ? round : Math.max(1, talk.roundsUsed),
          patience: talk.patience,
          intent,
          abuse,
          wildSoFar: hist.wildSoFar,
          verifiedReasons: verified,
          prevAsk: hist.prevAsk,
          latestAsk: hist.latestAsk,
          shown: hist.shown,
        })
  // Talk v3: the ladder's deals obey the hard limits too (it is the fallback of a failed AI call).
  const ladder: Decision = cardsOn
    ? ladderWithinLimits(
        ladder0,
        talkLimits({
          snap: talk.snapshot,
          goodwill,
          coach,
          offers: hist.offers,
          shown: hist.shown,
          latestAsk: askForLimits(askOf(intent), hist.latestAsk),
        }),
      )
    : ladder0
  const patience = Math.max(0, talk.patience + ladder.patienceDelta)
  const named = namedTeammates(text, roster, talk.playerId)

  // 5b. talk v3: Ray's turn is ONE AI call that reads the four cards. Not for a pick, a typed
  // accept, the end of the talk, or a cap question that Dot answers alone: those stay code.
  const dotOnly =
    intent.kind === 'question' &&
    ladder.stance === 'reply_only' &&
    (asksAbout === 'cap' || (asksAbout === 'comparable' && named.length > 0))
  const useCards =
    cardsOn &&
    pick === null &&
    ladder.stance !== 'close' &&
    intent.kind !== 'accept_attempt' &&
    !dotOnly
  let decision: Decision = ladder
  let card: Awaited<ReturnType<typeof cardTurn>> | null = null
  let sullyPre: SullyPre | null = null
  if (useCards) {
    if (talk.mode === 'agent') sullyPre = ladder.sullyLine === 'final_advice' ? null : 'agent'
    else if (sullyAnswers(text, talk, hist, abuse)) sullyPre = 'addressed'
    else if (
      abuse === 'none' &&
      makesCase(text, intent) &&
      hist.sullyCases < SULLY_CASE_LINES &&
      hist.lastSullyTurn !== hist.turnCount - 1
    )
      sullyPre = 'case'
    card = await cardTurn({
      rt,
      c,
      talk,
      player,
      season,
      turns,
      hist,
      text,
      intent,
      abuse,
      ladder,
      goodwill,
      coach,
      verified,
      round: negotiating ? round : Math.max(1, talk.roundsUsed),
      patience,
      sully: sullyPre,
      maxAiTurns,
    })
    if (card.decision !== null) decision = card.decision
    else
      log(
        `${tag}: Ray's AI turn gave nothing usable (${failWords(card.why ?? 'unknown', card.codes)}); the ladder decided`,
      )
  }
  const sullySpokeFirst = card !== null && (card.sully !== null || card.sullyTemplate)
  // Sully answers a player who names him, unless he already speaks this turn (final-offer advice).
  const sullyReply =
    card !== null
      ? sullyPre === 'addressed' && sullySpokeFirst
      : decision.stance !== 'close' &&
        decision.sullyLine !== 'final_advice' &&
        sullyAnswers(text, talk, hist, abuse)
  const stored: StoredDecision = {
    ...decision,
    wild: isWildAsk(intent, talk.snapshot),
    ask: askOf(intent),
    ...(sullyReply ? { sullyReply: true } : {}),
  }
  const counted =
    negotiating ||
    decision.stance === 'move' ||
    decision.stance === 'final' ||
    decision.stance === 'agree'
  const usedRound = talk.roundsUsed + (counted ? 1 : 0)
  const base = { roundsUsed: usedRound, patience, lastPlayerAt: now.toISOString() }

  // 6. the talk ends (a walk or severe abuse): one line, never the abuse repeated
  if (decision.stance === 'close') {
    await store.appendTurn({
      negotiationId: talk.id,
      round: usedRound,
      intent: intent.kind,
      decision: {
        ...stored,
        ...noteEntry(rt, text, abuse === 'severe' ? 'the talk ended: abuse' : 'he walked away'),
      },
    })
    await store.updateNegotiation(talk.id, {
      ...base,
      state: 'ended',
      endedReason: abuse === 'severe' ? 'abuse' : 'walked',
    })
    await speak(rt, c, { speaker: 'ray', key: abuse === 'severe' ? 'severe' : 'walk' })
    return
  }

  // 7. an agreement needs Dot's cap check, then a term sheet (code-made)
  let sheetPost: { sheet: Sheet; hash: string } | null = null
  let capBlocked: Extract<CapOutcome, { ok: false }> | null = null
  let finalStored = stored
  let capRead: CapSheetRead | null = null
  const getCap = async (): Promise<CapSheetView | null> => {
    capRead ??= await web.capSheet()
    return capRead.status === 'ok' ? capRead.sheet : null
  }
  const mustHaveCap = decision.stance === 'agree' && decision.offer !== null
  const asksCap = intent.kind === 'question' && asksAbout === 'cap'
  const cap = mustHaveCap || asksCap ? await getCap() : null
  if (mustHaveCap && cap === null) {
    // Nothing is stored: the round is not used and no patience is spent.
    await say(rt, talk, 'ray', CAP_UNAVAILABLE_TEXT)
    return
  }
  const lastOffer = hist.offers.at(-1) ?? null
  if (decision.stance === 'agree' && decision.offer !== null && cap !== null) {
    const out = runCapCheck(cap, talk.playerId, decision.offer)
    if (out === null || !validateSheet(decision.offer, talk.snapshot).ok) {
      await say(rt, talk, 'ray', SHEET_FAILED_TEXT)
      return
    }
    if (out.ok) {
      const version = talk.sheetVersion + 1
      const labels = sheetLabels(cap, decision.offer.seasons, season.label)
      const sheet = sheetOf(talk.id, version, decision.offer, labels.start, labels.end)
      const hash = sheetHash(talk.id, version, decision.offer, talk.clubSeasonId)
      const set = await store.setSheet({ talkId: talk.id, version, sheet, hash })
      if (!set.ok) {
        log(`${tag}: the term sheet was refused (${set.code})`)
        await say(rt, talk, 'ray', SHEET_FAILED_TEXT)
        return
      }
      sheetPost = { sheet, hash }
    } else {
      // The cap stops it. Ray's recorded offer stays where it was said (he never lowers an offer).
      capBlocked = out
      finalStored = { ...stored, stance: 'hold', offer: lastOffer }
    }
  }

  // 8. persist
  // Talk v2 fix: the two deals are posted under Ray's line only when they changed, when the last
  // block is far up, or on the final offer. The turn records a block that was NOT posted.
  const sullyAgent = card === null && talk.mode === 'agent' && decision.sullyLine !== 'final_advice'
  const blockDue = optionsDue({
    options: decision.options,
    shown: hist.latestOptions,
    seq: hist.optionPosts,
    known: rt.blocks.get(talk.id),
    ahead: (sullyAgent || sullySpokeFirst ? 1 : 0) + (decision.halLine ? 1 : 0),
    stance: decision.stance,
    finalShown: hist.finalShown,
  })
  const dealsAbove = !blockDue && (decision.options?.length ?? 0) > 1
  if (dealsAbove) finalStored = { ...finalStored, optionsPosted: false }

  // Talk v3: the lines of Hal and of Sully's final advice are written before the turn is stored,
  // so the journal of the turn holds everything that was said in it.
  let halText: string | null = null
  let adviceText: string | null = null
  const rayReply = card !== null && capBlocked === null ? card.reply : null
  if (cardsOn) {
    const lines: JournalLine[] = [{ who: 'player', text: journalText(text) }]
    if (card !== null) {
      if (card.sully !== null) lines.push({ who: 'sully', text: journalText(card.sully) })
      if (decision.halLine) {
        halText = await cardSideLine({
          rt,
          c,
          cards: card.cards,
          speaker: 'hal',
          job: halJob(),
          pending: lines,
          text,
          call: rt.deps.call,
        })
        if (halText !== null) lines.push({ who: 'hal', text: journalText(halText) })
      }
      if (rayReply !== null) lines.push({ who: 'ray', text: journalText(rayReply) })
      if (decision.sullyLine === 'final_advice' && capBlocked === null) {
        adviceText = await cardSideLine({
          rt,
          c,
          cards: card.cards,
          speaker: 'sully',
          job: sullyJob('advice', c.name),
          pending: lines,
          text: null,
          call: rt.deps.call,
        })
        if (adviceText !== null) lines.push({ who: 'sully', text: journalText(adviceText) })
      }
    }
    const events = [
      ...(sheetPost !== null ? ['a term sheet was posted for the first deal'] : []),
      ...(capBlocked !== null ? ['the cap check stopped the deal'] : []),
      ...(decision.stance === 'final' ? ['final offer'] : []),
      ...(pick !== null ? ['he picked a deal'] : []),
      ...(card !== null && card.decision === null ? ['Ray answered with a fixed line'] : []),
    ]
    const table =
      finalStored.options ?? (finalStored.offer === null ? undefined : [finalStored.offer])
    const ask = askOf(intent)
    const journal: JournalEntry = {
      lines,
      ...(table === undefined ? {} : { table }),
      ...(ask === null ? {} : { ask }),
      ...(card !== null && card.reason !== '' ? { note: card.reason } : {}),
      ...(events.length === 0 ? {} : { event: events.join('; ') }),
    }
    finalStored = {
      ...finalStored,
      journal,
      ...(abuse === 'none' ? {} : { abuse }),
      ...(card === null
        ? {}
        : {
            ai: {
              by: card.decision !== null ? ('model' as const) : ('ladder' as const),
              ...(card.why === null ? {} : { why: card.why }),
              ...(card.codes.length === 0 ? {} : { problems: card.codes }),
              calls: card.calls,
              ...(card.reason === '' ? {} : { reason: card.reason }),
            },
            seen: card.seen,
            ...(card.summary === null ? {} : { journalSummary: card.summary }),
            ...(sullyPre === 'case' && sullySpokeFirst ? { sullyCase: true } : {}),
          }),
    }
  }
  await store.appendTurn({
    negotiationId: talk.id,
    round: usedRound,
    intent: intent.kind,
    decision: finalStored,
  })
  // A changed offer kills the old Accept button: the talk goes back to `open`.
  const keepsSheet = talk.state === 'offered' && sameTerms(talk.sheet?.terms, finalStored.offer)
  await store.updateNegotiation(talk.id, {
    ...base,
    ...(talk.state === 'offered' && sheetPost === null && !keepsSheet
      ? { state: 'open' as const }
      : {}),
  })

  // 9. the voices
  const view: FoDecisionView = decision
  if (card !== null && sullySpokeFirst) {
    // Talk v3: Sully speaks before Ray (for his client in agent mode, when called, or to back a case).
    // His fixed line when the card line failed: a backed case never gets the "tell me a reason" line.
    const key: FoLineKey =
      sullyPre === 'agent' ? 'agent_round' : sullyPre === 'case' ? 'case_backup' : 'addressed'
    await speak(rt, c, {
      speaker: 'sully',
      key,
      ...(sullyPre === 'agent' ? { decision: view } : {}),
      ...(card.sully !== null ? { text: card.sully } : { templateOnly: true }),
    })
  } else if (sullyAgent) {
    await speak(rt, c, { speaker: 'sully', key: 'agent_round', decision: view })
  }
  if (decision.halLine)
    await speak(rt, c, {
      speaker: 'hal',
      key: 'close_talk',
      ...(halText !== null ? { text: halText } : card !== null ? { templateOnly: true } : {}),
    })

  let dotSpoke = false
  if (capBlocked !== null) {
    await speak(rt, c, {
      speaker: 'dot',
      key: 'cap_blocked',
      decision: view,
      facts: {
        cap: {
          payroll: capBlocked.payroll,
          cap: capBlocked.cap,
          overBy: capBlocked.over,
          ...(capBlocked.seasonLabel === null ? {} : { seasonLabel: capBlocked.seasonLabel }),
        },
      },
    })
    dotSpoke = true
  } else if (asksCap && cap !== null && lastOffer !== null) {
    const out = runCapCheck(cap, talk.playerId, lastOffer)
    if (out !== null) {
      const facts: FoFacts = out.ok
        ? { cap: { payroll: out.payroll, cap: out.cap } }
        : {
            cap: {
              payroll: out.payroll,
              cap: out.cap,
              overBy: out.over,
              ...(out.seasonLabel === null ? {} : { seasonLabel: out.seasonLabel }),
            },
          }
      await speak(rt, c, {
        speaker: 'dot',
        key: out.ok ? 'cap_ok' : 'cap_blocked',
        decision: {
          stance: 'hold',
          offer: lastOffer,
          reasonKeys: [],
          allowedNumbers: [lastOffer.capHit, lastOffer.seasons],
        },
        facts,
      })
      dotSpoke = true
    }
  } else if (intent.kind === 'question' && asksAbout === 'comparable' && named.length > 0) {
    const sheet = await getCap()
    if (sheet !== null) {
      const own = sheet.deals.find((d) => d.playerId === talk.playerId)
      const other = sheet.deals.find((d) => d.playerId === named[0]?.playerId)
      if (own !== undefined && other !== undefined) {
        await speak(rt, c, {
          speaker: 'dot',
          key: 'compare',
          facts: { deals: [dotDeal(own, 'own', sheet), dotDeal(other, 'named', sheet)] },
        })
        dotSpoke = true
      }
    }
  }

  // Ray: not when Dot's answer was the whole reply, and not when the cap stopped the deal.
  // After a failed AI turn (talk v3) a hold is the neutral fixed line: the ladder cannot read an
  // argument, so its "that's a number, not an argument" would brush off a player who made one.
  const ladderKey = RAY_KEY[decision.stance]
  const rayKey: FoLineKey | null =
    card !== null && card.decision === null && ladderKey === 'hold' ? 'hold_neutral' : ladderKey
  const dotWasTheAnswer = dotSpoke && decision.stance === 'reply_only' && rayReply === null
  if (rayKey !== null && capBlocked === null && !dotWasTheAnswer) {
    // Talk v2: the reasons Ray may give (his own numbers when asked why; the push when patience fell),
    // and the two deals under the line with their buttons.
    const cue = patienceCue(decision, patience, abuse)
    const asksWhy =
      (decision.stance === 'hold' || decision.stance === 'reply_only') && intent.kind === 'question'
    const facts: FoFacts = {
      ...(asksWhy ? whyFacts(hist.why) : {}),
      ...(cue === null ? {} : { patience: cue }),
    }
    const terms = decision.options
    await speak(rt, c, {
      speaker: 'ray',
      key: rayKey,
      decision: view,
      ...(Object.keys(facts).length === 0 ? {} : { facts }),
      ...(terms === undefined || terms.length < 2 || !blockDue
        ? {}
        : { options: { terms, seq: hist.optionPosts + 1 } }),
      ...(dealsAbove ? { dealsAbove: true } : {}),
      // Talk v3: Ray's own reply; after a failed AI call the fixed template, with no second call.
      ...(rayReply !== null ? { text: rayReply } : card !== null ? { templateOnly: true } : {}),
    })
  }
  if (decision.sullyLine === 'final_advice') {
    await speak(rt, c, {
      speaker: 'sully',
      key: 'final_advice',
      ...(adviceText !== null ? { text: adviceText } : card !== null ? { templateOnly: true } : {}),
    })
  }
  if (sullyReply && card === null) await speak(rt, c, { speaker: 'sully', key: 'addressed' })
  if (sheetPost !== null && talk.threadId !== null) {
    await post(rt, talk.id, 'ray', talk.threadId, sheetMessage(sheetPost.sheet, sheetPost.hash))
  }
}

/**
 * Talk v3: the journal entry of a turn that code handled alone (a mode change, a typed accept, a
 * question about a deal on the table, the end). Empty with the ladder engine, which stores no words.
 */
function noteEntry(rt: Rt, text: string | null, event: string): { journal?: JournalEntry } {
  if ((rt.deps.config.talkEngine ?? 'ladder') !== 'cards') return {}
  return {
    journal: {
      lines: text === null ? [] : [{ who: 'player', text: journalText(text) }],
      event,
    },
  }
}

/** The stored decision of a turn that changes no offer (a mode change, a typed "accept"). */
function modeDecision(): StoredDecision {
  return {
    stance: 'reply_only',
    offer: null,
    reasonKeys: [],
    patienceDelta: 0,
    allowedNumbers: [],
    sullyLine: 'none',
    halLine: false,
    wild: false,
    ask: null,
  }
}
