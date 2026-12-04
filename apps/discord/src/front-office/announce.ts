import {
  FO_LIMITS,
  type AnnounceRow,
  type DealTerms,
  type FoSettings,
} from '@eanhl/db/front-office'
import { sendBotMessage, type BotMessage } from '../bot-rest.ts'
import type { ModelCall } from '../news/writer.ts'
import { WebhookOutcomeUnknownError } from '../webhook.ts'
import { writeBarlowPost, type BarlowDeal } from './announce-barlow.ts'
import type { AnnounceStore, ChangeRow } from './announce-store.ts'
import type { FoBotId } from './config.ts'
import { FoTargetError, type FoDiscordOps } from './discord-ops.ts'
import type { FoBriefInput } from './prompts.ts'
import type { FoPassStep, SwitchName } from './service.ts'
import { foRecorder, spendGate } from './spend.ts'
import { withCloser } from './templates.ts'
import { writeFoLine, type FoSpend } from './writer.ts'

/**
 * The announcement pass (design 8.3, 8.4, 8.5; plan task F12). It runs in the service poll, behind
 * the switches, and posts three kinds of public text. Every number in them comes from the executed
 * deal row; nothing private is in any input (the rows have no snapshot, no note, no reason).
 *
 * WHAT IS POSTED WHEN
 * - A talk deal executed (`executed`, origin `talks`): Ray's announce line in the talk's thread
 *   (the channel when the talk has no thread); Hal's one toast in the same place when the cap hit
 *   is `FO_LIMITS.halDealCapHit` or more; Wade Barlow's write-up in the channel (the news desk
 *   writer, `announce-barlow.ts`). All behind `talks_on`.
 * - The deadline default (`executed`, origin `default`): no single posts. Sully's own line is made
 *   by the deadline run (F11). The deals are collected and, once no new default deal has come for
 *   `ROUNDUP_QUIET_MS`, ONE Barlow roundup names every one with its exact terms. Behind
 *   `deadline_on`.
 * - An Undo (`reversed`, announced before): Ray's fixed `undo` line. A GM override that closed an
 *   open talk (`overridden`): Ray's `override` line with the new terms. The operator's reason is
 *   not in the row and never in a line (design 8.4, R85/R86). Behind `talks_on`.
 * - "Leave me out" (press level `out`): nothing is posted that names him, in any of the above. He
 *   is not in the roundup. The claim is still spent (no later pass finds the row).
 * - "Go easy": the line brief carries the level (no scolding); a signing is not a scolding.
 *
 * CLAIM, RETRY, PARK. A row is claimed (F5 `claimAnnouncements`: `UPDATE ... RETURNING`, skip
 * locked) BEFORE any post, so a second poll or a second process never posts it again. The claimed
 * work is held in memory with the steps still to post (Ray, Hal, Barlow). A failed post is retried
 * on a later poll with a growing wait (`ANNOUNCE_BACKOFF_MS`, doubling), only the steps not yet
 * posted, and a written line is kept (no second model call for a send retry). After
 * `ANNOUNCE_MAX_ATTEMPTS` failures the work is PARKED: one `fo_announce_parked` audit line (no name)
 * and one log line, then it is dropped. Nothing is lost silently: the deal itself is live and on
 * /contracts; only the post is missing, and the audit line says so. A send whose outcome is unknown
 * (the request left, no answer) is NOT retried (the message may exist); it is logged. A process
 * crash between claim and post loses the in-memory steps; the window is one poll. A writer
 * failure is not a post failure: the line falls back to a fixed template (writer.ts) and posts.
 */

export const ANNOUNCE_CLAIM_LIMIT = 10
export const ANNOUNCE_MAX_ATTEMPTS = 4
export const ANNOUNCE_BACKOFF_MS = 60_000
/** Default deals are posted as one roundup after this long with no new one. */
export const ROUNDUP_QUIET_MS = 60_000
/** Claiming stops while this much work waits (an outage must not grow memory without bound). */
export const ANNOUNCE_MAX_QUEUE = 50

export interface AnnounceDeps {
  store: AnnounceStore
  /** Ray and Hal post through this (the channel lock of discord-ops applies). */
  ops: Pick<FoDiscordOps, 'send'>
  /**
   * Wade Barlow's post in the configured channel (his own token; the same channel lock). Absent:
   * no Barlow token is configured, the write-ups and the roundup are skipped (one log line) and
   * Ray's lines still go out.
   */
  sendBarlow?: ((channelId: string, msg: BotMessage) => Promise<string>) | undefined
  /** The configured channel: Barlow posts here; a talk without a thread is announced here. */
  channelId: string
  /** The writer model for lines (`FO_MODEL`). */
  call: ModelCall
  /** Every club member's name, for the name check of a line; none when absent. */
  rosterNames?: () => Promise<readonly string[]>
  log: (m: string) => void
  now: () => Date
  roundupQuietMs?: number
  maxAttempts?: number
  backoffMs?: number
}

export interface Announcer {
  /** One pass: claim, then post what is due and allowed by the switches. Never throws. */
  run(settings: FoSettings): Promise<void>
  /** Work waiting in memory (tests and logs). */
  pending(): number
}

type StepName = 'ray' | 'hal' | 'barlow'

interface Step {
  name: StepName
  done: boolean
  /** The written line once made; null = nothing may be posted for this step. */
  line?: string | null
}

interface Work {
  /** For logs and the audit line: never a name. */
  label: string
  needs: SwitchName
  steps: Step[]
  attempts: number
  notBefore: number
  /** What the steps need. */
  data:
    | { kind: 'signed'; row: AnnounceRow }
    | { kind: 'undo'; row: ChangeRow }
    | { kind: 'override'; row: ChangeRow; terms: DealTerms }
    | { kind: 'roundup'; rows: AnnounceRow[] }
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const termsOf = (d: { contractType: string; capHit: number; lengthYears: number }): DealTerms => ({
  contractType: d.contractType === 'one-way' ? 'one-way' : 'two-way',
  capHit: d.capHit,
  seasons: d.lengthYears,
})

const barlowDealOf = (r: AnnounceRow): BarlowDeal => ({
  name: r.gamertag,
  contractType: r.deal.contractType,
  capHit: r.deal.capHit,
  lengthYears: r.deal.lengthYears,
})

const message = (content: string): BotMessage => ({ content, allowed_mentions: { parse: [] } })

export function createAnnouncer(deps: AnnounceDeps): Announcer {
  const { store, log } = deps
  const quietMs = deps.roundupQuietMs ?? ROUNDUP_QUIET_MS
  const maxAttempts = deps.maxAttempts ?? ANNOUNCE_MAX_ATTEMPTS
  const backoffMs = deps.backoffMs ?? ANNOUNCE_BACKOFF_MS

  if (deps.sendBarlow === undefined)
    log(
      '[frontoffice] announce: FO_TOKEN_BARLOW is not set, Barlow write-ups and the deadline roundup are skipped; Ray and Hal still post',
    )

  const queue: Work[] = []
  let roundup: { rows: AnnounceRow[]; lastAt: number } | null = null
  let busy = false

  function enqueueSigned(row: AnnounceRow): void {
    if (row.pressLevel === 'out') {
      log(`[frontoffice] announce talk ${String(row.id)}: press level out, no post`)
      return
    }
    if (row.origin === 'default') {
      const at = deps.now().getTime()
      const buf = roundup ?? { rows: [], lastAt: at }
      buf.rows.push(row)
      buf.lastAt = at
      roundup = buf
      return
    }
    const steps: Step[] = [{ name: 'ray', done: false }]
    if (row.deal.capHit >= FO_LIMITS.halDealCapHit) steps.push({ name: 'hal', done: false })
    if (deps.sendBarlow !== undefined) steps.push({ name: 'barlow', done: false })
    queue.push({
      label: `talk ${String(row.id)}`,
      needs: 'talksOn',
      steps,
      attempts: 0,
      notBefore: 0,
      data: { kind: 'signed', row },
    })
  }

  function enqueueChange(row: ChangeRow): void {
    if (row.pressLevel === 'out') {
      log(`[frontoffice] announce talk ${String(row.id)}: press level out, no post`)
      return
    }
    if (row.kind === 'reversed') {
      queue.push({
        label: `talk ${String(row.id)} undo`,
        needs: 'talksOn',
        steps: [{ name: 'ray', done: false }],
        attempts: 0,
        notBefore: 0,
        data: { kind: 'undo', row },
      })
      return
    }
    if (row.deal === null) {
      log(`[frontoffice] announce talk ${String(row.id)}: no deal on record, no post`)
      return
    }
    queue.push({
      label: `talk ${String(row.id)} override`,
      needs: 'talksOn',
      steps: [{ name: 'ray', done: false }],
      attempts: 0,
      notBefore: 0,
      data: { kind: 'override', row, terms: termsOf(row.deal) },
    })
  }

  const spendFor = (): FoSpend => ({
    kind: 'announce',
    refId: null,
    // An announcement has no talk id; the deal is done, so the running limit share applies.
    gate: (estimate) => spendGate({ store, now: deps.now }, null, estimate, { phase: 'running' }),
  })

  async function names(): Promise<readonly string[]> {
    try {
      return (await deps.rosterNames?.()) ?? []
    } catch {
      return []
    }
  }

  /** The line of one step; null means nothing is posted for it. Makes the model call at most once per step. */
  async function lineOf(w: Work, s: Step): Promise<string | null> {
    if (s.line !== undefined) return s.line
    const record = foRecorder(store)
    let text: string | null = null
    const d = w.data
    if (s.name === 'barlow') {
      const rows = d.kind === 'signed' ? [d.row] : d.kind === 'roundup' ? d.rows : []
      const out = await writeBarlowPost({
        deals: rows.map(barlowDealOf),
        kind: d.kind === 'roundup' ? 'roundup' : 'signing',
        call: deps.call,
        record,
        gate: (estimate) => spendFor().gate(estimate),
        pressLevel: rows.some((r) => r.pressLevel === 'easy') ? 'easy' : 'full',
        rosterNames: await names(),
      })
      text = out.text
    } else if (d.kind === 'signed' || d.kind === 'undo' || d.kind === 'override') {
      const isSigned = d.kind === 'signed'
      const row = d.row
      const terms = isSigned ? termsOf(d.row.deal) : d.kind === 'override' ? d.terms : undefined
      const key = s.name === 'hal' ? 'toast' : isSigned ? 'announce' : d.kind
      const input: FoBriefInput = {
        speaker: s.name === 'hal' ? 'hal' : 'ray',
        key,
        present: [s.name === 'hal' ? 'hal' : 'ray'],
        player: { name: row.gamertag, pressLevel: row.pressLevel },
        ...(terms === undefined ? {} : { deal: terms }),
        rosterNames: await names(),
      }
      const out = await writeFoLine({
        input,
        call: deps.call,
        record,
        spend: spendFor(),
        seed: row.id,
      })
      // Ray's line ends the talks: code adds the closing sentence (the toast has none).
      text = out.text === null ? null : withCloser(key, out.text)
    }
    s.line = text
    return text
  }

  async function post(w: Work, s: Step, text: string): Promise<void> {
    const d = w.data
    if (s.name === 'barlow') {
      if (deps.sendBarlow === undefined) throw new Error('no Barlow sender')
      await deps.sendBarlow(deps.channelId, message(text))
      return
    }
    const threadId = d.kind === 'roundup' ? null : d.row.threadId
    await deps.ops.send(s.name satisfies FoBotId, threadId ?? deps.channelId, message(text))
  }

  async function park(w: Work): Promise<void> {
    const left = w.steps.filter((s) => !s.done).map((s) => s.name)
    log(
      `[frontoffice] announce ${w.label}: parked after ${String(w.attempts)} tries, not posted: ${left.join(', ')}`,
    )
    try {
      await store.audit({
        kind: 'fo_announce_parked',
        target: w.label,
        summary: `Announcement of ${w.label} parked after ${String(w.attempts)} failed tries; not posted: ${left.join(', ')}`,
      })
    } catch (err: unknown) {
      log(`[frontoffice] announce ${w.label}: the audit line failed (${reason(err)})`)
    }
  }

  /** Runs the steps still to do. Returns true when the work is finished (done or parked). */
  async function process(w: Work): Promise<boolean> {
    for (const s of w.steps) {
      if (s.done) continue
      try {
        const text = await lineOf(w, s)
        if (text !== null) await post(w, s, text)
        s.done = true
      } catch (err: unknown) {
        if (err instanceof WebhookOutcomeUnknownError) {
          // The message may exist: never post it again.
          s.done = true
          log(
            `[frontoffice] announce ${w.label}: ${s.name} outcome unknown, not retried; check the channel`,
          )
          continue
        }
        w.attempts++
        log(
          `[frontoffice] announce ${w.label}: ${s.name} failed (${reason(err)}), try ${String(w.attempts)}`,
        )
        if (w.attempts >= maxAttempts) {
          await park(w)
          return true
        }
        w.notBefore = deps.now().getTime() + backoffMs * 2 ** (w.attempts - 1)
        return false
      }
    }
    return true
  }

  async function claim(): Promise<void> {
    if (queue.length >= ANNOUNCE_MAX_QUEUE) {
      log('[frontoffice] announce: the queue is full, not claiming more until it drains')
      return
    }
    const room = Math.min(ANNOUNCE_CLAIM_LIMIT, ANNOUNCE_MAX_QUEUE - queue.length)
    try {
      for (const row of await store.claimAnnouncements(room)) enqueueSigned(row)
    } catch (err: unknown) {
      log(`[frontoffice] announce: claim failed (${reason(err)})`)
    }
    try {
      for (const row of await store.claimChanges(room)) enqueueChange(row)
    } catch (err: unknown) {
      log(`[frontoffice] announce: claim of changes failed (${reason(err)})`)
    }
  }

  return {
    pending: () => queue.length + (roundup === null ? 0 : 1),

    async run(settings) {
      if (busy) return
      busy = true
      try {
        await claim()
        const now = deps.now().getTime()
        if (roundup !== null && settings.deadlineOn && now - roundup.lastAt >= quietMs) {
          const rows = roundup.rows
          roundup = null
          if (deps.sendBarlow === undefined) {
            log('[frontoffice] announce: no Barlow token, the deadline roundup is not posted')
          } else
            queue.push({
              label: 'deadline roundup',
              needs: 'deadlineOn',
              steps: [{ name: 'barlow', done: false }],
              attempts: 0,
              notBefore: 0,
              data: { kind: 'roundup', rows },
            })
        }
        for (const w of [...queue]) {
          if (!settings[w.needs]) continue
          if (deps.now().getTime() < w.notBefore) continue
          if (await process(w)) queue.splice(queue.indexOf(w), 1)
        }
      } catch (err: unknown) {
        log(`[frontoffice] announce: ${reason(err)}`)
      } finally {
        busy = false
      }
    },
  }
}

/**
 * The two pass steps for the service (`FoPassStep`). Both call the same announcer: the talk
 * announcements need `talks_on`, the deadline roundup needs `deadline_on`, and the announcer checks
 * each piece of work against its own switch, so claimed work waits (it is not lost) while its
 * switch is OFF. `resolve` returns null until the Discord side has started.
 */
export function announceSteps(resolve: () => Announcer | null): FoPassStep[] {
  const run = (s: FoSettings): Promise<void> => resolve()?.run(s) ?? Promise.resolve()
  return [
    { name: 'announce', needs: 'talksOn', run },
    { name: 'announce-deadline', needs: 'deadlineOn', run },
  ]
}

/**
 * Barlow's sender: his own bot token, REST only (no gateway), and the channel lock: it posts only
 * in the configured channel, never in a thread or anywhere else (a `FoTargetError` before anything
 * is sent). Errors name the HTTP status only, never the token.
 */
export function createBarlowSender(args: {
  token: string
  channelId: string
  fetchImpl?: typeof fetch
}): (channelId: string, msg: BotMessage) => Promise<string> {
  return async (channelId, msg) => {
    if (channelId !== args.channelId) throw new FoTargetError()
    return sendBotMessage(args.token, channelId, msg, args.fetchImpl ?? fetch)
  }
}

/** The env variable of Barlow's token (optional; the same bot as `PRESS_TOKEN_BARLOW`). */
export const BARLOW_TOKEN_VAR = 'FO_TOKEN_BARLOW'

/** The sender when `FO_TOKEN_BARLOW` is set, else undefined (the write-ups are skipped). */
export function barlowSenderFromEnv(
  env: Record<string, string | undefined>,
  channelId: string,
  fetchImpl?: typeof fetch,
): AnnounceDeps['sendBarlow'] {
  const token = env[BARLOW_TOKEN_VAR]?.trim() ?? ''
  if (token === '') return undefined
  return createBarlowSender({ token, channelId, ...(fetchImpl === undefined ? {} : { fetchImpl }) })
}
