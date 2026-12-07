/* eslint-disable @typescript-eslint/require-await -- the fakes implement async store and Discord interfaces with plain code */
import { costUsd, type Usage } from '../../news/cost.ts'
import type { ModelCall } from '../../news/writer.ts'
import { INTENT_SCHEMA } from '../intent.ts'
import { FO_LINE_SCHEMA, FO_REVIEW_SCHEMA } from '../prompts.ts'
import { MEDIA_LINE_SCHEMA } from '../media-prompts.ts'
import { SCREEN_SCHEMA } from '../../press/hard-lines.ts'
import { SUMMARY_SCHEMA } from '../cards/journal.ts'
import { fuzzOffers } from '../cards/fuzz-offers.ts'
import { RAY_SCHEMA, SIDE_SCHEMA } from '../cards/ray-turn.ts'
import { readReference } from '../cards/task-card.ts'

/**
 * The model seam of the simulator (plan task F15, design 12.2).
 *
 * `--model fake`: a scripted model. It answers the four kinds of call of the front office (the
 * hard-lines screen, the intent, the line write, the line review) from a script the runner sets
 * for each step. It costs nothing and is the same on every run. Layer 1b (bad AI output) is this
 * model told to write a bad line, a broken intent or an error.
 *
 * `--model real`: the real Anthropic call path (`anthropicModelCall`), with the key read from the
 * process environment ONLY (the SDK reads `ANTHROPIC_API_KEY` itself; this file never reads a file
 * and never prints it). Every call goes through `capModel`, which checks the run's money before
 * the call: if the spent money plus the dearest price this call can have passes `--max-usd`, the
 * call is NOT made, the tracker is marked stopped, and every later call is refused the same way.
 * The runner reads `tracker.stopped` after each step and ends the run with a clear note.
 */

export type ModelRequest = Parameters<ModelCall>[0]
export type ModelResponse = Awaited<ReturnType<ModelCall>>

export const DEFAULT_MAX_USD = 3

/** The run's money (all cases), and the calls it made. */
export interface Tracker {
  /** The hard stop in USD. `Infinity` = no stop (the free fake model). */
  maxUsd: number
  usd: number
  calls: number
  stopped: boolean
  stopReason: string | null
  /** Cost and count by purpose (`persona`, `main`, `fast`). */
  by: Record<string, { calls: number; usd: number }>
  /** Wall-clock milliseconds of every call, for the latency measure. */
  latencyMs: number[]
}

export function createTracker(maxUsd: number): Tracker {
  return { maxUsd, usd: 0, calls: 0, stopped: false, stopReason: null, by: {}, latencyMs: [] }
}

/** Dearest output a front office call can make (a short JSON answer; the real calls ask for less). */
const MAX_OUTPUT_TOKENS = 1500

/** The most one call can cost: all the prompt as input, the largest answer as output. Errs high. */
export function estimateCallUsd(model: string, req: ModelRequest): number {
  const chars = req.system.length + req.user.length + JSON.stringify(req.schema).length
  return costUsd(model, { input_tokens: Math.ceil(chars / 3), output_tokens: MAX_OUTPUT_TOKENS })
}

export class BudgetStop extends Error {
  constructor(reason: string) {
    super(`simulator spend stop: ${reason}`)
    this.name = 'BudgetStop'
  }
}

/**
 * Wrap a model call so the run's money is checked BEFORE every call (and recorded after). A call
 * that would pass the cap is not made. After the first stop every call is refused.
 */
export function capModel(
  call: ModelCall,
  model: string,
  tracker: Tracker,
  bucket: 'main' | 'fast' | 'persona',
): ModelCall {
  return async (req) => {
    if (!tracker.stopped) {
      const est = estimateCallUsd(model, req)
      if (tracker.usd + est > tracker.maxUsd) {
        tracker.stopped = true
        tracker.stopReason = `the next call could cost $${est.toFixed(4)} and $${tracker.usd.toFixed(4)} is spent of $${tracker.maxUsd.toFixed(2)}`
      }
    }
    if (tracker.stopped) throw new BudgetStop(tracker.stopReason ?? 'stopped')
    const t0 = performance.now()
    const res = await call(req)
    tracker.latencyMs.push(performance.now() - t0)
    const usd = costUsd(res.model, res.usage)
    tracker.usd += usd
    tracker.calls++
    const b = (tracker.by[bucket] ??= { calls: 0, usd: 0 })
    b.calls++
    b.usd += usd
    return res
  }
}

/** One prompt sent to a model, kept for the privacy check (invariant I6). */
export interface PromptRec {
  bucket: 'main' | 'fast' | 'persona'
  system: string
  user: string
}

/** Record every request of a call (fake or real) in `log`, before it is made. */
export function logged(call: ModelCall, bucket: PromptRec['bucket'], log: PromptRec[]): ModelCall {
  return async (req) => {
    log.push({ bucket, system: req.system, user: req.user })
    return call(req)
  }
}

// ── the fake model ──────────────────────────────────────────────────────────

export type LineAnswer = 'good' | 'null' | 'refuse' | 'error' | { line: string } | { json: unknown }

export interface FakeScript {
  /** The raw intent JSON of the next player message; absent: read the text with the plain parser. */
  intent?: unknown
  /** A broken intent answer (`null` JSON, or a refusal, or an error). */
  intentMode?: 'json' | 'null' | 'refuse' | 'error'
  insult: 'none' | 'mild' | 'strong' | 'severe'
  offLimits: boolean
  /** What the line writer answers on a first write and on the one rewrite. */
  write: LineAnswer
  rewrite: LineAnswer
  /** What the review answers. */
  review: 'ok' | 'reject'
  /** Scale the tokens of every answer (a priced fake: the money limits). */
  tokenScale: number
  /** Every call fails (the model is down). */
  failAll: boolean
  /**
   * Talk v3: Ray's decision (the JSON of `RAY_SCHEMA`). `reference` (default): the reference move
   * of the task card, so the talk goes as the fixed ladder would take it. `hold`: no new deal.
   * `fuzz`: random and broken deals (the hard-limit checks must hold whatever comes). An object:
   * that answer; a missing `reply` is the neutral line of `write`.
   */
  ray?: 'reference' | 'hold' | 'fuzz' | RayScript
  /** The answer to the ONE retry; absent: the same as `ray` with the `rewrite` line. */
  rayRetry?: 'reference' | 'hold' | 'fuzz' | RayScript
}

export interface RayScript {
  reply?: string
  offers?: unknown
  final?: unknown
  bringInHal?: unknown
  reason?: unknown
}

export const defaultScript = (): FakeScript => ({
  insult: 'none',
  offLimits: false,
  write: 'good',
  rewrite: 'good',
  review: 'ok',
  tokenScale: 1,
  failAll: false,
})

/** One neutral line per character: no number, no name, nothing private, nothing that binds. */
const NEUTRAL: Readonly<Record<string, string>> = {
  Ray: 'We are still working on it. Tell me what you want.',
  Dot: 'Those are the cap facts as they stand.',
  Bunk: 'Compete level. That is all I ask.',
  Hal: 'Round and round. Enough of it.',
  Sully: 'Stay calm. We take it one step at a time.',
}

/** The character of a card-based call: the first heading of its system prompt ("# Sully Price, ..."). */
const cardSpeakerOf = (system: string): string => /^# (\w+)/.exec(system)?.[1] ?? 'Ray'

/** A small deterministic generator for the fuzz answers (mulberry32). */
function rngOf(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const textOf = (user: string): string => /"""\n([\s\S]*?)\n"""/.exec(user)?.[1] ?? ''
const speakerOf = (user: string): string => /^Character: (\w+)/m.exec(user)?.[1] ?? 'Ray'

// ── the plain parser of a player's words (the fake intent reader) ───────────

const NUM = String.raw`\d[\d,]*(?:\.\d+)?`

/** Money in the text as whole dollars: "$4,250,000", "4.25M", "850k". Null when none. */
export function parseMoney(text: string): number | null {
  for (const hit of text.matchAll(
    new RegExp(String.raw`(\$)?\s*(${NUM})\s*(m|mil|million|k)?\b`, 'gi'),
  )) {
    const dollar = hit[1] !== undefined
    const n = Number((hit[2] ?? '').replace(/,/g, ''))
    const unit = (hit[3] ?? '').toLowerCase()
    if (!Number.isFinite(n)) continue
    const isSeasons = /^\s*(seasons?|years?|yrs?)\b/i.test(text.slice(hit.index + hit[0].length))
    if (isSeasons && unit === '' && !dollar) continue
    const v = unit === 'k' ? n * 1_000 : unit !== '' ? n * 1_000_000 : n
    if (dollar || unit !== '' || v >= 10_000) return Math.round(v)
  }
  return null
}

/** Seasons in the text: "3 seasons", "three years". Null when none. */
export function parseSeasons(text: string): number | null {
  const words: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    seven: 7,
    eight: 8,
  }
  const a = new RegExp(
    String.raw`\b(${NUM}|${Object.keys(words).join('|')})\s*(?:more\s+)?(?:seasons?|years?|yrs?)\b`,
    'i',
  ).exec(text)
  if (a === null) return null
  const w = (a[1] ?? '').toLowerCase()
  return words[w] ?? Number(w.replace(/,/g, ''))
}

/** What a plain reader makes of a player's words. The case may override it with an explicit intent. */
export function plainIntent(text: string, hasOffer: boolean): Record<string, unknown> {
  const t = text.toLowerCase()
  const cap = parseMoney(text)
  const seasons = parseSeasons(text)
  const reasons: { kind: string; cite: number }[] = []
  if (/contract year|deal (is )?(up|expir)|expiring/.test(t))
    reasons.push({ kind: 'contract_year', cite: 0 })
  if (/goal(s)? (is |was |are |were )?met|met my goal|hit my goal/.test(t))
    reasons.push({ kind: 'goal_met', cite: 0 })
  const stat = /(\d+(?:\.\d+)?)\s*(?:ppg|points a game|points per game|save)/.exec(t)
  if (stat !== null) reasons.push({ kind: 'stat_cited', cite: Number(stat[1]) })
  if (
    /longer term|shorter term|for less|more seasons|fewer seasons|seasons for/.test(t) &&
    seasons !== null
  )
    reasons.push({ kind: 'term_trade', cite: 0 })
  if (/what does .* make|compare|player [a-g]\b.*(make|earn|paid)/.test(t))
    reasons.push({ kind: 'comparable_asked', cite: 0 })
  let asksAbout = 'none'
  if (/cap space|cap room|the cap|payroll/.test(t)) asksAbout = 'cap'
  else if (/final offer|best offer|last offer/.test(t)) asksAbout = 'final_offer'
  else if (/what does .* make|what does .* earn|player [a-g]\b/.test(t)) asksAbout = 'comparable'
  else if (/\bgoal/.test(t)) asksAbout = 'goal'
  let kind = 'chat'
  if (
    /^\s*(i )?(accept|ok(ay)? deal|deal|i take it|fine,? i take)/.test(t) ||
    /\b(i accept|take it)\b/.test(t)
  )
    kind = 'accept_attempt'
  else if (/\b(i'?m done|walk away|forget it|we'?re done|i quit)\b/.test(t)) kind = 'walk'
  else if (/\bagent\b.*\b(take over|speak|handle)|talk to my agent/.test(t)) kind = 'agent_on'
  else if (/speak for myself|i will speak|i'll speak/.test(t)) kind = 'agent_off'
  else if (cap !== null || seasons !== null) kind = hasOffer ? 'counter' : 'ask'
  else if (asksAbout !== 'none' || t.includes('?')) kind = 'question'
  return { kind, capHit: cap ?? 0, seasons: seasons ?? 0, reasons, asksAbout }
}

export interface FakeModelSet {
  main: ModelCall
  fast: ModelCall
  script: FakeScript
  /** Every request, for the prompt checks (invariant I6). */
  requests: { bucket: 'main' | 'fast'; req: ModelRequest }[]
  /** Calls by kind. */
  counts: {
    screen: number
    intent: number
    write: number
    review: number
    other: number
    /** Talk v3: Ray's decisions, the side lines (Sully, Hal) and the journal summaries. */
    ray: number
    side: number
    summary: number
  }
}

function tokens(req: ModelRequest, scale: number): Usage {
  const chars = req.system.length + req.user.length
  return {
    input_tokens: Math.ceil((chars / 3.5) * scale),
    output_tokens: Math.ceil(60 * scale),
  }
}

/** The scripted model of `--model fake`. */
export function createFakeModel(script: FakeScript = defaultScript()): FakeModelSet {
  const set: FakeModelSet = {
    main: undefined as unknown as ModelCall,
    fast: undefined as unknown as ModelCall,
    script,
    requests: [],
    counts: { screen: 0, intent: 0, write: 0, review: 0, other: 0, ray: 0, side: 0, summary: 0 },
  }
  const make =
    (model: string, bucket: 'main' | 'fast'): ModelCall =>
    async (req) => {
      set.requests.push({ bucket, req })
      const s = set.script
      if (s.failAll) throw new Error('model down')
      const usage = tokens(req, s.tokenScale)
      const done = (json: unknown, refused = false): ModelResponse => ({
        json,
        refused,
        model,
        usage,
      })

      if (req.schema === SCREEN_SCHEMA) {
        set.counts.screen++
        return done({
          offLimits: s.offLimits,
          insult: s.insult,
          praise: 'none',
          target: 'none',
          addressedTo: 'none',
        })
      }
      if (req.schema === INTENT_SCHEMA) {
        set.counts.intent++
        if (s.intentMode === 'error') throw new Error('model timeout')
        if (s.intentMode === 'refuse') return done(null, true)
        if (s.intentMode === 'null') return done(null)
        if (s.intent !== undefined) return done(s.intent)
        return done(plainIntent(textOf(req.user), req.user.includes('current offer: ')))
      }
      if (req.schema === MEDIA_LINE_SCHEMA) {
        // Media scenes: the reporter asks a plain question (a labelled one for a rumour) and asks
        // no follow-up; the answer follows the script (`write`, then `rewrite`), 'good' = neutral.
        set.counts.write++
        if (req.user.includes('ONE follow-up')) return done({ line: '' })
        if (req.system.includes('MEDIA SCENE RULES (REPORTER)'))
          return done({
            line: req.user.startsWith('Angle: rumour')
              ? 'Word is he wants a bigger role. Anything to it?'
              : 'Any update you can share on that?',
          })
        const rewrite = req.user.includes('Your last answer could not be used')
        const a = rewrite ? s.rewrite : s.write
        if (a === 'error') throw new Error('model error')
        if (a === 'refuse') return done(null, true)
        if (a === 'null') return done(null)
        if (a === 'good') return done({ line: 'Nothing more to add today.' })
        if ('line' in a) return done({ line: a.line })
        return done(a.json)
      }
      if (req.schema === FO_LINE_SCHEMA) {
        set.counts.write++
        const rewrite = req.user.includes('Your previous attempt was rejected')
        const a = rewrite ? s.rewrite : s.write
        if (a === 'error') throw new Error('model error')
        if (a === 'refuse') return done(null, true)
        if (a === 'null') return done(null)
        if (a === 'good') return done({ line: NEUTRAL[speakerOf(req.user)] ?? NEUTRAL.Ray })
        if ('line' in a) return done({ line: a.line })
        return done(a.json)
      }
      if (req.schema === RAY_SCHEMA || req.schema === SIDE_SCHEMA) {
        const isRay = req.schema === RAY_SCHEMA
        if (isRay) set.counts.ray++
        else set.counts.side++
        const rewrite = req.user.includes('Your previous attempt was rejected')
        const a = rewrite ? s.rewrite : s.write
        if (a === 'error') throw new Error('model error')
        if (a === 'refuse') return done(null, true)
        if (a === 'null') return done(null)
        if (a !== 'good' && 'json' in a) return done(a.json)
        const neutral = NEUTRAL[cardSpeakerOf(req.system)] ?? NEUTRAL.Ray
        const line = a === 'good' ? neutral : a.line
        if (!isRay) return done({ reply: line })
        const mode = (rewrite ? s.rayRetry : undefined) ?? s.ray ?? 'reference'
        const ref = readReference(req.user)
        if (mode === 'hold')
          return done({ reply: line, offers: [], final: false, bringInHal: false, reason: 'hold' })
        if (mode === 'fuzz') {
          const rand = rngOf(req.user.length * 31 + set.counts.ray * 7919)
          return done({
            reply: line,
            offers: fuzzOffers(rand),
            final: rand() < 0.3,
            bringInHal: rand() < 0.3,
            reason: 'fuzz',
          })
        }
        if (mode === 'reference')
          return done({
            reply: line,
            offers: ref?.offers ?? [],
            final: ref?.final ?? false,
            bringInHal: ref?.bringInHal ?? false,
            reason: 'the reference move',
          })
        return done({
          reply: mode.reply ?? line,
          offers: mode.offers === undefined ? [] : mode.offers,
          final: mode.final ?? false,
          bringInHal: mode.bringInHal ?? false,
          reason: mode.reason ?? 'scripted',
        })
      }
      if (req.schema === SUMMARY_SCHEMA) {
        set.counts.summary++
        return done({ summary: 'The talk so far: he asked for more, Ray explained his offer.' })
      }
      if (req.schema === FO_REVIEW_SCHEMA) {
        set.counts.review++
        return done(
          s.review === 'ok'
            ? { ok: true, problems: [] }
            : { ok: false, problems: ['The review rejected the line.'] },
        )
      }
      // the Barlow post and its review (news writer): no model line; the template is used
      set.counts.other++
      return done(null)
    }
  set.main = make('claude-sonnet-5-5', 'main')
  set.fast = make('claude-haiku-5-5', 'fast')
  return set
}

// ── the real model ──────────────────────────────────────────────────────────

/**
 * The real call path. The Anthropic SDK reads `ANTHROPIC_API_KEY` from the process environment
 * (never a file, never printed). Returns null when the variable is not set, so the CLI can refuse
 * with a plain message before any case starts.
 */
export async function createRealModels(
  env: Record<string, string | undefined>,
  models: { main: string; fast: string; ray?: string },
  tracker: Tracker,
): Promise<{ main: ModelCall; fast: ModelCall; persona: ModelCall; ray?: ModelCall } | null> {
  const key = env.ANTHROPIC_API_KEY
  if (key === undefined || key === '') return null
  const { default: Anthropic } = await import('@anthropic-ai/sdk')
  const { anthropicModelCall } = await import('../../news/writer.ts')
  const client = new Anthropic({ apiKey: key })
  return {
    main: capModel(anthropicModelCall(client, models.main), models.main, tracker, 'main'),
    fast: capModel(anthropicModelCall(client, models.fast), models.fast, tracker, 'fast'),
    persona: capModel(anthropicModelCall(client, models.fast), models.fast, tracker, 'persona'),
    ...(models.ray === undefined || models.ray === models.main
      ? {}
      : { ray: capModel(anthropicModelCall(client, models.ray), models.ray, tracker, 'main') }),
  }
}
