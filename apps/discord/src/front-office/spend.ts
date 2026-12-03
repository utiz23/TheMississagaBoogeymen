import { FO_LIMITS, type FoStore, type FoUsageRow, type SpendKind } from '@eanhl/db/front-office'
import { costUsd, type Usage } from '../news/cost.ts'

/**
 * The money gate (design 9): three layers, checked before every model call, and the recorder that
 * writes the two rows of a call. Money never traps or cheats a player: a stop is a verdict, and
 * the caller parks the talk or uses a template line. Nothing here calls a model.
 */

export const EDMONTON = 'America/Edmonton'

/**
 * The instant the calendar month of `now` began in Edmonton (the front office month; the
 * containers run UTC). The offset is read from the time zone data, not guessed, so a month that
 * starts in daylight or standard time is right.
 */
export function edmontonMonthStart(now: Date): Date {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: EDMONTON,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hourCycle: 'h23',
  })
  const parts = (d: Date): { y: number; m: number; day: number; h: number } => {
    const get = (t: string): number =>
      Number(fmt.formatToParts(d).find((p) => p.type === t)?.value ?? Number.NaN)
    return { y: get('year'), m: get('month'), day: get('day'), h: get('hour') }
  }
  const local = parts(now)
  // Local midnight of day 1 is 06:00 UTC (daylight) or 07:00 UTC (standard).
  for (const utcHour of [6, 7]) {
    const c = new Date(Date.UTC(local.y, local.m - 1, 1, utcHour))
    const p = parts(c)
    if (p.y === local.y && p.m === local.m && p.day === 1 && p.h === 0) return c
  }
  throw new Error('edmontonMonthStart: no local midnight found')
}

/** Why a model call may not start. `unreadable` = the money could not be read: fail closed. */
export type SpendStop = 'talk_cap' | 'month_cap' | 'news_limit' | 'unreadable'

export type SpendVerdict = { ok: true } | { ok: false; reason: SpendStop }

export interface SpendGateDeps {
  store: Pick<FoStore, 'getSettings' | 'spentOnRef' | 'spentSince' | 'newsMonthSpend'>
  now: () => Date
}

export interface SpendGateOptions {
  /**
   * Which share of the shared news limit applies: `new` (a new talk or goal: 80%) or `running`
   * (a talk that is already open: 95%). Default: `new` when there is no talk id, else `running`.
   * An announcement has no talk id and passes `running` (the deal is done; the line is a template if
   * the money is out).
   */
  phase?: 'new' | 'running'
}

/**
 * Design 9, three layers, in this order:
 * 1. per talk: spent on this talk + the estimate must stay within the talk cap (only with a talk id);
 * 2. per month: the front office spend since the Edmonton month start + the estimate within the month cap;
 * 3. the shared news limit: this month's news spend + the estimate within 80% (new) or 95% (running).
 * Any read error is a stop (`unreadable`).
 */
export async function spendGate(
  deps: SpendGateDeps,
  talkId: number | null,
  estimateUsd: number,
  opts: SpendGateOptions = {},
): Promise<SpendVerdict> {
  if (!Number.isFinite(estimateUsd) || estimateUsd < 0) return { ok: false, reason: 'unreadable' }
  try {
    const settings = await deps.store.getSettings()
    if (talkId !== null) {
      const spent = await deps.store.spentOnRef('talk', talkId)
      if (spent + estimateUsd > settings.talkCapUsd) return { ok: false, reason: 'talk_cap' }
    }
    const month = await deps.store.spentSince(edmontonMonthStart(deps.now()).toISOString())
    if (month + estimateUsd > settings.monthCapUsd) return { ok: false, reason: 'month_cap' }
    const news = await deps.store.newsMonthSpend()
    const phase = opts.phase ?? (talkId === null ? 'new' : 'running')
    const share = phase === 'new' ? FO_LIMITS.newTalkLimitShare : FO_LIMITS.runningTalkLimitShare
    if (news.usd + estimateUsd > news.limitUsd * share) return { ok: false, reason: 'news_limit' }
    return { ok: true }
  } catch {
    return { ok: false, reason: 'unreadable' }
  }
}

/** One finished model call, to be recorded. */
export interface FoCall {
  kind: SpendKind
  /** The talk id (kind `talk`) or the goal id (kind `goal`); null for `dot` and `announce`. */
  refId: number | null
  purpose: 'write' | 'review'
  model: string
  usage: Usage
}

/**
 * The recorder: one call writes the `front_office_spend` row and the normal `news_ai_usage` row,
 * so the Press Box overview and the global limit keep working. It returns the cost in USD. Both
 * writes are tried even if the first fails (the money is spent either way); a failure of either
 * throws afterwards, with no detail in the message. A `talk` or `goal` call with no id writes
 * nothing and throws (the table would refuse it).
 */
export function foRecorder(
  store: Pick<FoStore, 'recordSpend' | 'recordNewsUsage'> & {
    /** One transaction for both rows (the F5 `recordSpendAndUsage`); used when the store has it. */
    recordSpendAndUsage?: (a: {
      kind: SpendKind
      refId: number | null
      usage: FoUsageRow
    }) => Promise<void>
  },
): (call: FoCall) => Promise<number> {
  return async (call) => {
    if ((call.kind === 'talk' || call.kind === 'goal') && call.refId === null) {
      throw new Error(`front office spend: kind ${call.kind} needs a ref id`)
    }
    const usd = costUsd(call.model, call.usage)
    const usageRow: FoUsageRow = {
      purpose: call.purpose,
      model: call.model,
      inputTokens: call.usage.input_tokens,
      outputTokens: call.usage.output_tokens,
      cacheReadTokens: call.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: call.usage.cache_creation_input_tokens ?? 0,
      costUsd: usd,
    }
    if (store.recordSpendAndUsage !== undefined) {
      // One transaction: both rows or neither (F5 `recordSpendAndUsage`).
      try {
        await store.recordSpendAndUsage({ kind: call.kind, refId: call.refId, usage: usageRow })
      } catch {
        throw new Error('front office spend: a usage row was not written')
      }
      return usd
    }
    const results = await Promise.allSettled([
      store.recordSpend({ kind: call.kind, refId: call.refId, usd }),
      store.recordNewsUsage(usageRow),
    ])
    if (results.some((r) => r.status === 'rejected')) {
      throw new Error('front office spend: a usage row was not written')
    }
    return usd
  }
}
