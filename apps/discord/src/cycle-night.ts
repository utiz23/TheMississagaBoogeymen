import type { DiscordNightCard } from '@eanhl/db/discord'
import { nightCallReadingFor, type NightCallInputs, type NightCallReading } from '@eanhl/db/news'
import type { NightCandidate, RequestedNightPost } from '@eanhl/db/queries'
import type { NightCallMode } from './config.ts'
import type { NightCall } from './night-call.ts'
import { buildNightPayload, type WebhookPayload } from './message.ts'
import {
  MANUAL_PENDING_STALE_MS,
  MANUAL_REQUEST_EXPIRES_MS,
  NIGHT_WINDOW_MS,
  decideNightCard,
  isSoFar,
} from './night-rules.ts'
import { WebhookOutcomeUnknownError } from './webhook.ts'

/** Nights the automatic pass may post in one cycle. */
export const NIGHT_BATCH_LIMIT = 3

export interface NightStore {
  /** Nights of the active title with a counted game, last game after `since`, no finished auto row. */
  candidates(since: Date): Promise<NightCandidate[]>
  /**
   * The new row's id, or null when the card for this night up to `coversUntil` is pending, posted,
   * skipped or out of attempts.
   */
  claimAuto(night: string, coversUntil: string): Promise<number | null>
  requested(): Promise<RequestedNightPost[]>
  /** `coversUntil` = the end of the last counted game the card covers. */
  claimManual(id: number, coversUntil: string): Promise<boolean>
  /** Posted AUTO cards of the night that cover an earlier game and are not deleted yet (never manual). */
  olderAutoCards(night: string, coversUntil: string): Promise<{ id: number; messageId: string }[]>
  markDeleted(id: number): Promise<void>
  /** The slug of the night's recap article, or null. */
  articleSlug(night: string): Promise<string | null>
  markPosted(id: number, messageId: string | null): Promise<void>
  markFailed(id: number, error: string): Promise<void>
  markSkipped(id: number, reason: string): Promise<void>
  settleStale(args: {
    requestedBefore: Date
    pendingBefore: Date
  }): Promise<{ id: number; reason: string }[]>
}

export interface NightDeps {
  store: NightStore
  /** The card's numbers. `soFar` marks a night that is not over. */
  fetchNightCard(night: string, soFar: boolean): Promise<DiscordNightCard>
  render(night: string, soFar: boolean): Promise<Uint8Array>
  send(payload: WebhookPayload, image: Uint8Array | null): Promise<string | null>
  /** Delete one message the webhook posted. Throws when Discord refuses. */
  deleteMessage(messageId: string): Promise<void>
  writeDryRun(key: string, payload: WebhookPayload, image: Uint8Array | null): Promise<void>
  log(message: string): void
  now(): Date
  /** The call check (only used while `opts.callCheck` is `log` or `on`). */
  call?: NightCall
}

export interface NightOptions {
  /** `DISCORD_NIGHT_CARD=1`. Off ⇒ the pass does nothing and touches nothing. */
  enabled: boolean
  dryRun: boolean
  siteUrl: string
  batchLimit: number
  /** `NIGHT_CALL_CHECK`: `off` (default, and when absent) touches nothing new; `log` only compares; `on` decides. */
  callCheck?: NightCallMode
}

export interface NightSummary {
  posted: number
  failed: number
  dryRun: number
  skipped: number
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))

/**
 * The night card pass (third pass of the poster, after games and unlocks). Every cycle:
 *  0. settle stale manual rows (a request nobody took, a crash mid-post), so `/recap` never stays locked;
 *  1. manual requests (`/recap`), oldest first: a person waits for these;
 *  2. the automatic card of each due night (`decideNightCard`: the quiet time of the clock after the
 *     last game, the news job settled or 45 min waited, not when a manual card covers the last game).
 *     A night can get a second card when more games follow an early one: the new card is posted first,
 *     then the older AUTO card of the night is deleted (never a manual one). A failed delete is logged
 *     and not retried; the new card is never lost.
 * Per card, in this order: fetch the numbers (read-only; web down ⇒ skip WITHOUT claiming, so no
 * attempt is burned and a restart only delays the post), claim the row (pending), render (a render
 * failure ⇒ no post, the row is failed: the picture is the point), send. A definite send failure
 * marks the row failed (an automatic row is retried up to 3 attempts; a manual one is final).
 * Once the send succeeded, or might have (WebhookOutcomeUnknownError), the row is never marked
 * failed: it is posted or stays pending, which is never re-picked. That is the no-double-post rule.
 * Never throws for a single card.
 */
export async function runNightCycle(deps: NightDeps, opts: NightOptions): Promise<NightSummary> {
  const summary: NightSummary = { posted: 0, failed: 0, dryRun: 0, skipped: 0 }
  const now = deps.now()
  // The call check: `off` never reads or writes anything new. `log` reads and compares (the clock rule
  // still decides); `on` lets the call rule decide. A failed read counts as no reading.
  const mode = opts.callCheck ?? 'off'
  let inputs: NightCallInputs | null = null
  if (mode !== 'off' && deps.call !== undefined) {
    inputs = await deps.call.load()
    deps.call.observe(inputs, now)
  }
  const callFor = (night: string, endedIso: string): NightCallReading | null =>
    mode === 'on' ? nightCallReadingFor(inputs, night, new Date(endedIso), now) : null
  if (!opts.enabled) return summary

  try {
    const settled = await deps.store.settleStale({
      requestedBefore: new Date(now.getTime() - MANUAL_REQUEST_EXPIRES_MS),
      pendingBefore: new Date(now.getTime() - MANUAL_PENDING_STALE_MS),
    })
    for (const s of settled)
      deps.log(`night card: manual card ${String(s.id)} settled (${s.reason})`)
  } catch (err: unknown) {
    deps.log(`night card: could not settle stale requests (${message(err)})`)
  }

  for (const req of await deps.store.requested()) {
    const tag = `night card ${req.night} (manual ${String(req.id)})`
    let card: DiscordNightCard
    try {
      card = await fetchCard(deps, req.night, now, callFor)
    } catch (err: unknown) {
      deps.log(`${tag}: night data unavailable, will retry (${message(err)})`)
      continue
    }
    if (!(await deps.store.claimManual(req.id, card.coversUntil))) continue
    await deliver(deps, opts, summary, {
      tag,
      id: req.id,
      night: req.night,
      card,
      dryKey: `night-${req.night}-manual-${String(req.id)}`,
      withLink: true,
      supersede: false,
    })
  }

  const since = new Date(now.getTime() - NIGHT_WINDOW_MS)
  let handled = 0
  for (const c of await deps.store.candidates(since)) {
    if (handled >= opts.batchLimit) break
    const tag = `night card ${c.night}`
    const decision = decideNightCard(c, now, callFor(c.night, c.lastGameEndedAt))
    if (decision.action === 'wait' || decision.action === 'expired') continue
    handled++
    if (decision.action === 'skip') {
      const id = await deps.store.claimAuto(c.night, c.coversUntil)
      if (id === null) continue
      await deps.store.markSkipped(id, decision.reason)
      summary.skipped++
      deps.log(`${tag}: skipped (${decision.reason})`)
      continue
    }
    let card: DiscordNightCard
    try {
      card = await fetchCard(deps, c.night, now, callFor)
    } catch (err: unknown) {
      deps.log(`${tag}: night data unavailable, will retry (${message(err)})`)
      continue
    }
    const id = await deps.store.claimAuto(c.night, c.coversUntil)
    if (id === null) continue
    await deliver(deps, opts, summary, {
      tag,
      id,
      night: c.night,
      card,
      dryKey: `night-${c.night}`,
      withLink: decision.withLink,
      supersede: true,
    })
  }
  return summary
}

/** The card's numbers; a night that is not over (its quiet time has not passed) is fetched "so far". */
async function fetchCard(
  deps: NightDeps,
  night: string,
  now: Date,
  callFor: (night: string, endedIso: string) => NightCallReading | null,
): Promise<DiscordNightCard> {
  const card = await deps.fetchNightCard(night, false)
  return isSoFar(card.lastGameEndedAt, now, callFor(night, card.lastGameEndedAt))
    ? deps.fetchNightCard(night, true)
    : card
}

async function deliver(
  deps: NightDeps,
  opts: NightOptions,
  summary: NightSummary,
  job: {
    tag: string
    id: number
    night: string
    card: DiscordNightCard
    dryKey: string
    withLink: boolean
    /** An automatic card replaces the older automatic cards of its night. */
    supersede: boolean
  },
): Promise<void> {
  const { tag, id, night, card } = job
  let payload: WebhookPayload
  let image: Uint8Array
  try {
    let articleUrl: string | null = null
    if (job.withLink) {
      try {
        const slug = await deps.store.articleSlug(night)
        if (slug !== null) articleUrl = `${opts.siteUrl}/news/${slug}`
      } catch (err: unknown) {
        deps.log(`${tag}: article not looked up, posting without the link (${message(err)})`)
      }
    }
    image = await deps.render(night, card.soFar)
    payload = buildNightPayload(card, { siteUrl: opts.siteUrl, articleUrl, hasImage: true })
    if (opts.dryRun) {
      await deps.writeDryRun(job.dryKey, payload, image)
      await deps.store.markSkipped(id, 'dry run')
      summary.dryRun++
      return
    }
  } catch (err: unknown) {
    deps.log(`${tag}: failed (${message(err)})`)
    try {
      await deps.store.markFailed(id, message(err))
    } catch (markErr: unknown) {
      deps.log(`${tag}: could not record the failure — left pending (${message(markErr)})`)
    }
    summary.failed++
    return
  }

  let messageId: string | null
  try {
    messageId = await deps.send(payload, image)
  } catch (err: unknown) {
    if (err instanceof WebhookOutcomeUnknownError) {
      deps.log(`${tag}: ${err.message} — left pending, not retried; check the channel`)
    } else {
      deps.log(`${tag}: failed (${message(err)})`)
      try {
        await deps.store.markFailed(id, message(err))
      } catch (markErr: unknown) {
        deps.log(`${tag}: could not record the failure — left pending (${message(markErr)})`)
      }
    }
    summary.failed++
    return
  }
  summary.posted++
  try {
    await deps.store.markPosted(id, messageId)
  } catch (err: unknown) {
    deps.log(`${tag}: posted but not recorded — left pending, not retried (${message(err)})`)
  }
  if (job.supersede) await deleteOlderAutoCards(deps, tag, night, card.coversUntil)
}

/** After the new card is posted: delete the older auto cards of the night. Each failure is only logged. */
async function deleteOlderAutoCards(
  deps: NightDeps,
  tag: string,
  night: string,
  coversUntil: string,
): Promise<void> {
  let older: { id: number; messageId: string }[]
  try {
    older = await deps.store.olderAutoCards(night, coversUntil)
  } catch (err: unknown) {
    deps.log(`${tag}: older cards not listed, none deleted (${message(err)})`)
    return
  }
  for (const card of older) {
    try {
      await deps.deleteMessage(card.messageId)
    } catch (err: unknown) {
      deps.log(
        `${tag}: older card ${String(card.id)} not deleted, left in the channel (${message(err)})`,
      )
      continue
    }
    try {
      await deps.store.markDeleted(card.id)
    } catch (err: unknown) {
      deps.log(`${tag}: older card ${String(card.id)} deleted but not recorded (${message(err)})`)
    }
    deps.log(`${tag}: older card ${String(card.id)} deleted`)
  }
}
