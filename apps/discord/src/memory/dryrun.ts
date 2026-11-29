// Bot memory, step 1: the dry-run harness. For one fact sheet it shows, per writer, the exact
// MEMORY block that writer would receive, its size, the storylines offered and the ones held back
// (with the reason), and a separate section for the storylines the naming rule holds back until
// step 2 (claims about members who are not in the game; a trusted line may name an absent member). Reads only. It never calls a model and never writes anything.
//
// Memory step 2 (C15): `overlayClaims` lays claim drafts (the C13 dry-run file) over the cards and
// storylines the loader reads, in memory only, and `dryRunDeps` wraps the loader's dependencies so
// the switches are forced ON inside the process and nothing can be written. The harness stays
// read-only on the database: no insert, no recorded offer, no switch write.
//
// `runDryRun` takes the loader as a function, so the tests use fakes and the CLI wires the real
// one. The loader is always asked as if the switch were ON: the report says what the switch
// really is and what the writers get now.
import {
  ABSENT_MEMBER_TRUSTED_KINDS,
  MEMORY_LIMITS,
  REPORTERS,
  claimDedupeKey,
  deriveClaimContradicted,
} from '@eanhl/db/news'
import type {
  AlreadyGiven,
  CardInputs,
  MemoryEvent,
  MemoryEventDraft,
  MemoryForWriter,
  MemoryStoryline,
  MemoryWriter,
  NewsFacts,
  ReporterId,
} from '@eanhl/db/news'
import { parseDraftsFileText } from './claims-cli.ts'
import { memoryBlock } from './format.ts'
import type { MemoryLoadDeps } from './load.ts'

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
  /** C15: one line about the claims overlay (`describeClaimsOverlay`); omitted when none was asked. */
  overlayNote?: string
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
  if (r.overlayNote !== undefined) out.push(r.overlayNote)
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

// ── Claims overlay (memory step 2, C15) ──────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000

/** Index of a draft in its list gives a stable synthetic id: -1, -2, ... (the same on every call). */
const syntheticId = (index: number): number => -(index + 1)

/**
 * Lays claim drafts over the loader's reads. Pure; it never changes its arguments.
 *
 * - Each draft becomes an event (synthetic negative id) on the card input of its subject player.
 *   No card input for him in `inputs`: nothing is added to a card. A card that says `out`: the draft
 *   is dropped whole (no event, no storyline).
 * - A contradicted draft also becomes one `claim_contradicted` storyline (synthetic negative id,
 *   made by the same `deriveClaimContradicted` the memory pass uses). It is added to `stories` and
 *   to the subject's card input. With no card input for him it is still added to `stories`: the
 *   loader loads his card from the storyline's subjects, and the assembler blocks an `out` player.
 * - A draft whose key is already in the inputs or stories (the same claim stored) is not added twice.
 * - The id depends on the draft's place in `drafts` only, so a call for cards and a call for
 *   storylines agree on every id.
 */
export function overlayClaims(
  inputs: CardInputs[],
  stories: MemoryStoryline[],
  drafts: readonly MemoryEventDraft[],
  now: Date,
): { inputs: CardInputs[]; stories: MemoryStoryline[] } {
  if (drafts.length === 0) return { inputs, stories }
  const outInputs = inputs.map((c) => ({
    ...c,
    events: [...c.events],
    storylines: [...c.storylines],
  }))
  const outStories = [...stories]
  const seenEvents = new Set(outInputs.flatMap((c) => c.events.map((e) => e.dedupeKey)))
  const seenStories = new Set(outStories.map((s) => s.dedupeKey))
  const ctx = {
    now,
    currentSeasonIndex: null,
    currentSeasonEndsAt: null,
    approvedContractIds: new Set<number>(),
    clubGameTimes: [],
    gmPin: null,
  }
  drafts.forEach((d, i) => {
    const subject = d.subjectPlayerIds[0]
    if (subject === undefined || d.subjectPlayerIds.length !== 1) return
    const card = outInputs.find((c) => c.player.playerId === subject)
    if (card !== undefined && card.player.pressLevel === 'out') return
    const event: MemoryEvent = { ...d, id: syntheticId(i) }
    if (card !== undefined && !seenEvents.has(d.dedupeKey)) {
      seenEvents.add(d.dedupeKey)
      card.events.push(event)
    }
    for (const sd of deriveClaimContradicted([event], ctx)) {
      if (seenStories.has(sd.dedupeKey)) continue
      seenStories.add(sd.dedupeKey)
      const { eventKeys: _eventKeys, ...rest } = sd
      const story: MemoryStoryline = {
        ...rest,
        id: syntheticId(i),
        eventIds: [event.id],
        resolvedAt: null,
        closedByGm: false,
        gmPriority: 0,
      }
      outStories.push(story)
      card?.storylines.push(story)
    }
  })
  return { inputs: outInputs, stories: outStories }
}

/**
 * One clearly marked contradicted position claim, for showing the contradicted voicing when the
 * real data has none. Made up: the marker is in the statement, so it shows in the printed MEMORY
 * block, and in the summary.
 */
export function syntheticContradiction(playerId: number, now: Date): MemoryEventDraft {
  const occurredAt = new Date(now.getTime() - 5 * DAY_MS)
  const contradictedAt = new Date(now.getTime() - DAY_MS)
  const statement = 'he plays defence now [SYNTHETIC]'
  return {
    dedupeKey: claimDedupeKey('scrum', -1, 0),
    kind: 'claim',
    source: 'press_answer',
    trust: 'contradicted',
    occurredAt,
    night: null,
    matchId: null,
    gameTitleId: null,
    subjectPlayerIds: [playerId],
    subjectClub: false,
    subjectReporter: null,
    summary: `[SYNTHETIC] made-up claim, not from a real answer: says ${statement}`,
    data: {
      statement,
      check: { kind: 'position', group: 'D' },
      sourceKind: 'scrum',
      answerId: -1,
      index: 0,
      reporter: null,
      result: 'contradicted',
      checkedAt: contradictedAt.toISOString(),
      contradictedAt: contradictedAt.toISOString(),
      evidence: { kind: 'position', claimed: 'D', played: ['F', 'F', 'F'] },
    },
    importance: 3,
    expiresAt: new Date(occurredAt.getTime() + MEMORY_LIMITS.claimDays * DAY_MS),
  }
}

/** One line for the report header: what the overlay added. */
export function describeClaimsOverlay(drafts: readonly MemoryEventDraft[]): string {
  if (drafts.length === 0) return 'claims overlay: none'
  const contradicted = drafts.filter((d) => d.trust === 'contradicted').length
  const synthetic = drafts.filter((d) => d.summary.includes('[SYNTHETIC]')).length
  return `claims overlay: ${String(drafts.length)} claim drafts laid over the cards (${String(contradicted)} contradicted, ${String(synthetic)} synthetic); in memory only`
}

export type ClaimsDrafts =
  | { ok: true; drafts: MemoryEventDraft[] }
  | { ok: false; errors: string[] }

/**
 * The claim drafts of a C13 dry-run file (`claims-drafts.json`). The file is checked by the same
 * validator `--apply` uses. The age rule of `--apply` (24 hours) does not apply to a harness that
 * only reads, so the file is checked as of the moment it was written. Never throws.
 */
export function parseClaimsDraftsText(text: string): ClaimsDrafts {
  let generatedAt: Date | null = null
  try {
    const raw: unknown = JSON.parse(text)
    const g = (raw as { generatedAt?: unknown } | null)?.generatedAt
    const d = typeof g === 'string' ? new Date(g) : null
    generatedAt = d !== null && !Number.isNaN(d.getTime()) ? d : null
  } catch {
    return { ok: false, errors: ['the file is not valid JSON'] }
  }
  const v = parseDraftsFileText(text, generatedAt ?? new Date(0))
  if (!v.ok) return { ok: false, errors: v.errors }
  return { ok: true, drafts: v.file.answers.flatMap((a) => a.claims) }
}

/**
 * The loader's dependencies for a dry run, as a new object (the base is not changed):
 * - the memory master switch is forced ON (the real switch is not read);
 * - the claim switch `toWriters` is forced ON when `forceClaims`, else the real switch is read;
 * - recording an offer fails loud (nothing is recorded);
 * - the claim drafts are laid over the cards and storylines the loader reads.
 * Nothing here writes: the forced switches live in this process only.
 */
export function dryRunDeps<D extends MemoryLoadDeps>(
  base: D,
  opts: { drafts: readonly MemoryEventDraft[]; forceClaims: boolean },
): D {
  return {
    ...base,
    getMemoryToWriters: () => Promise.resolve(true),
    ...(opts.forceClaims
      ? { getClaimSwitches: () => Promise.resolve({ extract: false, toWriters: true }) }
      : {}),
    recordStorylineOffers: () => Promise.reject(new Error('dry run: nothing is recorded')),
    loadCardInputs: async (playerIds: number[], now: Date) =>
      overlayClaims(await base.loadCardInputs(playerIds, now), [], opts.drafts, now).inputs,
    listMemoryStorylines: async (args: Parameters<D['listMemoryStorylines']>[0]) => {
      const real = await base.listMemoryStorylines(args)
      const all = overlayClaims([], real, opts.drafts, args.now).stories
      if (args.playerIds === undefined) return all
      const wanted = new Set(args.playerIds)
      return all.filter((s) => real.includes(s) || s.subjectPlayerIds.some((id) => wanted.has(id)))
    },
  }
}

// ── Review text (decision E14) ───────────────────────────────────────────────

/**
 * The text the review call reads for an article: "By <reporter name>" first, then headline, dek
 * and paragraphs, as the live cycle builds it.
 */
export function reviewTextOf(
  reporter: ReporterId,
  article: { headline: string; dek: string; paragraphs: readonly string[] },
): string {
  return [
    `By ${REPORTERS[reporter].name}`,
    article.headline,
    article.dek,
    ...article.paragraphs,
  ].join('\n\n')
}
