import type { SpendKind } from '@eanhl/db/front-office'
import { crudeHit } from '../news/crude.ts'
import { parseReview } from '../news/outputs.ts'
import { buildRewritePrompt } from '../news/prompts.ts'
import type { ModelCall } from '../news/writer.ts'
import { lineProblems, problemMessages } from './checks.ts'
import {
  FO_LINES,
  FO_LINE_SCHEMA,
  FO_REVIEW_SCHEMA,
  FO_REVIEW_SYSTEM,
  briefContext,
  buildFoReviewPrompt,
  buildFoUserPrompt,
  foSystemPrompt,
  makeBrief,
  parseFoLine,
  type FoBrief,
  type FoBriefInput,
} from './prompts.ts'
import type { FoCall, SpendVerdict } from './spend.ts'
import { templateLine } from './templates.ts'

/**
 * The front office line writer (plan task F8): one structured call to write, the code checks
 * (checks.ts), a second call to review, and ONE rewrite on any failure (`FO_MAX_WRITES` writes in
 * all). It follows the flow of `writeChecked` in the news desk but has its own review and its own
 * checks, because the news writer's review prompt and fact checks are about news pieces and a news
 * fact sheet. Nothing is posted unless it passed both. On any failure the line is a fixed TEMPLATE
 * (templates.ts), never the bad line. The writer never throws and never returns a line that fails
 * the checks: when even the template cannot be used, it returns `silent`.
 *
 * Money: the spend gate (spend.ts) is asked before EACH call, and every finished call is recorded
 * (`foRecorder`: the front office row and the normal usage row). A stop is not an error: the line
 * becomes a template. The player's message is fenced data in the prompt (prompts.ts); the decision
 * was made by code before this runs, so nothing here, and nothing the model says, changes state.
 */

/** The first write plus one rewrite (the plan: write, check, review, one rewrite). */
export const FO_MAX_WRITES = 2
/** Estimates for the spend gate. The simulator measures the real cost; these err high. */
export const FO_WRITE_ESTIMATE_USD = 0.03
export const FO_REVIEW_ESTIMATE_USD = 0.01

export interface FoSpend {
  /** The gate bound to a talk or a goal (`spendGate(deps, talkId, estimate, opts)`). Asked before every call. */
  gate(estimateUsd: number): Promise<SpendVerdict>
  kind: SpendKind
  /** The talk id (kind `talk`), the goal id (kind `goal`), or null for `dot` and `announce`. */
  refId: number | null
}

export interface WriteFoLineArgs {
  input: FoBriefInput
  call: ModelCall
  /** `foRecorder(store)`: writes the two usage rows of one call and returns its cost in USD. */
  record: (call: FoCall) => Promise<number>
  spend: FoSpend
  /** Picks the template variant (the round number). Default 0. */
  seed?: number
}

/** Why a line is not the model's. The text never holds player text. */
export type FoFallback =
  | 'template_only'
  | 'spend_stop'
  | 'model_error'
  | 'refused'
  | 'record_failed'
  | 'bad_lines'
  | 'not_allowed'
  | 'no_template'

export type FoLineResult =
  | { source: 'model'; text: string; usd: number; writes: number }
  | { source: 'template'; text: string; why: FoFallback; usd: number }
  /** No line may be posted (a "Leave me out" player, or no usable template). */
  | { source: 'silent'; text: null; why: FoFallback; usd: number }

/**
 * The fixed line for an input, checked like a model line; null when there is none or it fails the
 * checks. Makes no model call (the deadline run uses this).
 */
export function foTemplateLine(input: FoBriefInput, seed = 0): string | null {
  const brief = makeBrief(input)
  return brief === null ? null : checkedTemplate(brief, seed)
}

function checkedTemplate(brief: FoBrief, seed: number): string | null {
  const text = templateLine(brief, seed)
  if (text === null) return null
  return lineProblems(text, briefContext(brief)).length === 0 ? text : null
}

/** One review problem from the model, made safe to show to the next write: short, and never crude. */
function safeProblem(p: string): string {
  const text = p.trim().slice(0, 240)
  return text === '' || crudeHit(text) ? 'The review rejected the line.' : text
}

export async function writeFoLine(args: WriteFoLineArgs): Promise<FoLineResult> {
  const brief = makeBrief(args.input)
  if (brief === null) return { source: 'silent', text: null, why: 'not_allowed', usd: 0 }
  const seed = args.seed ?? 0
  let usd = 0

  const fallback = (why: FoFallback): FoLineResult => {
    const text = checkedTemplate(brief, seed)
    return text === null
      ? { source: 'silent', text: null, why: 'no_template', usd }
      : { source: 'template', text, why, usd }
  }

  if (!FO_LINES[brief.key].model) return fallback('template_only')

  const ctx = briefContext(brief)
  const system = foSystemPrompt(brief.speaker, brief.present)
  const user = buildFoUserPrompt(brief)
  let problems: string[] = []

  // One model call: gate, call, record. Returns null when no usable result (the caller falls back).
  const run = async (
    purpose: 'write' | 'review',
    req: Parameters<ModelCall>[0],
  ): Promise<{ json: unknown; refused: boolean } | FoFallback> => {
    const verdict = await args.spend
      .gate(purpose === 'write' ? FO_WRITE_ESTIMATE_USD : FO_REVIEW_ESTIMATE_USD)
      .catch((): SpendVerdict => ({ ok: false, reason: 'unreadable' }))
    if (!verdict.ok) return 'spend_stop'
    let res: Awaited<ReturnType<ModelCall>>
    try {
      res = await args.call(req)
    } catch {
      return 'model_error'
    }
    try {
      usd += await args.record({
        kind: args.spend.kind,
        refId: args.spend.refId,
        purpose,
        model: res.model,
        usage: res.usage,
      })
    } catch {
      // The money is spent either way, but the books are wrong: stop spending on this line.
      return 'record_failed'
    }
    return { json: res.json, refused: res.refused }
  }

  for (let attempt = 0; attempt < FO_MAX_WRITES; attempt++) {
    const written = await run('write', {
      purpose: 'write',
      system,
      user: attempt === 0 ? user : buildRewritePrompt(user, problems),
      schema: FO_LINE_SCHEMA,
      effort: 'medium',
    })
    if (typeof written === 'string') return fallback(written)
    if (written.refused) return fallback('refused')
    if (written.json === null) {
      problems = ['The answer was empty, cut off, or not valid JSON.']
      continue
    }
    let text: string
    try {
      text = parseFoLine(written.json)
    } catch (e) {
      problems = [e instanceof Error ? e.message : 'The answer is not usable.']
      continue
    }
    const found = lineProblems(text, ctx)
    if (found.length > 0) {
      problems = problemMessages(found)
      continue
    }

    const reviewed = await run('review', {
      purpose: 'review',
      system: FO_REVIEW_SYSTEM,
      user: buildFoReviewPrompt(brief, text),
      schema: FO_REVIEW_SCHEMA,
      effort: 'low',
    })
    if (typeof reviewed === 'string') return fallback(reviewed)
    if (reviewed.refused) return fallback('refused')
    if (reviewed.json === null) {
      problems = ['The review gave no usable answer.']
      continue
    }
    let verdict: { ok: boolean; problems: string[] }
    try {
      verdict = parseReview(reviewed.json)
    } catch {
      problems = ['The review gave no usable answer.']
      continue
    }
    if (!verdict.ok) {
      problems =
        verdict.problems.length > 0
          ? verdict.problems.slice(0, 5).map(safeProblem)
          : ['The review rejected the line.']
      continue
    }
    return { source: 'model', text, usd, writes: attempt + 1 }
  }
  return fallback('bad_lines')
}
