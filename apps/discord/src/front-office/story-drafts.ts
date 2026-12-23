// Story editor drafts in the front-office service (spec 5.5, 5.6):
// - posts the front-office drafts that are `queued` or `approved` as their bot (the same claim as
//   the reporter posts: memory/editor/post-reporter.ts);
// - sends the GM one private message from Ray for each `waiting` draft (any author), with the
//   draft, its why, "Expires at 06:00" and the Post and Skip buttons;
// - handles the buttons: Post = `waiting → approved` (the news service posts an approved reporter
//   draft, this service an approved front-office draft, in their next loop); Skip = `skipped`.
//   Only the GM may click; a draft of an ended night says "expired".
//
// One DM per draft, never a reminder: the DM's id is saved on the draft (waiting → waiting, tried up
// to 3 times) and a draft with a DM id is never sent again. A failed DM saves the id `failed`: it is
// not tried again (a send with an unknown outcome may have arrived). The Press Box still lists the
// draft. Cook drafts (`/gm cook`) get no DM: the GM sees them in the private cook reply.
// "Leave me out" is checked again before each post and each DM (post-reporter.ts): a draft about or
// naming an `out` player moves to `skipped`; when the press levels cannot be read, nothing is sent.
// Nothing here runs unless `STORY_EDITOR=on` (front-office-main.ts). No log line holds draft text.
//
// Lead follow-up: the pass is a front-office poll step, and a step must name one of the service's
// switches (`FoPassStep.needs` in service.ts, outside this task's "May edit"). It uses `talks_on`:
// with talks OFF the front-office drafts and the DMs wait (approved reporter drafts still post from
// the news service).
import { REPORTERS, draftExpired, type DraftStatus, type StoryDraft } from '@eanhl/db/news'
import { sendBotMessage } from '../bot-rest.ts'
import {
  draftLeavesOut,
  loadLeftOut,
  postDraftsOf,
  retryWrite,
  type DraftPostDeps,
  type LeftOut,
  type StoryMessage,
} from '../memory/editor/post-reporter.ts'
import type { EditorMode } from '../memory/editor/run.ts'
import type { FoBotId } from './config.ts'
import type { FoCtx, FoReply, FoRoute } from './gateway.ts'

export const STORY_GM_ONLY_TEXT = 'GM only.'
export const STORY_EXPIRED_TEXT = 'This draft has expired. Nothing was posted.'
export const STORY_GONE_TEXT = 'This draft was already handled.'
export const STORY_APPROVED_TEXT = 'Approved. It posts in the next few minutes.'
export const STORY_SKIPPED_TEXT = 'Skipped. Nothing was posted.'
export const STORY_EDITOR_OFF_TEXT =
  'The story editor is off or in log mode. Nothing changed and nothing posts.'
export const STORY_TRIAL_TEXT = 'The front office is in trial mode. Nothing changed.'

/** A DM id that marks "a DM was tried and failed": never tried again. */
export const DM_FAILED = 'failed'

/** Discord's message limit. */
const MESSAGE_MAX = 2000

const API = 'https://discord.com/api/v10'

export type StoryAction = 'post' | 'skip'

/** `fo:story:<post|skip>:<draft id>` */
export const storyButtonId = (action: StoryAction, draftId: number): string =>
  `fo:story:${action}:${String(draftId)}`

const ROW = 1
const BUTTON = 2
const SECONDARY = 2
const SUCCESS = 3

/** The Post and Skip buttons of a draft's DM. */
export function storyDmComponents(draftId: number): unknown[] {
  return [
    {
      type: ROW,
      components: [
        { type: BUTTON, style: SUCCESS, label: 'Post', custom_id: storyButtonId('post', draftId) },
        {
          type: BUTTON,
          style: SECONDARY,
          label: 'Skip',
          custom_id: storyButtonId('skip', draftId),
        },
      ],
    },
  ]
}

const FO_NAMES: Readonly<Record<FoBotId, string>> = {
  ray: 'Ray Dufresne',
  bunk: 'Bunk McAllister',
  hal: 'Hal Brennan',
  dot: 'Dot Vasquez',
  sully: 'Sully Price',
}

function authorName(d: StoryDraft): string {
  return d.author.kind === 'fo' ? FO_NAMES[d.author.id] : REPORTERS[d.author.id].name
}

const cut = (s: string, n: number): string => {
  const cps = Array.from(s)
  return cps.length <= n ? s : `${cps.slice(0, Math.max(0, n - 1)).join('')}…`
}

/**
 * The DM text: who would post it (and if it is a reply), the draft, its why and the end. The draft
 * is cut so the whole DM fits Discord's 2000 characters; the end line always stays.
 */
export function storyDmText(d: StoryDraft): string {
  const kind = d.replyToMessageId === null ? 'a post in #chel' : 'a reply in #chel'
  const head = `Story draft ${String(d.id)}: ${authorName(d)}, ${kind}.`
  const why = `Why: ${cut(d.why, 300)}`
  const end = 'Expires at 06:00.'
  const fixed = [...head].length + [...why].length + [...end].length + 6 // the line breaks
  const body = cut(d.body, MESSAGE_MAX - fixed)
  return `${head}\n\n${body}\n\n${why}\n${end}`
}

export interface FoStoryPassDeps extends DraftPostDeps {
  /** False in FO_MODE trial: front-office drafts are not posted or marked (no fact is saved). */
  foLive: boolean
  /** Post as a front-office bot in the front-office channel; returns the message id. */
  postAs(bot: FoBotId, body: StoryMessage): Promise<string>
  /** One DM to the GM from Ray; returns the message id. */
  dmOperator(content: string, components: unknown[]): Promise<string>
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * One pass: post the front-office drafts, then DM the waiting drafts that have no DM yet. Returns
 * the number of messages sent (posts and DMs). Never throws.
 */
export async function foStoryDraftPass(deps: FoStoryPassDeps): Promise<number> {
  // One "Leave me out" read for the whole pass, made only when there is something to send; a failed
  // read sends nothing (fail closed).
  let outRead: Promise<LeftOut> | null = null
  const out = (): Promise<LeftOut> => (outRead ??= loadLeftOut(deps))
  let sent = 0
  if (deps.foLive) {
    sent = await postDraftsOf(
      deps,
      'fo',
      (d) => (body) => {
        if (d.author.kind !== 'fo') return Promise.reject(new Error('not a front-office draft'))
        return deps.postAs(d.author.id, body)
      },
      out,
    )
  }
  let waiting: StoryDraft[]
  try {
    waiting = await deps.listDrafts({ statuses: ['waiting'] })
  } catch (err: unknown) {
    deps.log(`[story] DMs: drafts not read (${reason(err)})`)
    return sent
  }
  waiting = waiting.filter(
    (d) => d.status === 'waiting' && d.dmMessageId === null && d.origin !== 'cook',
  )
  if (waiting.length === 0) return sent
  let leftOut: LeftOut
  try {
    leftOut = await out()
  } catch (err: unknown) {
    deps.log(`[story] DMs: press levels not read (${reason(err)}); nothing sent this pass`)
    return sent
  }
  for (const d of waiting) {
    const id = String(d.id)
    try {
      if (draftExpired(d, deps.now())) {
        await deps.setDraftStatus(d.id, ['waiting'], 'expired')
        continue
      }
      if (draftLeavesOut(d, leftOut)) {
        if (await deps.setDraftStatus(d.id, ['waiting'], 'skipped')) {
          deps.log(`[story] skipped: left out (draft ${id}, no DM)`)
        }
        continue
      }
      let dmId: string
      try {
        dmId = await deps.dmOperator(storyDmText(d), storyDmComponents(d.id))
      } catch (err: unknown) {
        deps.log(`[story] draft ${id}: DM to the GM not sent (${reason(err)}); not tried again`)
        dmId = DM_FAILED
      }
      // waiting → waiting with the DM id: a second pass never DMs it again. A click that came
      // first (approved, skipped) is kept: then the id is not saved, and the draft no longer waits.
      await retryWrite(
        () => deps.setDraftStatus(d.id, ['waiting'], 'waiting', { dmMessageId: dmId }),
        deps.sleep,
      )
      if (dmId !== DM_FAILED) {
        sent++
        deps.log(`[story] draft ${id}: DM sent to the GM`)
      }
    } catch (err: unknown) {
      deps.log(`[story] draft ${id}: ${reason(err)}`)
    }
  }
  return sent
}

export interface FoStoryButtonDeps {
  /** `STORY_EDITOR`: only `on` posts, so a click does nothing in the other modes. */
  mode: EditorMode
  /** False in FO_MODE trial: a front-office draft is not posted. */
  foLive: boolean
  /** One draft by id, whatever its status. */
  getDraft(id: number): Promise<StoryDraft | null>
  setDraftStatus(id: number, from: DraftStatus[], to: DraftStatus): Promise<boolean>
}

/**
 * A Post or Skip click. Only the GM. An expired draft (swept already, or its night has ended) says
 * "expired" (a waiting one becomes `expired`); any other draft that no longer waits changes
 * nothing. Post = `waiting → approved`, Skip = `waiting → skipped`.
 */
export async function onFoStoryButton(
  deps: FoStoryButtonDeps & { reply(text: string): Promise<void> },
  action: StoryAction,
  draftId: number,
  userId: string,
  gmUserId: string,
  now: Date,
): Promise<void> {
  if (userId !== gmUserId) {
    await deps.reply(STORY_GM_ONLY_TEXT)
    return
  }
  if (deps.mode !== 'on') {
    await deps.reply(STORY_EDITOR_OFF_TEXT)
    return
  }
  const d = await deps.getDraft(draftId)
  if (d === null) {
    await deps.reply(STORY_GONE_TEXT)
    return
  }
  if (d.status === 'expired') {
    await deps.reply(STORY_EXPIRED_TEXT)
    return
  }
  if (d.status !== 'waiting') {
    await deps.reply(STORY_GONE_TEXT)
    return
  }
  if (draftExpired(d, now)) {
    await deps.setDraftStatus(d.id, ['waiting'], 'expired')
    await deps.reply(STORY_EXPIRED_TEXT)
    return
  }
  if (action === 'post' && d.author.kind === 'fo' && !deps.foLive) {
    await deps.reply(STORY_TRIAL_TEXT)
    return
  }
  const to: DraftStatus = action === 'post' ? 'approved' : 'skipped'
  const moved = await deps.setDraftStatus(d.id, ['waiting'], to)
  if (!moved) await deps.reply(STORY_GONE_TEXT)
  else await deps.reply(action === 'post' ? STORY_APPROVED_TEXT : STORY_SKIPPED_TEXT)
}

/** The gateway handler of the story buttons (`FoHandlers.onStory`). */
export function storyButtonHandler(
  deps: FoStoryButtonDeps,
): (ctx: FoCtx, route: Extract<FoRoute, { kind: 'story' }>) => Promise<FoReply> {
  return async (ctx, route) => {
    let text = STORY_GONE_TEXT
    await onFoStoryButton(
      {
        ...deps,
        reply: (t) => {
          text = t
          return Promise.resolve()
        },
      },
      route.action,
      route.draftId,
      ctx.userId,
      ctx.config.gmUserId,
      ctx.deps.now(),
    )
    return { text }
  }
}

/**
 * The real DM: open (or reuse) the DM channel with the GM, then post one message with the buttons
 * and no pings. Errors name the HTTP status or the error kind only, never the token.
 */
export function restDmOperator(
  token: string,
  gmUserId: string,
  fetchImpl: typeof fetch = fetch,
): (content: string, components: unknown[]) => Promise<string> {
  return async (content, components) => {
    let res: Response
    try {
      res = await fetchImpl(`${API}/users/@me/channels`, {
        method: 'POST',
        headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipient_id: gmUserId }),
        signal: AbortSignal.timeout(15_000),
      })
    } catch (err: unknown) {
      throw new Error(`Discord bot request failed (${err instanceof Error ? err.name : 'Error'})`)
    }
    if (!res.ok) throw new Error(`Discord bot HTTP ${String(res.status)}`)
    const json = (await res.json().catch(() => null)) as { id?: unknown } | null
    if (typeof json?.id !== 'string') throw new Error('Discord bot response had no DM channel id')
    return sendBotMessage(
      token,
      json.id,
      { content, allowed_mentions: { parse: [] }, components },
      fetchImpl,
    )
  }
}
