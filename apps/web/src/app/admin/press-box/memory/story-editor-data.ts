import {
  REPORTERS,
  addNightDays,
  nightKey,
  type DraftStatus,
  type LinkProposal,
  type MemoryEvent,
  type ReporterId,
  type StoryDraft,
} from '@eanhl/db/news'
import { maskedRow } from '../memory-data.ts'

/**
 * The Story editor section of the Press Box memory page (spec 5.7): the editor's saved items of
 * the last 7 nights (with Undo), the posts it made, the drafts waiting for a tap or only logged,
 * and the proposed Discord links (with Confirm). No database import, so a test can run it: the
 * real reads are passed in by `reads.ts`. Fails soft: migration 0099 may not be on live yet, so
 * a read that fails gives a short note and never an error page.
 */

/** Nights shown: tonight and the 6 nights before. */
export const STORY_EDITOR_NIGHTS = 7

export const STORY_EDITOR_MISSING_TEXT =
  'Story editor tables not found (migration 0099 not applied).'
export const STORY_EDITOR_READ_FAILED_TEXT = 'The story editor could not be read.'

export interface StoryEditorReads {
  listEditorItems(sinceNights: number, now: Date): Promise<MemoryEvent[]>
  listDrafts(args: { statuses: DraftStatus[] }): Promise<StoryDraft[]>
  getEditorState(): Promise<{ linkProposals: LinkProposal[] }>
  loadDisplayNames(playerIds: readonly number[]): Promise<Map<number, string>>
}

export interface EditorItemRow {
  id: number
  kind: string
  /** `data.status` of a story fact (suspended, signed, ...), else null. */
  status: string | null
  night: string | null
  occurredAt: Date
  /** Empty when `masked`. */
  subjects: string[]
  summary: string | null
  why: string | null
  /** The source message in #chel; null when masked or not a Discord message link. */
  link: string | null
  /** Undone or ended: no Undo button. */
  expired: boolean
  expiresAt: Date | null
  /** A subject is on "Leave me out": no names, no text, no link. */
  masked: boolean
}

export interface DraftRowView {
  id: number
  night: string
  status: DraftStatus
  author: string
  body: string | null
  why: string | null
  createdAt: Date
  masked: boolean
}

export interface ProposalRow {
  playerId: number
  playerName: string
  discordUserId: string
  discordName: string
  at: Date | null
}

export type StoryEditorView =
  | { ok: false; note: string }
  | {
      ok: true
      nights: { from: string; to: string }
      items: EditorItemRow[]
      posts: DraftRowView[]
      drafts: DraftRowView[]
      proposals: ProposalRow[]
    }

/** Only a Discord message link is shown as a link (never a `javascript:` or other URL). */
const DISCORD_LINK_RE = /^https:\/\/discord\.com\/channels\/\d{1,20}\/\d{1,20}\/\d{1,20}$/

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null)

/** True when the error (or its cause: Drizzle wraps the driver error) is "table does not exist". */
function isMissingTable(err: unknown): boolean {
  for (let e: unknown = err, depth = 0; e !== null && e !== undefined && depth < 4; depth++) {
    if (typeof e !== 'object') return false
    if ((e as { code?: unknown }).code === '42P01') return true
    e = (e as { cause?: unknown }).cause
  }
  return false
}

function authorName(d: StoryDraft): string {
  if (d.author.kind === 'reporter') {
    return REPORTERS[d.author.id as ReporterId]?.name ?? d.author.id
  }
  const id = d.author.id
  return `${id.charAt(0).toUpperCase()}${id.slice(1)} (front office)`
}

function draftView(d: StoryDraft, outIds: ReadonlySet<number>): DraftRowView {
  const masked = (d.factToSave?.subjectPlayerIds ?? []).some((id) => outIds.has(id))
  return {
    id: d.id,
    night: d.night,
    status: d.status,
    author: authorName(d),
    body: masked ? null : d.body,
    why: masked ? null : d.why,
    createdAt: d.createdAt,
    masked,
  }
}

const newestFirst = (a: DraftRowView, b: DraftRowView) =>
  b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id

/**
 * Reads and builds the section. Never throws: a missing table (migration 0099) gives the
 * "tables not found" note, any other failed read a short "could not be read" note.
 * `outIds` = players on "Leave me out" (their rows are masked).
 */
export async function loadStoryEditor(
  now: Date,
  outIds: ReadonlySet<number>,
  reads: StoryEditorReads,
): Promise<StoryEditorView> {
  try {
    const to = nightKey(now)
    const from = addNightDays(to, -(STORY_EDITOR_NIGHTS - 1))
    const [events, drafts, state] = await Promise.all([
      reads.listEditorItems(STORY_EDITOR_NIGHTS - 1, now),
      reads.listDrafts({ statuses: ['posted', 'waiting', 'logged'] }),
      reads.getEditorState(),
    ])
    const ids = [
      ...new Set([
        ...events.flatMap((e) => e.subjectPlayerIds),
        ...state.linkProposals.map((p) => p.playerId),
      ]),
    ]
    const names = ids.length === 0 ? new Map<number, string>() : await reads.loadDisplayNames(ids)

    const items = events.map((e): EditorItemRow => {
      const m = maskedRow(e.subjectPlayerIds, names, outIds)
      const link = text(e.data['link'])
      return {
        id: e.id,
        kind: e.kind,
        status: text(e.data['status']),
        night: e.night,
        occurredAt: e.occurredAt,
        subjects: m.masked ? [] : [...m.subjects, ...(e.subjectClub ? ['club'] : [])],
        summary: m.masked ? null : e.summary,
        why: m.masked ? null : text(e.data['why']),
        link: m.masked || link === null || !DISCORD_LINK_RE.test(link) ? null : link,
        expired: e.expiresAt !== null && e.expiresAt.getTime() <= now.getTime(),
        expiresAt: e.expiresAt,
        masked: m.masked,
      }
    })

    const recent = drafts.filter((d) => d.night >= from && d.night <= to)
    const posts = recent
      .filter((d) => d.status === 'posted')
      .map((d) => draftView(d, outIds))
      .sort(newestFirst)
    const waiting = recent
      .filter((d) => d.status === 'waiting' || d.status === 'logged')
      .map((d) => draftView(d, outIds))
      .sort(newestFirst)

    const proposals = state.linkProposals.map((p): ProposalRow => {
      const at = new Date(p.at)
      return {
        playerId: p.playerId,
        playerName: names.get(p.playerId) ?? `player ${String(p.playerId)}`,
        discordUserId: p.discordUserId,
        discordName: p.discordName,
        at: Number.isNaN(at.getTime()) ? null : at,
      }
    })

    return { ok: true, nights: { from, to }, items, posts, drafts: waiting, proposals }
  } catch (err) {
    return {
      ok: false,
      note: isMissingTable(err) ? STORY_EDITOR_MISSING_TEXT : STORY_EDITOR_READ_FAILED_TEXT,
    }
  }
}

/** Adds the section to the page data; the rest of the page stays as it is, whatever happens. */
export async function withStoryEditor<T extends object>(
  page: T,
  load: () => Promise<StoryEditorView>,
): Promise<T & { storyEditor: StoryEditorView }> {
  let storyEditor: StoryEditorView
  try {
    storyEditor = await load()
  } catch {
    storyEditor = { ok: false, note: STORY_EDITOR_READ_FAILED_TEXT }
  }
  return { ...page, storyEditor }
}
