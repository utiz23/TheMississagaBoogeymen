// Story editor, the action plan (spec 5.5, 5.6): which beats become drafts, with which status,
// and which waiting drafts expire. Pure: no DB, no network, no clock (the caller gives `now`).
//
// Rules:
// - Outside a cook, a beat needs an anchor: `aboutKey` = the key of an open story_fact, a
//   fact_conflict or a member_joined event. Banter never starts a post ("banter").
// - Small beats post by themselves (`queued`; `logged` in log mode) while the night's automatic
//   posts stay under 3 ("cap"). A welcome (Ray's line + one reporter wire, one group key) counts once.
// - A front-office beat or one that saves a fact is a consequence: it always waits, whatever size
//   the model gave it. The new-member welcome is the only front-office post that goes out by itself.
// - Big beats wait for the operator's tap (`waiting`, origin `tap`; `logged` in log mode). At most 3
//   wait at a time: a new one expires the oldest. A draft of an ended night expires.
// - A cook (`/gm cook`): every beat waits (origin `cook`), anchor or not, and none counts toward the cap.
// - No welcome when an open `signed` fact for that player exists ("signed").
import { addNightDays, edmontonWallToUtc } from '../dates.js'
import type { ReporterId } from '../../reporters.js'
import type {
  DraftAuthor,
  DraftOrigin,
  DraftStatus,
  MemoryEvent,
  MemoryEventDraft,
  NewStoryDraft,
  StoryDraft,
} from '../types.js'

export const EDITOR_LIMITS = {
  /** Posts the editor makes by itself in one night (a welcome counts once). */
  autoPostsPerNight: 3,
  /** Drafts that wait for a tap at one time. */
  waitingDrafts: 3,
  /** The editor's model spend in one night, USD. */
  nightSpendUsd: 0.5,
  /** `news_story_drafts.why` CHECK. */
  whyChars: 300,
} as const

/** One beat, ready to plan: the run has resolved its anchor and checked its fact. */
export interface EditorBeat {
  /** The caller's id for the beat: the planned draft carries it back (and `bodies` is keyed by it). */
  ref: string
  author: DraftAuthor
  size: 'small' | 'big'
  /** The key of the open story_fact, fact_conflict or member_joined event it is about. */
  aboutKey: string | null
  replyTo: string | null
  /** A big beat: the checked story fact that posting it saves. */
  factToSave: MemoryEventDraft | null
  why: string
}

export interface PlanInput {
  night: string
  now: Date
  beats: EditorBeat[]
  newMembers: MemoryEventDraft[]
  openFacts: MemoryEvent[]
  autoPostedTonight: number
  waitingDrafts: StoryDraft[]
  mode: 'log' | 'on'
  origin: DraftOrigin
  /** This run's fact_conflict events (a beat may be about one). */
  conflicts?: MemoryEventDraft[]
  /** The written texts by ref (`EditorBeat.ref`, `welcomeRef`); a missing text plans as ''. */
  bodies?: ReadonlyMap<string, string>
  /** The reporter of a welcome's wire. Default: Barlow. */
  welcomeReporter?: ReporterId
}

/** A planned draft: the row to insert, plus the ref of the beat or welcome part it came from. */
export type PlannedDraft = NewStoryDraft & { ref: string }

export interface ActionPlan {
  insert: PlannedDraft[]
  expire: number[]
  skipped: { why: string; ref: string }[]
}

/** The ref of one part of a welcome. */
export function welcomeRef(playerId: number, part: 'ray' | 'wire'): string {
  return `welcome:${String(playerId)}:${part}`
}

/** A draft ends at 06:00 America/Edmonton after its night (the night-end rule). */
export function draftEndsAt(night: string): Date {
  return edmontonWallToUtc(addNightDays(night, 1), 6)
}

export function draftExpired(d: StoryDraft, now: Date): boolean {
  return now.getTime() >= draftEndsAt(d.night).getTime()
}

const cut = (s: string, n: number): string => Array.from(s).slice(0, n).join('')

function isOpen(e: { expiresAt: Date | null }, now: Date): boolean {
  return e.expiresAt === null || e.expiresAt.getTime() > now.getTime()
}

export function planEditorActions(p: PlanInput): ActionPlan {
  const insert: PlannedDraft[] = []
  const expire: number[] = []
  const skipped: { why: string; ref: string }[] = []
  const cook = p.origin === 'cook'
  const body = (ref: string): string => p.bodies?.get(ref) ?? ''

  // Waiting drafts: an ended night expires; the rest keep their place, oldest first.
  const waiting: StoryDraft[] = []
  for (const d of p.waitingDrafts) {
    if (d.status !== 'waiting') continue
    if (draftExpired(d, p.now)) expire.push(d.id)
    else waiting.push(d)
  }
  waiting.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id)
  let newWaiting = 0
  /** Room for one more waiting draft: the oldest older one expires; false when only new ones wait. */
  const makeRoom = (): boolean => {
    if (waiting.length + newWaiting < EDITOR_LIMITS.waitingDrafts) return true
    const oldest = waiting.shift()
    if (oldest === undefined) return false
    expire.push(oldest.id)
    return true
  }

  const anchors = new Set<string>()
  for (const f of p.openFacts) {
    if (f.kind === 'story_fact' && isOpen(f, p.now)) anchors.add(f.dedupeKey)
  }
  for (const e of [...(p.conflicts ?? []), ...p.newMembers]) anchors.add(e.dedupeKey)

  let auto = p.autoPostedTonight
  const capLeft = (): boolean => auto < EDITOR_LIMITS.autoPostsPerNight

  // Welcomes first: a new member is the night's news. Always automatic (never a tap or a cook).
  for (const m of p.newMembers) {
    const playerId = m.subjectPlayerIds[0]
    if (m.kind !== 'member_joined' || playerId === undefined) continue
    const ref = welcomeRef(playerId, 'ray')
    const signed = p.openFacts.some(
      (f) =>
        f.kind === 'story_fact' &&
        isOpen(f, p.now) &&
        f.data['status'] === 'signed' &&
        f.subjectPlayerIds.includes(playerId),
    )
    if (signed) {
      skipped.push({ why: 'signed', ref })
      continue
    }
    if (!capLeft()) {
      skipped.push({ why: 'cap', ref })
      continue
    }
    auto++
    const status: DraftStatus = p.mode === 'on' ? 'queued' : 'logged'
    const groupKey = `welcome:${String(playerId)}`
    const why = cut(`Welcome: ${m.summary}`, EDITOR_LIMITS.whyChars)
    const common = {
      night: p.night,
      origin: 'auto' as const,
      status,
      replyToMessageId: null,
      groupKey,
      factToSave: null,
      why,
    }
    insert.push({ ...common, ref, author: { kind: 'fo', id: 'ray' }, body: body(ref) })
    const wire = welcomeRef(playerId, 'wire')
    insert.push({
      ...common,
      ref: wire,
      author: { kind: 'reporter', id: p.welcomeReporter ?? 'barlow' },
      body: body(wire),
    })
  }

  for (const b of p.beats) {
    if (!cook && (b.aboutKey === null || !anchors.has(b.aboutKey))) {
      skipped.push({ why: 'banter', ref: b.ref })
      continue
    }
    let status: DraftStatus
    let origin: DraftOrigin
    if (cook) {
      origin = 'cook'
      status = p.mode === 'on' ? 'waiting' : 'logged'
    } else if (b.size === 'small' && b.author.kind !== 'fo' && b.factToSave === null) {
      if (!capLeft()) {
        skipped.push({ why: 'cap', ref: b.ref })
        continue
      }
      auto++
      origin = 'auto'
      status = p.mode === 'on' ? 'queued' : 'logged'
    } else {
      origin = 'tap'
      status = p.mode === 'on' ? 'waiting' : 'logged'
    }
    if (status === 'waiting') {
      if (!makeRoom()) {
        skipped.push({ why: 'waiting limit', ref: b.ref })
        continue
      }
      newWaiting++
    }
    insert.push({
      ref: b.ref,
      night: p.night,
      origin,
      status,
      author: b.author,
      body: body(b.ref),
      replyToMessageId: b.replyTo,
      groupKey: null,
      factToSave: b.factToSave,
      why: cut(b.why, EDITOR_LIMITS.whyChars),
    })
  }

  return { insert, expire, skipped }
}
