// Story editor, posting the drafts (spec 5.5, 5.6). The news service posts the reporter drafts
// (`postReporterDrafts`); the front-office service posts its own drafts with the same
// `postOneDraft` (front-office/story-drafts.ts). The draft text was written and checked when the
// draft was made: here it is only sent.
//
// One row, one post (the claim):
// - There is no "posting" status, so the claim is the move `queued|approved → posted`, made with
//   the compare-and-set `setDraftStatus` BEFORE the send. Only one caller wins that move (two
//   loops, or the news and the front-office service); the loser sends nothing.
// - After the send, the row gets its `postedMessageId` (posted → posted). The reader skips a
//   message with that id, so the editor never reads its own post as news.
// - A failed send moves `posted → failed` and logs. A failed draft is never tried again: a send
//   whose outcome is unknown may have posted, and a second try could post twice.
// - A draft whose night has ended moves to `expired` and is not sent.
// - Only `queued` and `approved` drafts are read: `logged` (log mode), `waiting` (no click yet)
//   and every end state are never picked.
// - A posted draft with `factToSave` saves that event (its dedupe key keeps it single).
// - After a good send, the id write is tried up to 3 times (a short wait between): a lost id lets
//   the reader see the editor's own post as a new message.
// - "Leave me out" is checked again at post time (a player may have asked since the draft was
//   made): when the fact's subjects hold an `out` player, or the text names one (name, gamertag or
//   nickname, whole words, any case), the draft moves to `skipped` and is not sent. The reply
//   target's member is not known on the draft (only its message id), so it is not checked here.
//   When the press levels or the roster cannot be read, nothing is sent this pass (fail closed).
//
// No post pings anyone: `allowed_mentions.parse` is empty. A reply keeps the reply rule:
// `message_reference` and `replied_user: false`. It never throws: errors are logged
// (`[story] ...`, no draft text).
import {
  draftExpired,
  type DraftStatus,
  type MemoryEventDraft,
  type PressLevel,
  type ReporterId,
  type StoryDraft,
} from '@eanhl/db/news'
import type { ListDraftsArgs } from '@eanhl/db/queries'
import type { BotMessage } from '../../bot-rest.ts'
import type { EditorMode, EditorRosterEntry } from './run.ts'

/** A draft as a Discord message body. */
export interface StoryMessage extends BotMessage {
  allowed_mentions: { parse: never[]; replied_user?: false }
}

/** The statuses a poster may pick: queued (posts by itself) and approved (the GM clicked Post). */
export const POSTABLE: readonly DraftStatus[] = ['queued', 'approved']

/** The "Leave me out" reads: the press levels (null = every player with a profile) and the roster. */
export interface LeftOutDeps {
  loadPressLevels(ids: number[] | null): Promise<Map<number, PressLevel>>
  roster(): Promise<EditorRosterEntry[]>
}

export interface DraftPostDeps extends LeftOutDeps {
  listDrafts(args: ListDraftsArgs): Promise<StoryDraft[]>
  setDraftStatus(
    id: number,
    from: DraftStatus[],
    to: DraftStatus,
    extra?: { dmMessageId?: string; postedMessageId?: string },
  ): Promise<boolean>
  saveFact(e: MemoryEventDraft): Promise<void>
  now(): Date
  log(m: string): void
  /** The wait between two tries of an id write. Default: a real timer. */
  sleep?(ms: number): Promise<void>
}

export interface ReporterPostDeps extends DraftPostDeps {
  /** Post as this reporter's bot in #chel; returns the message id. */
  send(reporter: ReporterId, body: StoryMessage): Promise<string>
}

export type PostOutcome = 'posted' | 'expired' | 'taken' | 'failed' | 'left_out'

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** Tries of an id write after a good send, and the wait between two tries. */
export const ID_WRITE_TRIES = 3
export const ID_WRITE_GAP_MS = 500

const realSleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** Runs `fn` up to `ID_WRITE_TRIES` times while it throws; the last error is thrown. */
export async function retryWrite<T>(
  fn: () => Promise<T>,
  sleep: (ms: number) => Promise<void> = realSleep,
): Promise<T> {
  let last: unknown
  for (let i = 0; i < ID_WRITE_TRIES; i++) {
    if (i > 0) await sleep(ID_WRITE_GAP_MS)
    try {
      return await fn()
    } catch (err: unknown) {
      last = err
    }
  }
  throw last
}

/** The "Leave me out" players at post time: their ids and every name they go by. */
export interface LeftOut {
  ids: ReadonlySet<number>
  names: readonly string[]
}

/** Reads the press levels and the roster now. Throws when either read fails (the caller sends nothing). */
export async function loadLeftOut(deps: LeftOutDeps): Promise<LeftOut> {
  const [levels, roster] = await Promise.all([deps.loadPressLevels(null), deps.roster()])
  const ids = new Set<number>()
  for (const [id, level] of levels) if (level === 'out') ids.add(id)
  for (const r of roster) if (r.pressLevel === 'out') ids.add(r.playerId)
  const names = roster
    .filter((r) => ids.has(r.playerId))
    .flatMap((r) => [r.name, r.gamertag, ...r.nicknames])
    .map((n) => n.trim())
    .filter((n) => [...n].length >= 2)
  return { ids, names }
}

const escapeRe = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** True when `text` holds `name` as whole words (any case; a letter, digit or _ next to it is a different word). */
export function namesPlayer(text: string, name: string): boolean {
  const re = new RegExp(`(?<![\\p{L}\\p{N}_])${escapeRe(name)}(?![\\p{L}\\p{N}_])`, 'iu')
  return re.test(text)
}

/** True when the draft is about, or names, a "Leave me out" player. */
export function draftLeavesOut(d: StoryDraft, out: LeftOut): boolean {
  if (d.factToSave?.subjectPlayerIds.some((id) => out.ids.has(id)) === true) return true
  // The why is printed in Ray's DM, so it counts too.
  return out.names.some((n) => namesPlayer(d.body, n) || namesPlayer(d.why, n))
}

/** The message body of a draft: no pings; a reply adds the reference and `replied_user: false`. */
export function draftMessage(d: StoryDraft): StoryMessage {
  if (d.replyToMessageId === null) return { content: d.body, allowed_mentions: { parse: [] } }
  return {
    content: d.body,
    allowed_mentions: { parse: [], replied_user: false },
    message_reference: { message_id: d.replyToMessageId, fail_if_not_exists: false },
  }
}

/** Who a draft is by, for a log line. */
function whoOf(d: StoryDraft): string {
  return `${d.author.kind} ${d.author.id}`
}

/**
 * Posts one `queued` or `approved` draft with `send`: the expiry check, the claim, the send, the
 * message id, the fact. Throws only when the store throws before the send.
 */
export async function postOneDraft(
  deps: DraftPostDeps,
  d: StoryDraft,
  send: (body: StoryMessage) => Promise<string>,
  out: LeftOut,
): Promise<PostOutcome> {
  if (draftExpired(d, deps.now())) {
    if (await deps.setDraftStatus(d.id, [...POSTABLE], 'expired')) {
      deps.log(`[story] draft ${String(d.id)} (${whoOf(d)}): expired, not posted`)
    }
    return 'expired'
  }
  if (draftLeavesOut(d, out)) {
    if (await deps.setDraftStatus(d.id, [...POSTABLE], 'skipped')) {
      deps.log(`[story] skipped: left out (draft ${String(d.id)}, ${whoOf(d)})`)
    }
    return 'left_out'
  }
  // The claim: only one caller moves the row to `posted`; the others send nothing.
  if (!(await deps.setDraftStatus(d.id, [...POSTABLE], 'posted'))) return 'taken'
  let messageId: string
  try {
    messageId = await send(draftMessage(d))
  } catch (err: unknown) {
    deps.log(`[story] draft ${String(d.id)} (${whoOf(d)}): not posted (${reason(err)})`)
    try {
      await deps.setDraftStatus(d.id, ['posted'], 'failed')
    } catch (err2: unknown) {
      deps.log(`[story] draft ${String(d.id)}: could not mark it failed (${reason(err2)})`)
    }
    return 'failed'
  }
  try {
    await retryWrite(
      () => deps.setDraftStatus(d.id, ['posted'], 'posted', { postedMessageId: messageId }),
      deps.sleep,
    )
  } catch (err: unknown) {
    // The post is out; only its id is missing (the reader may then see it as a new message).
    deps.log(`[story] draft ${String(d.id)}: posted, the message id not saved (${reason(err)})`)
  }
  if (d.factToSave !== null) {
    try {
      await deps.saveFact(d.factToSave)
    } catch (err: unknown) {
      deps.log(`[story] draft ${String(d.id)}: posted, the fact not saved (${reason(err)})`)
    }
  }
  deps.log(`[story] draft ${String(d.id)} (${whoOf(d)}): posted`)
  return 'posted'
}

/**
 * Posts the drafts of one author kind that are `queued` or `approved`, oldest first, with `sendOf`.
 * `out` reads the "Leave me out" players (the caller may share one read over a pass); absent = read
 * here. It is read only when there is a draft to post. Returns the number posted. Never throws.
 */
export async function postDraftsOf(
  deps: DraftPostDeps,
  authorKind: 'reporter' | 'fo',
  sendOf: (d: StoryDraft) => (body: StoryMessage) => Promise<string>,
  out?: () => Promise<LeftOut>,
): Promise<number> {
  let drafts: StoryDraft[]
  try {
    drafts = await deps.listDrafts({ statuses: [...POSTABLE], authorKind })
  } catch (err: unknown) {
    deps.log(`[story] posts: drafts not read (${reason(err)})`)
    return 0
  }
  drafts = drafts.filter((d) => d.author.kind === authorKind)
  if (drafts.length === 0) return 0
  let leftOut: LeftOut
  try {
    leftOut = await (out ?? (() => loadLeftOut(deps)))()
  } catch (err: unknown) {
    deps.log(`[story] posts: press levels not read (${reason(err)}); nothing sent this pass`)
    return 0
  }
  let posted = 0
  for (const d of drafts) {
    try {
      if ((await postOneDraft(deps, d, sendOf(d), leftOut)) === 'posted') posted++
    } catch (err: unknown) {
      deps.log(`[story] draft ${String(d.id)}: ${reason(err)}`)
    }
  }
  return posted
}

/** The news service's pass: post the reporter drafts as their bots. Returns the number posted. */
export async function postReporterDrafts(deps: ReporterPostDeps): Promise<number> {
  return postDraftsOf(deps, 'reporter', (d) => (body) => {
    if (d.author.kind !== 'reporter') return Promise.reject(new Error('not a reporter draft'))
    return deps.send(d.author.id, body)
  })
}

/**
 * Why the news service does not post the drafts; null when it does. Only `STORY_EDITOR=on`, a desk
 * out of test mode (`NEWS_DRY_RUN=0`) and the reporter bots (`PRESS_MODE=live`) post.
 */
export function reporterPostingOff(a: {
  mode: EditorMode
  dryRun: boolean
  hasBots: boolean
}): string | null {
  if (a.mode === 'off') return 'the story editor is off'
  if (a.mode === 'log') return 'log mode: nothing posts'
  if (a.dryRun) return 'the news desk is in test mode (NEWS_DRY_RUN)'
  if (!a.hasBots) return 'no reporter bots (PRESS_MODE=live)'
  return null
}
