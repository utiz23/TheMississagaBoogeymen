/* eslint-disable @typescript-eslint/dot-notation -- raw JSON records and the env: tsc (noPropertyAccessFromIndexSignature) needs brackets */
import { FO_CONTRACT_TYPES, type DealTerms, type SpendKind } from '@eanhl/db/front-office'
import { buildRewritePrompt } from '../../news/prompts.ts'
import type { ModelCall } from '../../news/writer.ts'
import { problemMessages, type FoProblem } from '../checks.ts'
import type { FoCall, SpendVerdict } from '../spend.ts'
import { checkOffers, offerBreaches, type TalkLimits } from './limits.ts'

/**
 * Ray's turn (talk v3): ONE model call that reads the four cards and decides. The answer is strict
 * JSON. Code then:
 * 1. makes the offers obey the hard limits (`checkOffers`: clamp, or drop);
 * 2. checks the reply text against the offers as they are now (a number the clamp changed is no
 *    longer allowed in the text);
 * 3. on any problem asks ONCE more, telling the model what was wrong;
 * 4. else gives up: the caller uses the fixed ladder and a template line.
 * Nothing here changes state, and it never throws.
 */

export const RAY_SCHEMA = {
  type: 'object',
  properties: {
    reply: { type: 'string' },
    offers: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          capHit: { type: 'number' },
          seasons: { type: 'integer' },
          contractType: { type: 'string', enum: [...FO_CONTRACT_TYPES] },
        },
        required: ['capHit', 'seasons', 'contractType'],
        additionalProperties: false,
      },
    },
    final: { type: 'boolean' },
    bringInHal: { type: 'boolean' },
    reason: { type: 'string' },
  },
  required: ['reply', 'offers', 'final', 'bringInHal', 'reason'],
  additionalProperties: false,
} as const

/** One call and one retry. */
export const RAY_MAX_CALLS = 2
/** The spend gate's estimate of one call (the simulator measures the real cost; this errs high). */
export const RAY_ESTIMATE_USD = 0.04
export const REASON_MAX_CHARS = 300

export interface RayAnswer {
  reply: string
  /** The offers after the hard limits. */
  offers: DealTerms[]
  final: boolean
  bringInHal: boolean
  /** Private: for the journal and the admin page. */
  reason: string
}

export type RayFail =
  | 'spend_stop'
  | 'model_error'
  | 'refused'
  | 'record_failed'
  | 'bad_answer'
  | 'limit_breach'

export type RayTurnResult =
  | { ok: true; answer: RayAnswer; usd: number; calls: number; clamped: boolean }
  | {
      ok: false
      why: RayFail
      usd: number
      calls: number
      /**
       * The check codes of the last answer that failed the text checks (for the log and the admin
       * page: which check stopped the turn). Codes only, never a word of the answer.
       */
      codes: string[]
    }

export interface RayTurnArgs {
  system: string
  user: string
  limits: TalkLimits
  /** The deals are fixed by code this turn (the opening): whatever the model offers is ignored. */
  tableFixed?: boolean
  call: ModelCall
  record: (call: FoCall) => Promise<number>
  gate: (estimateUsd: number) => Promise<SpendVerdict>
  spend: { kind: SpendKind; refId: number | null }
  /** The text checks of the reply, given the offers as they are after the limits. */
  check: (reply: string, offers: readonly DealTerms[]) => FoProblem[]
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

export async function rayTurn(a: RayTurnArgs): Promise<RayTurnResult> {
  let usd = 0
  let calls = 0
  let problems: string[] = []
  let last: RayFail = 'bad_answer'
  let codes: string[] = []
  for (let attempt = 0; attempt < RAY_MAX_CALLS; attempt++) {
    const verdict = await a
      .gate(RAY_ESTIMATE_USD)
      .catch((): SpendVerdict => ({ ok: false, reason: 'unreadable' }))
    if (!verdict.ok) return { ok: false, why: 'spend_stop', usd, calls, codes }
    let res: Awaited<ReturnType<ModelCall>>
    try {
      res = await a.call({
        purpose: 'write',
        system: a.system,
        user: attempt === 0 ? a.user : buildRewritePrompt(a.user, problems),
        schema: RAY_SCHEMA,
        effort: 'medium',
      })
    } catch {
      return { ok: false, why: 'model_error', usd, calls, codes }
    }
    calls++
    try {
      usd += await a.record({
        kind: a.spend.kind,
        refId: a.spend.refId,
        purpose: 'write',
        model: res.model,
        usage: res.usage,
      })
    } catch {
      return { ok: false, why: 'record_failed', usd, calls, codes }
    }
    if (res.refused) return { ok: false, why: 'refused', usd, calls, codes }
    const json = res.json
    if (!isRecord(json) || typeof json['reply'] !== 'string') {
      problems = ['The answer was empty, cut off, or not the JSON object that was asked for.']
      last = 'bad_answer'
      codes = ['not_json']
      continue
    }
    const reply = fixGrammar(json['reply'].replace(/[ \t]+/g, ' ').trim())
    const oc =
      a.tableFixed === true
        ? { offers: [] as DealTerms[], changed: false, notes: [] as string[] }
        : checkOffers(json['offers'], a.limits)
    // The second, independent check: a breach here is a fault in the clamp, never posted.
    if (offerBreaches(oc.offers, a.limits).length > 0) {
      problems = ['The deals were outside the limits of the task card.']
      last = 'limit_breach'
      codes = ['limit_breach']
      continue
    }
    const found = a.check(reply, oc.offers)
    if (found.length > 0) {
      codes = found.map((p) => p.code)
      problems = [
        ...oc.notes,
        ...(oc.changed
          ? ['Write "offers" inside the limits, and use only those numbers in "reply".']
          : []),
        ...problemMessages(found),
      ]
      last = 'bad_answer'
      continue
    }
    const reason = typeof json['reason'] === 'string' ? json['reason'] : ''
    return {
      ok: true,
      answer: {
        reply,
        offers: oc.offers,
        final: json['final'] === true,
        bringInHal: json['bringInHal'] === true,
        reason: reason.replace(/\s+/g, ' ').trim().slice(0, REASON_MAX_CHARS),
      },
      usd,
      calls,
      clamped: oc.changed,
    }
  }
  return { ok: false, why: last, usd, calls, codes }
}

// ── a side line (Sully, Hal) ────────────────────────────────────────────────

export const SIDE_SCHEMA = {
  type: 'object',
  properties: { reply: { type: 'string' } },
  required: ['reply'],
  additionalProperties: false,
} as const

export const SIDE_ESTIMATE_USD = 0.02

export interface SideLineArgs {
  system: string
  user: string
  call: ModelCall
  record: (call: FoCall) => Promise<number>
  gate: (estimateUsd: number) => Promise<SpendVerdict>
  spend: { kind: SpendKind; refId: number | null }
  check: (reply: string) => FoProblem[]
  /** Called once when no usable line came: why, and the check codes of the last bad line (never its words). */
  onFail?: (why: string, codes: string[]) => void
}

/**
 * One line of Sully or Hal from their cards: one call, the text checks, one retry. Null when no
 * usable line came (the caller posts the fixed template). Never throws.
 */
export async function sideLine(a: SideLineArgs): Promise<string | null> {
  let problems: string[] = []
  let codes: string[] = []
  const fail = (why: string): null => {
    a.onFail?.(why, codes)
    return null
  }
  for (let attempt = 0; attempt < RAY_MAX_CALLS; attempt++) {
    const verdict = await a
      .gate(SIDE_ESTIMATE_USD)
      .catch((): SpendVerdict => ({ ok: false, reason: 'unreadable' }))
    if (!verdict.ok) return fail('spend_stop')
    let res: Awaited<ReturnType<ModelCall>>
    try {
      res = await a.call({
        purpose: 'write',
        system: a.system,
        user: attempt === 0 ? a.user : buildRewritePrompt(a.user, problems),
        schema: SIDE_SCHEMA,
        effort: 'low',
      })
    } catch {
      return fail('model_error')
    }
    try {
      await a.record({
        kind: a.spend.kind,
        refId: a.spend.refId,
        purpose: 'write',
        model: res.model,
        usage: res.usage,
      })
    } catch {
      return fail('record_failed')
    }
    if (res.refused) return fail('refused')
    if (!isRecord(res.json) || typeof res.json['reply'] !== 'string') {
      problems = ['The answer was empty, cut off, or not the JSON object that was asked for.']
      codes = ['not_json']
      continue
    }
    const reply = fixGrammar(res.json['reply'].replace(/[ \t]+/g, ' ').trim())
    const found = a.check(reply)
    if (found.length === 0) return reply
    problems = problemMessages(found)
    codes = found.map((p) => p.code)
  }
  return fail('bad_answer')
}

/**
 * Small fixes of wording the model gets wrong, made before the checks:
 * - "1 points a game" is "1 point a game". Only the whole number 1 (not "1.5" or "21") takes the
 *   singular.
 * - "per game" is "a game" (the house wording). A player who writes "1.9 pts per game" pulls the
 *   model into his wording, and "per game" fails the reply check: the turn is lost for one word.
 */
export function fixGrammar(text: string): string {
  return text.replace(/(?<![\d.])1 points\b/g, '1 point').replace(/\bper game\b/gi, 'a game')
}
