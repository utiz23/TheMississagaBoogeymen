// One loader for every writer: reads the switch, the cards and the storylines, then asks the pure
// `assembleMemory` for what this writer may see. Fail soft: with the switch OFF, or when any read
// fails, it returns null and the writer works exactly as it does today.
import { assembleMemory, destinationOfWriter } from '@eanhl/db/news'
import type {
  AlreadyGiven,
  CardInputs,
  ClubCardInputs,
  MemoryEvent,
  MemoryForWriter,
  MemoryStoryline,
  MemoryWriter,
  NewsFacts,
  ReporterId,
} from '@eanhl/db/news'

export interface MemoryLoadDeps {
  getMemoryToWriters(): Promise<boolean>
  /**
   * Optional (memory step 2): the claim switches. Only `toWriters` is read here. Without it, with
   * `toWriters` not exactly true, or when the read throws, no claim line reaches the writer.
   */
  getClaimSwitches?(): Promise<{ extract: boolean; toWriters: boolean }>
  loadCardInputs(playerIds: number[], now: Date): Promise<CardInputs[]>
  loadClubCardInputs(now: Date): Promise<ClubCardInputs>
  listMemoryStorylines(args: {
    now: Date
    activeOnly: boolean
    playerIds?: number[]
  }): Promise<MemoryStoryline[]>
  storylineCoverage(now: Date): Promise<Map<number, number>>
  recordStorylineOffers(
    rows: { storylineId: number; writer: MemoryWriter; isTest: boolean; at: Date }[],
  ): Promise<void>
  /**
   * Optional: every team member's id, name, press level, gamertag and nicknames. The scan of GM text
   * blocks a storyline or note that names an "out" player (full name, first name, gamertag or
   * nickname); an absent member who is not "out" may be named (operator rule 2026-11-29).
   * Wire it with `guardPlayersLoader`. Without it only the players the loader reads anyway
   * (focus players and storyline subjects) are known to the scan.
   */
  loadGuardPlayers?(): Promise<GuardPlayer[]>
  log(m: string): void
}

export interface GuardPlayer {
  playerId: number
  name: string
  pressLevel: CardInputs['player']['pressLevel']
  /** Gamertag and nicknames (news_player_aliases): other ways a GM text may name him. */
  aliases?: string[]
}

/** Build `loadGuardPlayers` from three existing reads (members, display names, press levels). */
export function guardPlayersLoader(reads: {
  getClubMemberIds(): Promise<number[]>
  loadDisplayNames(ids: readonly number[]): Promise<Map<number, string>>
  loadPressLevels(ids: number[] | null): Promise<Map<number, GuardPlayer['pressLevel']>>
  /** Optional: gamertag and nicknames by player id. A failed read fails the whole load (fail soft upstream). */
  loadNameAliases?(): Promise<Map<number, string[]>>
}): () => Promise<GuardPlayer[]> {
  return async () => {
    const ids = await reads.getClubMemberIds()
    const [names, levels, aliases] = await Promise.all([
      reads.loadDisplayNames(ids),
      reads.loadPressLevels(ids),
      reads.loadNameAliases === undefined
        ? Promise.resolve(new Map<number, string[]>())
        : reads.loadNameAliases(),
    ])
    return ids.flatMap((id): GuardPlayer[] => {
      const name = names.get(id)
      if (name === undefined) return []
      const own = aliases.get(id) ?? []
      return [
        {
          playerId: id,
          name,
          pressLevel: levels.get(id) ?? 'full',
          ...(own.length === 0 ? {} : { aliases: own }),
        },
      ]
    })
  }
}

const ASK_WRITERS: readonly MemoryWriter[] = ['scrum', 'interview', 'reply']
/** More than the largest per-writer player cap, so a skipped player does not leave a gap. */
const FOCUS_MAX = 8

/** Players named in `topFacts[].subject`, as sheet ids, in rank order, at most `max`. */
export function focusPlayersOf(facts: NewsFacts, max: number): number[] {
  const byName = new Map<string, number>()
  for (const p of facts.people) byName.set(p.name.trim().toLowerCase(), p.playerId)
  const out: number[] = []
  for (const f of facts.topFacts) {
    if (out.length >= max) break
    if (f.subject === null) continue
    const id = byName.get(f.subject.trim().toLowerCase())
    if (id !== undefined && !out.includes(id)) out.push(id)
  }
  return out
}

function guardCard(p: GuardPlayer): CardInputs {
  return {
    player: {
      playerId: p.playerId,
      name: p.name,
      pressLevel: p.pressLevel,
      position: null,
      role: null,
      deal: null,
      lastGame: null,
    },
    events: [],
    storylines: [],
    relationships: [],
  }
}

/** Whether stored claims may reach writers. Fails closed: missing dep, junk answer or a throw is OFF. */
async function claimsToWriters(deps: MemoryLoadDeps): Promise<boolean> {
  if (deps.getClaimSwitches === undefined) return false
  try {
    const sw: unknown = await deps.getClaimSwitches()
    return (sw as { toWriters?: unknown } | null | undefined)?.toWriters === true
  } catch (e) {
    deps.log(`memory: claim switch read failed, no claim lines: ${errorText(e)}`)
    return false
  }
}

/** A claim line that is not the GM's word: a `claim` event still "he says", or a contradicted one. */
function isUnconfirmedClaim(e: MemoryEvent): boolean {
  return e.kind === 'claim' && (e.trust === 'claim' || e.trust === 'contradicted')
}
const keepEvents = (events: MemoryEvent[]): MemoryEvent[] =>
  events.filter((e) => !isUnconfirmedClaim(e))
const keepStorylines = (stories: MemoryStoryline[]): MemoryStoryline[] =>
  stories.filter((s) => s.kind !== 'claim_contradicted')

export async function loadMemoryForWriter(
  deps: MemoryLoadDeps,
  args: {
    writer: MemoryWriter
    now: Date
    reporter: ReporterId | null
    facts: NewsFacts // the sheet: people, topFacts, lines (returnAfterDays, contract)
    conversationPlayerId: number | null
    already: AlreadyGiven
    /** The sheet response's own list of "Leave me out" names (never on the sheet). */
    forbiddenNames?: readonly string[]
  },
): Promise<MemoryForWriter | null> {
  try {
    if (!(await deps.getMemoryToWriters())) return null
    const { writer, now, facts } = args
    const conv = args.conversationPlayerId

    const sheetPlayerIds = new Set(facts.people.map((p) => p.playerId))
    const returnPlayerIds = new Set(args.already.returnPlayerIds)
    const contractPlayerIds = new Set(args.already.contractPlayerIds)
    for (const g of facts.games) {
      for (const p of g.players) {
        if (p.returnAfterDays !== undefined) returnPlayerIds.add(p.playerId)
        if (p.contract !== null) contractPlayerIds.add(p.playerId)
      }
    }

    const focusPlayerIds =
      conv !== null ? [conv] : ASK_WRITERS.includes(writer) ? [] : focusPlayersOf(facts, FOCUS_MAX)

    const claimsOn = await claimsToWriters(deps)
    const [allStories, coveredLast7d, clubIn] = await Promise.all([
      deps.listMemoryStorylines({ now, activeOnly: true }),
      deps.storylineCoverage(now),
      deps.loadClubCardInputs(now),
    ])
    // With `claims_to_writers` OFF (or unknown), every unconfirmed claim and every contradicted-claim
    // storyline is removed before assembly. A claim the GM confirmed is plain fact and stays.
    const stories = claimsOn ? allStories : keepStorylines(allStories)
    const club = claimsOn
      ? clubIn
      : {
          ...clubIn,
          storylines: keepStorylines(clubIn.storylines),
          events: keepEvents(clubIn.events),
        }

    // Full cards for the people a writer may name; storyline subjects ride along so every
    // storyline has a known name (an unknown subject is blocked, never printed).
    const cardIds = [...new Set([...focusPlayerIds, ...stories.flatMap((s) => s.subjectPlayerIds)])]
    const loadedCards = await deps.loadCardInputs(cardIds, now)
    const playerCards = claimsOn
      ? loadedCards
      : loadedCards.map((c) => ({
          ...c,
          events: keepEvents(c.events),
          storylines: keepStorylines(c.storylines),
        }))
    const known = new Set(playerCards.map((c) => c.player.playerId))

    // Names the GM-text scan must know: every member (out ones are blocked by name, first name, gamertag
    // and nickname), and the sheet's forbidden names.
    const nameAliases = new Map<number, readonly string[]>()
    if (deps.loadGuardPlayers !== undefined) {
      for (const g of await deps.loadGuardPlayers()) {
        if (g.aliases !== undefined) nameAliases.set(g.playerId, g.aliases)
        if (!known.has(g.playerId)) {
          playerCards.push(guardCard(g))
          known.add(g.playerId)
        }
      }
    }
    let synthetic = 0
    for (const name of args.forbiddenNames ?? []) {
      synthetic -= 1
      playerCards.push(guardCard({ playerId: synthetic, name, pressLevel: 'out' }))
    }

    const mem = assembleMemory({
      writer,
      // site (game posts, articles, nights, weeks, interviews) or Discord (scrums, replies):
      // banter and #chel chat claims reach Discord writers only
      destination: destinationOfWriter(writer),
      now,
      reporter: args.reporter,
      sheetPlayerIds,
      focusPlayerIds,
      conversationPlayerId: conv,
      playerCards,
      club,
      clubStorylines: stories, // all active; the assembler filters, and lists the blocked ones
      coveredLast7d,
      already: { ...args.already, returnPlayerIds, contractPlayerIds },
      nameAliases,
    })
    return mem.cards.length === 0 && mem.storylines.length === 0 && (mem.banter ?? []).length === 0
      ? null
      : mem
  } catch (e) {
    deps.log(`memory: read failed, writer runs without memory: ${errorText(e)}`)
    return null
  }
}

/** Record which storylines a writer was offered (the freshness penalty reads this). Never throws. */
export async function noteMemoryOffers(
  deps: Pick<MemoryLoadDeps, 'recordStorylineOffers' | 'log'>,
  mem: MemoryForWriter | null,
  writer: MemoryWriter,
  isTest: boolean,
  at: Date,
): Promise<void> {
  if (mem === null || mem.offeredStorylineIds.length === 0) return
  try {
    await deps.recordStorylineOffers(
      mem.offeredStorylineIds.map((storylineId) => ({ storylineId, writer, isTest, at })),
    )
  } catch (e) {
    deps.log(`memory: could not record storyline offers: ${errorText(e)}`)
  }
}

function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}
