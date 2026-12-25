import Anthropic from '@anthropic-ai/sdk'
import type { NewsFacts, NewsTake, ReporterId } from '@eanhl/db/news'
import {
  CRUDE_CHAT_PROBLEM,
  CRUDE_PROBLEM,
  crudeHitOutsideNames,
  crudeOutsideNamesAndChatQuotes,
  usableChatQuotes,
} from './crude.ts'
import type { Usage } from './cost.ts'
import { checkGamePosts, type CheckResult, type GamePostsContext } from './fact-check.ts'
import {
  GAME_POSTS_REVIEW_RULES,
  REVIEW_SYSTEM_PROMPT,
  buildPostsRewritePrompt,
  buildReviewPrompt,
  buildRewritePrompt,
  gamePostLabel,
  unchangedPostsRule,
  type TrustedMaterial,
} from './prompts.ts'
import { REVIEW_SCHEMA, parseReview } from './outputs.ts'
import { redactTakes } from './redact.ts'

/**
 * The Claude writer: one structured call to write, a program check, a second
 * Claude call to review, up to two rewrites on any failure (`MAX_WRITES`
 * writes in all). Nothing is returned unless it passed both checks. `anthropicModelCall` is the only code here
 * that touches the SDK; tests pass a fake `ModelCall`.
 */

export interface ModelCall {
  (req: {
    purpose: 'write' | 'review'
    system: string
    user: string
    schema: object
    effort: 'low' | 'medium'
    /**
     * This request's model, when it is not the call's own (the story editor's
     * `STORY_EDITOR_MODEL`). Absent or blank: the model the call was built with.
     */
    model?: string
    /**
     * This request's `max_tokens`, when it is not the default (`MAX_TOKENS`, 16000). Only a whole
     * number above 0 counts; anything else is the default. A cut-off answer has `json` null.
     */
    maxTokens?: number
  }): Promise<{ json: unknown; refused: boolean; model: string; usage: Usage }>
}

/** The pass must stop: the key is wrong or not allowed. Retrying cannot help. */
export class NewsStopError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NewsStopError'
  }
}

/** The job failed for a reason that may pass (rate limit, outage, network). */
export class NewsRetryableError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NewsRetryableError'
  }
}

/** The API rejected the request itself (400), for example when credits are out. */
export class NewsJobError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'NewsJobError'
  }
}

const MAX_TOKENS = 16000

/** The first write plus two rewrites. Worst case per article: 3 writes + 3 reviews. */
export const MAX_WRITES = 3

/** `json` is null when the answer has no text block, was cut off, or is not JSON. */
export function anthropicModelCall(client: Anthropic, model: string): ModelCall {
  return async ({ system, user, schema, effort, model: own, maxTokens }) => {
    let res
    try {
      res = await client.beta.messages.create({
        model: own?.trim() || model,
        max_tokens:
          maxTokens !== undefined && Number.isInteger(maxTokens) && maxTokens > 0
            ? maxTokens
            : MAX_TOKENS,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: [{ type: 'text', text: system, cache_control: { type: 'ephemeral' } }],
        messages: [{ role: 'user', content: user }],
        output_config: {
          effort,
          format: { type: 'json_schema', schema: schema as Record<string, unknown> },
        },
      })
    } catch (e) {
      throw mapSdkError(e)
    }

    const usage: Usage = {
      input_tokens: res.usage.input_tokens,
      output_tokens: res.usage.output_tokens,
      cache_read_input_tokens: res.usage.cache_read_input_tokens,
      cache_creation_input_tokens: res.usage.cache_creation_input_tokens,
    }
    const refused = res.stop_reason === 'refusal'
    let json: unknown = null
    if (!refused && res.stop_reason !== 'max_tokens') {
      const block = res.content.find((b) => b.type === 'text')
      if (block?.type === 'text') {
        try {
          json = JSON.parse(block.text)
        } catch {
          json = null
        }
      }
    }
    return { json, refused, model: res.model, usage }
  }
}

/** Typed SDK errors, most specific first. The message never carries the key. */
function mapSdkError(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) {
    return new NewsStopError(`Anthropic API refused the key (${String(e.status)}): ${e.message}`)
  }
  if (
    e instanceof Anthropic.RateLimitError ||
    e instanceof Anthropic.InternalServerError ||
    e instanceof Anthropic.APIConnectionError
  ) {
    return new NewsRetryableError(`Anthropic API unavailable: ${e.message}`)
  }
  if (e instanceof Anthropic.BadRequestError) {
    return new NewsJobError(`Anthropic API rejected the request: ${e.message}`)
  }
  if (e instanceof Anthropic.APIError) {
    return new NewsRetryableError(`Anthropic API error (${String(e.status)}): ${e.message}`)
  }
  return e instanceof Error ? e : new Error(String(e))
}

/** The desk writes nothing new once this month's spend is within 0.50 USD of the limit. */
export function budgetLeft(spent: number, limitUsd: number): boolean {
  return spent < limitUsd - 0.5
}

export async function writeChecked<T>(args: {
  call: ModelCall
  system: string
  user: string
  schema: object
  parse: (v: unknown) => T
  check: (out: T) => { ok: true } | { ok: false; problems: string[] }
  textForReview: (out: T) => string
  /** The people the output lists as criticised harshly (shown to the review). */
  criticizedForReview?: (out: T) => string[]
  /** The reporter takes the piece was offered (shown to the review, C3a.10). */
  takesForReview?: readonly NewsTake[]
  /**
   * GM notes and scrum answers the text may use (shown to the review). A
   * function gets the output, when what is trusted depends on it.
   */
  trusted?: TrustedMaterial | ((out: T) => TrustedMaterial)
  /** Extra rules for the review of this text (shown before its problem list). */
  reviewRules?: readonly string[]
  /** Writes in all (the first write plus rewrites); `MAX_WRITES` when absent. */
  maxWrites?: number
  /**
   * The #chel chat lines a Discord writer got (`MemoryForWriter.chatQuotes`; wire replies). Set and
   * not empty: a crude word inside a quote of one passes rule C (a slur never does), and the
   * review is told so. Absent or empty (every site writer): rule C as before.
   */
  chatQuotes?: readonly string[]
  facts: NewsFacts
  record: (purpose: 'write' | 'review', model: string, usage: Usage) => Promise<void>
}): Promise<{ ok: true; out: T } | { ok: false; reason: string }> {
  let problems: string[] = []
  const maxWrites = args.maxWrites ?? MAX_WRITES
  // empty and punctuation-only lines are dropped first: they can be no quote
  const chatQuotes = usableChatQuotes(args.chatQuotes ?? [])

  for (let attempt = 0; attempt < maxWrites; attempt++) {
    const user = attempt === 0 ? args.user : buildRewritePrompt(args.user, problems)

    const written = await args.call({
      purpose: 'write',
      system: args.system,
      user,
      schema: args.schema,
      effort: 'medium',
    })
    await args.record('write', written.model, written.usage)
    if (written.refused) return { ok: false, reason: 'refused' }
    if (written.json === null) {
      problems = ['The answer was empty, cut off, or not valid JSON.']
      continue
    }

    let out: T
    try {
      out = args.parse(written.json)
    } catch (e) {
      problems = [e instanceof Error ? e.message : String(e)]
      continue
    }

    const checked = args.check(out)
    if (!checked.ok) {
      problems = checked.problems
      continue
    }
    // Rule C (T5): no desk text ever carries a swear word, a slur or a crude line, so a quoted
    // player word never does either. The problem text never repeats the word.
    // Task 4 (story editor): with chat lines, a quote of one may be crude; a slur never.
    if (chatQuotes.length === 0) {
      if (crudeHitOutsideNames(args.textForReview(out), args.facts)) {
        problems = [CRUDE_PROBLEM]
        continue
      }
    } else if (crudeOutsideNamesAndChatQuotes(args.textForReview(out), args.facts, chatQuotes)) {
      problems = [CRUDE_CHAT_PROBLEM]
      continue
    }

    const reviewed = await args.call({
      purpose: 'review',
      system: REVIEW_SYSTEM_PROMPT,
      user: buildReviewPrompt({
        facts: args.facts,
        text: args.textForReview(out),
        criticized: args.criticizedForReview?.(out) ?? [],
        takes: args.takesForReview ?? [],
        ...(args.trusted === undefined
          ? {}
          : {
              trusted: typeof args.trusted === 'function' ? args.trusted(out) : args.trusted,
            }),
        ...(args.reviewRules === undefined ? {} : { rules: args.reviewRules }),
        ...(chatQuotes.length === 0 ? {} : { chatQuotes }),
      }),
      schema: REVIEW_SCHEMA,
      effort: 'low',
    })
    await args.record('review', reviewed.model, reviewed.usage)
    if (reviewed.refused) return { ok: false, reason: 'refused' }
    if (reviewed.json === null) {
      problems = ['The review gave no usable answer.']
      continue
    }
    let verdict: { ok: boolean; problems: string[] }
    try {
      verdict = parseReview(reviewed.json)
    } catch (e) {
      problems = [e instanceof Error ? e.message : String(e)]
      continue
    }
    if (!verdict.ok) {
      problems = verdict.problems.length > 0 ? verdict.problems : ['The review rejected the text.']
      continue
    }
    return { ok: true, out }
  }

  // C3a fix I1: a take's words never reach the job's error or a log line.
  const reason = `failed after ${String(maxWrites)} writes: ${problems.join('; ')}`
  return { ok: false, reason: redactTakes(reason, args.takesForReview ?? []) }
}

/**
 * The posts a review problem names, as 0-based indexes below `count`. The problem must start with
 * a post ("Post 3: ...", "Posts 2 and 5 ..."); then every post it names counts: lists ("posts 4, 6
 * & 7", "post 3 and post 5"), ranges ("posts 2-4") and later mentions ("post 3 repeats post 6").
 * Naming too many posts is safe (more are written again); missing one is not. None at the start,
 * or a number out of range: [] (the caller then uses the quoted words, else every post not passed).
 */
export function postsNamed(problem: string, count: number): number[] {
  if (!/^[\s*_-]*posts?\s+\d/i.test(problem)) return []
  const ids: number[] = []
  const lists = /\bposts?\s+(\d+(?:\s*(?:,|and|or|&|\/|-|\u2013|to)\s*(?:posts?\s+)?\d+)*)/gi
  for (const m of problem.matchAll(lists)) {
    for (const r of m[1]!.matchAll(/(\d+)(?:\s*(?:-|\u2013|to)\s*(\d+))?/g)) {
      const a = Number.parseInt(r[1]!, 10)
      const b = r[2] === undefined ? a : Number.parseInt(r[2], 10)
      if (b < a || b > count) return []
      for (let k = a; k <= b; k++) ids.push(k - 1)
    }
  }
  return ids.every((i) => i >= 0 && i < count) ? [...new Set(ids)].sort((x, y) => x - y) : []
}

/** The posts whose text holds a phrase the problem quotes ("..." or curly quotes). */
function postsQuoted(problem: string, texts: readonly string[]): number[] {
  const quoted = [...problem.matchAll(/["\u201c\u201d]([^"\u201c\u201d]{3,})["\u201c\u201d]/g)].map(
    (m) => m[1]!.trim().toLowerCase(),
  )
  if (quoted.length === 0) return []
  return texts.flatMap((t, i) => (quoted.some((q) => t.toLowerCase().includes(q)) ? [i] : []))
}

/**
 * The program check of post `i` of a game's set, with the posts before it. `checkGamePosts` checks
 * each post with the posts before it too, but lists each problem once for the whole set; here the
 * problems stay with their post, also when an earlier post has the same one.
 */
export function checkGamePost(
  posts: Parameters<typeof checkGamePosts>[0],
  i: number,
  facts: NewsFacts,
  forbiddenNames: string[],
  criticizedTonight: readonly string[] = [],
  ctx: GamePostsContext = {},
): CheckResult {
  const earlier = posts.slice(0, i)
  return checkGamePosts(
    [posts[i]!],
    facts,
    forbiddenNames,
    [...criticizedTonight, ...earlier.flatMap((q) => q.criticized)],
    {
      ...ctx,
      replies: [ctx.replies?.[i] === true],
      zeroCalledTonight: [
        ...(ctx.zeroCalledTonight ?? []),
        ...earlier.flatMap((q) => q.zeroCalled ?? []),
      ],
      offeredTakes: [ctx.offeredTakes?.[i] ?? []],
    },
  )
}

/** Per post at fault: its problems from the program check (`check(posts, i)`). */
export function problemsPerPost<P>(
  posts: readonly P[],
  check: (posts: readonly P[], i: number) => CheckResult,
): Map<number, string[]> {
  const out = new Map<number, string[]>()
  posts.forEach((_, i) => {
    const r = check(posts, i)
    if (!r.ok) out.set(i, r.problems)
  })
  return out
}

/**
 * The writer of a game's posts (task 2026-12-24 rewrite one post). As `writeChecked`, with the
 * same limits (`MAX_WRITES` writes and as many reviews), but a post that the program check or the
 * review faults is written again alone: the posts that passed stay as they are and are shown to
 * the rewrite. A review problem names its post ("Post 3: ..."); one that names none goes to the
 * post whose text holds the words it quotes, else to every post that has not passed a review. All
 * posts at fault, or no usable posts: the whole set is written again, as before. A post that still
 * fails after the last write fails the game.
 */
export async function writePostsChecked<
  P extends { reporter: ReporterId; text: string; criticized: string[] },
>(args: {
  call: ModelCall
  system: string
  user: string
  schema: object
  /** The reporters in post order (the assignment). */
  order: readonly ReporterId[]
  /** Parses an answer with the posts of these reporters, in this order. */
  parse: (v: unknown, reporters: readonly ReporterId[]) => { posts: P[] }
  /** The program check of post `i` of the set, with the posts before it (`checkGamePost`). */
  check: (posts: readonly P[], i: number) => CheckResult
  takesForReview?: readonly NewsTake[]
  trusted?: TrustedMaterial
  maxWrites?: number
  facts: NewsFacts
  record: (purpose: 'write' | 'review', model: string, usage: Usage) => Promise<void>
}): Promise<{ ok: true; out: { posts: P[] } } | { ok: false; reason: string }> {
  const maxWrites = args.maxWrites ?? MAX_WRITES
  const n = args.order.length
  const all = args.order.map((_, i) => i)
  /** The current set: null until a write gave usable posts. */
  let posts: P[] | null = null
  /** Problems of the whole set (no usable posts yet). */
  let problems: string[] = []
  /** Per post at fault: its problems. */
  let faults = new Map<number, string[]>()
  /** Posts that passed a review and are unchanged since. */
  let passed = new Set<number>()
  const fault = (i: number, p: string) => faults.set(i, [...(faults.get(i) ?? []), p])
  const listed = (): string[] =>
    posts === null || faults.size === 0
      ? problems
      : [...faults.entries()]
          .sort((a, b) => a[0] - b[0])
          .flatMap(([i, ps]) =>
            ps.map((p) =>
              postsNamed(p, n).length > 0 ? p : `${gamePostLabel(i, args.order[i]!)}: ${p}`,
            ),
          )

  for (let attempt = 0; attempt < maxWrites; attempt++) {
    const partial = posts !== null && faults.size > 0 && faults.size < n
    let candidate: P[]
    if (partial) {
      const current: P[] = posts!
      const again = [...faults.keys()].sort((a, b) => a - b)
      const written = await args.call({
        purpose: 'write',
        system: args.system,
        user: buildPostsRewritePrompt(
          args.user,
          current,
          again.map((i) => ({ index: i, problems: faults.get(i)! })),
        ),
        schema: args.schema,
        effort: 'medium',
      })
      await args.record('write', written.model, written.usage)
      if (written.refused) return { ok: false, reason: 'refused' }
      let fresh: P[]
      try {
        if (written.json === null)
          throw new Error('The answer was empty, cut off, or not valid JSON.')
        fresh = args.parse(
          written.json,
          again.map((i) => args.order[i]!),
        ).posts
      } catch (e) {
        const why = e instanceof Error ? e.message : String(e)
        // the posts stay at fault with their own problems, and the answer's problem
        for (const i of again) faults.set(i, [...faults.get(i)!.filter((x) => x !== why), why])
        continue
      }
      candidate = [...current]
      again.forEach((i, k) => (candidate[i] = fresh[k]!))
      for (const i of again) passed.delete(i)
    } else {
      const whole = listed()
      const written = await args.call({
        purpose: 'write',
        system: args.system,
        user: attempt === 0 ? args.user : buildRewritePrompt(args.user, whole),
        schema: args.schema,
        effort: 'medium',
      })
      await args.record('write', written.model, written.usage)
      if (written.refused) return { ok: false, reason: 'refused' }
      posts = null
      faults = new Map()
      passed = new Set()
      if (written.json === null) {
        problems = ['The answer was empty, cut off, or not valid JSON.']
        continue
      }
      try {
        candidate = args.parse(written.json, args.order).posts
      } catch (e) {
        problems = [e instanceof Error ? e.message : String(e)]
        continue
      }
    }

    // The program check and rule C (T5), post by post. The problem text never repeats the word.
    posts = candidate
    faults = problemsPerPost(candidate, args.check)
    candidate.forEach((p, i) => {
      if (crudeHitOutsideNames(p.text, args.facts)) fault(i, CRUDE_PROBLEM)
    })
    if (faults.size > 0) {
      for (const i of faults.keys()) passed.delete(i)
      continue
    }

    const fresh = all.filter((i) => !passed.has(i))
    const reviewed = await args.call({
      purpose: 'review',
      system: REVIEW_SYSTEM_PROMPT,
      user: buildReviewPrompt({
        facts: args.facts,
        text: candidate.map((p, i) => `${gamePostLabel(i, p.reporter)}: ${p.text}`).join('\n\n'),
        criticized: [...new Set(candidate.flatMap((p) => p.criticized))],
        takes: args.takesForReview ?? [],
        ...(args.trusted === undefined ? {} : { trusted: args.trusted }),
        rules: [
          ...GAME_POSTS_REVIEW_RULES,
          ...(passed.size === 0
            ? []
            : [
                unchangedPostsRule(
                  [...passed].sort((a, b) => a - b),
                  fresh,
                ),
              ]),
        ],
      }),
      schema: REVIEW_SCHEMA,
      effort: 'low',
    })
    await args.record('review', reviewed.model, reviewed.usage)
    if (reviewed.refused) return { ok: false, reason: 'refused' }
    let verdict: { ok: boolean; problems: string[] }
    try {
      if (reviewed.json === null) throw new Error('The review gave no usable answer.')
      verdict = parseReview(reviewed.json)
    } catch (e) {
      const why = e instanceof Error ? e.message : String(e)
      for (const i of fresh) fault(i, why)
      continue
    }
    if (verdict.ok) return { ok: true, out: { posts: candidate } }
    const texts = candidate.map((p) => p.text)
    for (const p of verdict.problems.length > 0
      ? verdict.problems
      : ['The review rejected the text.']) {
      const named = postsNamed(p, n)
      const quoted = named.length > 0 ? [] : postsQuoted(p, texts)
      const to = named.length > 0 ? named : quoted.length > 0 ? quoted : fresh
      for (const i of to) fault(i, p)
    }
    passed = new Set(all.filter((i) => !faults.has(i)))
  }

  // C3a fix I1: a take's words never reach the job's error or a log line.
  const reason = `failed after ${String(maxWrites)} writes: ${listed().join('; ')}`
  return { ok: false, reason: redactTakes(reason, args.takesForReview ?? []) }
}
