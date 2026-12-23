// `/gm cook` (spec 5.6): the GM runs the story editor now. The run reads #chel after the cursor,
// saves the items, and drafts up to 3 next beats steered by the GM's direction. The GM sees the
// drafts in the private reply, each with Post and Skip.
//
// - GM only (the same check as `/gm testscrum`). Live only: the editor reads #chel, and in trial
//   the press channel is the test channel.
// - `STORY_EDITOR=off`: the reply says so, nothing runs. `log`: the run saves and logs the drafts;
//   the reply says nothing will post and has no buttons.
// - Cook drafts are `waiting` (Task 6) and get no DM (Task 7). Post = `waiting → approved`: the
//   news service (reporter) or the frontoffice service (front office) posts it in its next loop.
//   Skip = `skipped`. A draft of an ended night says "expired".
// - The run keeps its own limits (night spend, month budget, time budget, the run lock).
// - Nothing here throws to the router: a failure is a short reply and a `[press] cook:` log line
//   (never the draft text).
//
// This file reaches no database code: the press gateway imports it, and the front-office simulator
// imports the press gateway (front-office/sim/sim-checks.test.ts forbids a db client in that
// graph, also a dynamic import). The real `CookDeps` come from `pressCookDeps`
// (memory/editor/db-store.ts), made once by the press service's entry point and given to
// `createRouter` (`cook`). Without it, `/gm cook` answers that it is not set up.
import { REPORTERS, draftExpired, type DraftStatus, type StoryDraft } from '@eanhl/db/news'
import type { PressConfig } from './config.ts'
import type { Reply } from './interactions.ts'
import {
  FO_FULL_NAMES,
  runStoryEditor,
  type EditorDeps,
  type EditorMode,
  type EditorResult,
} from '../memory/editor/run.ts'

export const COOK_TEXT = {
  gmOnly: 'Only the GM can do that.',
  off: 'The story editor is off (STORY_EDITOR=off). Nothing ran.',
  trial: 'The story editor reads #chel, and the press is in trial mode. Nothing ran.',
  noReader: 'The story editor cannot read #chel (no Barlow token). Nothing ran.',
  failed: 'The story editor run failed. Nothing was drafted.',
  logMode: 'log mode: nothing will post.',
  approved: 'Approved. It posts in the next few minutes.',
  skipped: 'Skipped. Nothing was posted.',
  expired: 'This draft has expired. Nothing was posted.',
  gone: 'That cook draft is not found.',
  notWired: 'The story editor is not set up in the press service. Nothing ran.',
} as const

/** Why a run drafted nothing (`EditorResult.stopped`), in plain words. */
const STOP_TEXT: Readonly<Record<string, string>> = {
  busy: 'another story editor run is busy. Try again in a minute.',
  'night limit': "the story editor's spend limit for tonight is used up.",
  'month budget': 'the monthly news budget is used up.',
  'time budget': 'the run ran out of time.',
  read: '#chel could not be read.',
  model: 'the model gave no answer.',
  error: 'the run failed (see the press log).',
  off: 'the story editor is off.',
}

/** A longer direction is cut to this (code points); the command allows 300. */
export const COOK_DIRECTION_MAX = 300
/** Discord's message limit. */
const MESSAGE_MAX = 2000
/** The why of a draft is cut to this in the reply. */
const WHY_MAX = 200

export type CookAction = 'post' | 'skip'

/** `press:cook:<post|skip>:<draft id>` */
export const cookButtonId = (action: CookAction, draftId: number): string =>
  `press:cook:${action}:${String(draftId)}`

const ID_RE = /^[1-9][0-9]{0,14}$/

/** A cook button's custom id, parsed; else null. */
export function routeCookId(customId: string): { action: CookAction; id: number } | null {
  const [prefix, kind, action, id, ...rest] = customId.split(':')
  if (prefix !== 'press' || kind !== 'cook' || rest.length > 0) return null
  if ((action !== 'post' && action !== 'skip') || id === undefined || !ID_RE.test(id)) return null
  return { action, id: Number(id) }
}

/** What a cook needs; tests give fakes. */
export interface CookDeps {
  mode: EditorMode
  /** The editor's deps (built on the first call); null: #chel cannot be read. May throw. */
  editor(): Promise<EditorDeps | null>
  /** One draft by id, whatever its status. */
  getDraft(id: number): Promise<StoryDraft | null>
  setDraftStatus(id: number, from: DraftStatus[], to: DraftStatus): Promise<boolean>
  now(): Date
  log(m: string): void
}

export interface CookReply {
  content: string
  components: unknown[]
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

const cut = (s: string, n: number): string => {
  const cps = Array.from(s)
  return cps.length <= n ? s : `${cps.slice(0, Math.max(0, n - 1)).join('')}…`
}

function authorName(d: StoryDraft): string {
  return d.author.kind === 'fo' ? FO_FULL_NAMES[d.author.id] : REPORTERS[d.author.id].name
}

const ROW = 1
const BUTTON = 2
const SECONDARY = 2
const SUCCESS = 3

/** One row per draft: Post n and Skip n. */
function cookComponents(drafts: readonly StoryDraft[]): unknown[] {
  return drafts.map((d, i) => ({
    type: ROW,
    components: [
      {
        type: BUTTON,
        style: SUCCESS,
        label: `Post ${String(i + 1)}`,
        custom_id: cookButtonId('post', d.id),
      },
      {
        type: BUTTON,
        style: SECONDARY,
        label: `Skip ${String(i + 1)}`,
        custom_id: cookButtonId('skip', d.id),
      },
    ],
  }))
}

/**
 * The reply text: a head line, then per draft its number, author, kind, text and why. The texts
 * share what is left of Discord's 2000 characters, so the whole reply always fits.
 */
function cookText(head: string, drafts: readonly StoryDraft[]): string {
  const parts = drafts.map((d, i) => {
    const kind = d.replyToMessageId === null ? 'a post in #chel' : 'a reply in #chel'
    return {
      top: `**${String(i + 1)}. ${authorName(d)}**, ${kind}:`,
      body: d.body,
      why: `Why: ${cut(d.why, WHY_MAX)}`,
    }
  })
  // head + per draft: "\n\n" top "\n" body "\n" why
  const fixed =
    Array.from(head).length +
    parts.reduce((n, p) => n + Array.from(p.top).length + Array.from(p.why).length + 4, 0)
  const each = parts.length === 0 ? 0 : Math.floor((MESSAGE_MAX - fixed) / parts.length)
  const lines = parts.map((p) => `${p.top}\n${cut(p.body, Math.max(20, each))}\n${p.why}`)
  return cut([head, ...lines].join('\n\n'), MESSAGE_MAX)
}

function stopText(r: EditorResult): string {
  return r.stopped === null ? 'nothing new to draft.' : (STOP_TEXT[r.stopped] ?? `${r.stopped}.`)
}

/**
 * `/gm cook [direction]`: run the editor now (origin `cook`, at most 3 beats) and list this run's
 * cook drafts. Never throws.
 */
export async function onGmCook(
  deps: CookDeps,
  config: PressConfig,
  userId: string,
  direction: string | null,
): Promise<CookReply> {
  const say = (content: string): CookReply => ({ content, components: [] })
  if (userId !== config.gmUserId) return say(COOK_TEXT.gmOnly)
  if (deps.mode === 'off') return say(COOK_TEXT.off)
  if (config.mode !== 'live') return say(COOK_TEXT.trial)
  try {
    const editor = await deps.editor()
    if (editor === null) return say(COOK_TEXT.noReader)
    const steer = Array.from(direction?.trim() ?? '')
      .slice(0, COOK_DIRECTION_MAX)
      .join('')
      .trim()
    const result = await runStoryEditor(editor, {
      origin: 'cook',
      direction: steer === '' ? null : steer,
      maxBeats: 3,
    })
    const drafts: StoryDraft[] = []
    for (const id of result.drafts) {
      const d = await deps.getDraft(id)
      if (d !== null && d.origin === 'cook') drafts.push(d)
    }
    const log = deps.mode === 'log'
    if (drafts.length === 0) {
      return say(`No drafts: ${stopText(result)}${log ? ` (${COOK_TEXT.logMode})` : ''}`)
    }
    const n = drafts.length
    const stopped = result.stopped === null ? '' : ` The run stopped early: ${stopText(result)}`
    const head = log
      ? `${String(n)} cook draft${n === 1 ? '' : 's'} saved. ${COOK_TEXT.logMode}${stopped}`
      : `${String(n)} cook draft${n === 1 ? '' : 's'}: Post or Skip each one. Each expires at 06:00.${stopped}`
    return { content: cookText(head, drafts), components: log ? [] : cookComponents(drafts) }
  } catch (err: unknown) {
    deps.log(`[press] cook: ${cut(reason(err), 200)}`)
    return say(COOK_TEXT.failed)
  }
}

/**
 * A cook Post or Skip click. Only the GM; nothing changes with the editor off. An expired draft
 * (swept, or its night has ended) says "expired"; a draft that no longer waits says what it is.
 * Post = `waiting → approved`, Skip = `waiting → skipped`.
 */
export async function onCookButton(
  deps: CookDeps,
  action: CookAction,
  draftId: number,
  userId: string,
  config: PressConfig,
): Promise<string> {
  if (userId !== config.gmUserId) return COOK_TEXT.gmOnly
  if (deps.mode === 'off') return COOK_TEXT.off
  const d = await deps.getDraft(draftId)
  if (d === null || d.origin !== 'cook') return COOK_TEXT.gone
  if (d.status === 'expired') return COOK_TEXT.expired
  if (d.status !== 'waiting') return `This draft was already handled (${d.status}).`
  if (draftExpired(d, deps.now())) {
    await deps.setDraftStatus(d.id, ['waiting'], 'expired')
    return COOK_TEXT.expired
  }
  const moved = await deps.setDraftStatus(
    d.id,
    ['waiting'],
    action === 'post' ? 'approved' : 'skipped',
  )
  if (!moved) return 'This draft was already handled.'
  return action === 'post' ? COOK_TEXT.approved : COOK_TEXT.skipped
}

// ── The router's handlers (gateway.ts) ──────────────────────────────────────

/** `/gm cook`; `cook` undefined = the press service did not set the editor up. */
export async function gmCookHandler(
  cook: CookDeps | undefined,
  config: PressConfig,
  userId: string,
  direction: string | null,
): Promise<Reply & { components?: unknown[] }> {
  if (cook === undefined) {
    const text = userId === config.gmUserId ? COOK_TEXT.notWired : COOK_TEXT.gmOnly
    return { kind: 'ephemeral', text }
  }
  const r = await onGmCook(cook, config, userId, direction)
  return { kind: 'ephemeral', text: r.content, components: r.components }
}

/** A cook Post or Skip button. */
export async function cookButtonHandler(
  cook: CookDeps | undefined,
  config: PressConfig,
  action: CookAction,
  draftId: number,
  userId: string,
): Promise<Reply> {
  if (cook === undefined) {
    const text = userId === config.gmUserId ? COOK_TEXT.notWired : COOK_TEXT.gmOnly
    return { kind: 'ephemeral', text }
  }
  return { kind: 'ephemeral', text: await onCookButton(cook, action, draftId, userId, config) }
}
