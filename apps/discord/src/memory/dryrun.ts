// Bot memory, step 1: the dry-run harness. For one fact sheet it shows, per writer, the exact
// MEMORY block that writer would receive, its size, the storylines offered and the ones held back
// (with the reason), and a separate section for the storylines the naming rule holds back until
// step 2 (claims about members who are not in the game; a trusted line may name an absent member). Reads only. It never calls a model and never writes anything.
//
// `runDryRun` takes the loader as a function, so the tests use fakes and the CLI wires the real
// one. The loader is always asked as if the switch were ON: the report says what the switch
// really is and what the writers get now.
import { ABSENT_MEMBER_TRUSTED_KINDS } from '@eanhl/db/news'
import type {
  AlreadyGiven,
  MemoryForWriter,
  MemoryStoryline,
  MemoryWriter,
  NewsFacts,
  ReporterId,
} from '@eanhl/db/news'
import { memoryBlock } from './format.ts'

/** One writer to look at: what it would ask the loader. */
export interface DryRunPlan {
  writer: MemoryWriter
  label: string
  reporter: ReporterId | null
  /** The one conversation partner (scrum, interview, reply); null for posts and articles. */
  conversationPlayerId: number | null
  already: AlreadyGiven
}

export interface WriterRun {
  plan: DryRunPlan
  mem: MemoryForWriter | null
  /** Set when the loader failed (it never throws, but a fake may). */
  error: string | null
}

export type DryRunLoader = (plan: DryRunPlan) => Promise<MemoryForWriter | null>

/** Runs every plan through the loader. Never throws: a failed read is shown as "no memory". */
export async function runDryRun(
  plans: readonly DryRunPlan[],
  load: DryRunLoader,
): Promise<WriterRun[]> {
  const runs: WriterRun[] = []
  for (const plan of plans) {
    try {
      runs.push({ plan, mem: await load(plan), error: null })
    } catch (e) {
      runs.push({ plan, mem: null, error: e instanceof Error ? e.message : String(e) })
    }
  }
  return runs
}

/** Characters divided by 4: the same rough token estimate the plan uses. */
export const tokensOfChars = (chars: number): number => Math.ceil(chars / 4)

export type HeldReason = 'absent_member' | 'out' | 'duplicate' | 'cap'

export interface HeldBack {
  writer: MemoryWriter
  label: string
  storylineId: number
  title: string
  reason: HeldReason
}

/**
 * The storylines each writer did not get. The loader returns nothing at all when every storyline
 * was held back, so the harness also derives the naming-rule case itself: an active storyline whose
 * subjects are not on the sheet (and not the conversation partner) and that was not offered.
 */
export function heldBack(
  runs: readonly WriterRun[],
  stories: readonly MemoryStoryline[],
  sheetPlayerIds: ReadonlySet<number>,
): HeldBack[] {
  const title = new Map(stories.map((s) => [s.id, s.title]))
  const out: HeldBack[] = []
  for (const run of runs) {
    const seen = new Set<number>()
    const add = (storylineId: number, reason: HeldReason): void => {
      if (seen.has(storylineId)) return
      seen.add(storylineId)
      out.push({
        writer: run.plan.writer,
        label: run.plan.label,
        storylineId,
        title: title.get(storylineId) ?? `storyline ${String(storylineId)}`,
        reason,
      })
    }
    for (const b of run.mem?.blocked ?? []) add(b.storylineId, b.reason)
    const offered = new Set(run.mem?.offeredStorylineIds ?? [])
    const conv = run.plan.conversationPlayerId
    for (const s of stories) {
      if (offered.has(s.id)) continue
      // a trusted line (GM, absence, return, contract year, feud, Club Finals) may name an absent member
      if (ABSENT_MEMBER_TRUSTED_KINDS.includes(s.kind)) continue
      // A storyline with no player subject (club-wide) names nobody: the naming rule does not apply.
      if (s.subjectPlayerIds.length === 0) continue
      const named = s.subjectPlayerIds.some((id) => sheetPlayerIds.has(id) || id === conv)
      if (!named) add(s.id, 'absent_member')
    }
  }
  return out
}

export interface DryRunReport {
  /** What the target was ("night 2026-11-28", "match 3482"). */
  target: string
  switchOn: boolean
  forceOn: boolean
  runs: readonly WriterRun[]
  held: readonly HeldBack[]
  /** The pinned/derived storylines the memory knows (all active), for the header count. */
  activeStorylines: number
}

const RULE = '-'.repeat(72)

/** The whole report as text. Pure. */
export function formatDryRun(r: DryRunReport): string {
  const out: string[] = []
  out.push(`MEMORY DRY RUN: ${r.target}`)
  if (!r.switchOn && !r.forceOn) {
    out.push('switch is OFF: writers receive nothing. Below is what they WOULD receive with it ON.')
  } else if (!r.switchOn) {
    out.push('switch is OFF; computed as if ON (--force-on). Writers receive nothing today.')
  } else {
    out.push('switch is ON: writers receive what is printed below.')
  }
  out.push(`active storylines in the journal: ${String(r.activeStorylines)}`)
  out.push('nothing was written; no model was called.')
  for (const run of r.runs) {
    out.push('', RULE, `WRITER ${run.plan.writer}: ${run.plan.label}`)
    if (run.error !== null) {
      out.push(`  read failed (${run.error}): this writer would run without memory`)
      continue
    }
    const block = memoryBlock(run.mem, run.plan.writer)
    if (block === null || run.mem === null) {
      out.push('  no MEMORY block (nothing to say)')
    } else {
      const chars = block.length
      out.push(`  block: ${String(chars)} chars, about ${String(tokensOfChars(chars))} tokens`)
      out.push(
        `  cards: ${String(run.mem.cards.length)}; storylines offered: ${String(run.mem.storylines.length)}` +
          (run.mem.offeredStorylineIds.length > 0
            ? ` (ids ${run.mem.offeredStorylineIds.join(', ')})`
            : ''),
      )
      out.push(...block.split('\n').map((l) => `  | ${l}`))
    }
    const mine = r.held.filter(
      (h) =>
        h.writer === run.plan.writer && h.label === run.plan.label && h.reason !== 'absent_member',
    )
    for (const h of mine) {
      out.push(`  held back: #${String(h.storylineId)} ${h.title} (${h.reason})`)
    }
  }
  const step2 = r.held.filter((h) => h.reason === 'absent_member')
  out.push('', RULE, 'BLOCKED UNTIL STEP 2 (claims about members not in the game)')
  if (step2.length === 0) {
    out.push('  none')
  } else {
    // One line per storyline, with the writers that were refused it.
    const byStory = new Map<number, { title: string; writers: string[] }>()
    for (const h of step2) {
      const e = byStory.get(h.storylineId) ?? { title: h.title, writers: [] }
      e.writers.push(h.writer)
      byStory.set(h.storylineId, e)
    }
    for (const [id, e] of byStory) {
      out.push(`  #${String(id)} ${e.title}: held from ${[...new Set(e.writers)].join(', ')}`)
    }
  }
  return out.join('\n')
}

/** Sheet player ids, for `heldBack`. */
export const sheetIdsOf = (facts: NewsFacts): Set<number> =>
  new Set(facts.people.map((p) => p.playerId))
