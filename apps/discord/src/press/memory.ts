// Bot memory, step 1: how the press writers (scrum, interview, replies) read their MEMORY block.
// Pure: the database side is `memory-db.ts`. Fail soft: a missing method, a switch that is OFF or
// any failure gives `null`, and the writer then works exactly as it does today.
import type { AlreadyGiven, MemoryForWriter, MemoryWriter } from '@eanhl/db/news'
import { EMPTY_ALREADY } from '../memory/format.ts'
import type { loadMemoryForWriter } from '../memory/load.ts'

/** What a press writer asks the store for: the loader's arguments (the store holds the deps). */
export type PressMemoryArgs = Parameters<typeof loadMemoryForWriter>[1]

/** Optional on every press store: a store without it means "no memory" (the writers are as before). */
export type LoadMemory = (args: PressMemoryArgs) => Promise<MemoryForWriter | null>
export interface PressMemoryStore {
  loadMemory?: LoadMemory
  /**
   * Step 2 (C14): record which storylines a press writer was offered (the freshness penalty reads
   * this). Optional: a store without it records nothing.
   */
  noteOffers?(a: {
    mem: MemoryForWriter
    writer: MemoryWriter
    isTest: boolean
    at: Date
  }): Promise<void>
}

/** Who asked, and whether it is a test, so the offers read can be recorded with the memory. */
export interface PressOffer {
  writer: MemoryWriter
  isTest: boolean
  at: Date
}

/** The relationship pair the asker or the reply writer already states in its own prompt. */
export const pairKey = (playerId: number, reporter: string): string =>
  `${String(playerId)}:${reporter}`

/** What the press prompts already give the writer, so the memory does not repeat it. */
export function alreadyGiven(args: {
  /** `${playerId}:${reporter}` pairs the prompt tells already (the relationship line). */
  pairs?: readonly string[]
  /** Ids of GM notes already in the desk notes. */
  gmNoteIds?: readonly number[]
  /** `gm:pin:<id>` when the prompt already carries the pinned storyline (the scrum's angle). */
  pinnedStorylineKey?: string | null
}): AlreadyGiven {
  return {
    ...EMPTY_ALREADY,
    pinnedStorylineKey: args.pinnedStorylineKey ?? null,
    relationshipPairs: new Set(args.pairs ?? []),
    gmNoteIds: new Set(args.gmNoteIds ?? []),
  }
}

/**
 * Reads the memory for one press writer. Never throws: a store without `loadMemory` or a failing
 * read gives `null` (the failure is logged as "memory not read"). The caller decides whether the
 * writer may have memory at all (a "Leave me out" person never reaches this call).
 *
 * With `offer` set and a memory read, the offered storylines are recorded (scrum and interview; a
 * reply passes nothing, its storyline cap is 0). The write runs detached: it never delays the
 * writer, never changes the memory returned and a failure is only logged.
 */
export async function readPressMemory(
  store: PressMemoryStore,
  log: (m: string) => void,
  tag: string,
  args: PressMemoryArgs,
  offer?: PressOffer,
): Promise<MemoryForWriter | null> {
  if (store.loadMemory === undefined) return null
  let mem: MemoryForWriter | null
  try {
    mem = await store.loadMemory(args)
  } catch (err: unknown) {
    log(`${tag}: memory not read (${errorText(err)})`)
    return null
  }
  if (mem !== null && offer !== undefined) noteOffersDetached(store, log, tag, mem, offer)
  return mem
}

function noteOffersDetached(
  store: PressMemoryStore,
  log: (m: string) => void,
  tag: string,
  mem: MemoryForWriter,
  offer: PressOffer,
): void {
  if (store.noteOffers === undefined) return
  const failed = (err: unknown): void => {
    try {
      log(`${tag}: memory offers not recorded (${errorText(err)})`)
    } catch {
      // a failing log must not reach the writer either
    }
  }
  try {
    store.noteOffers({ mem, ...offer }).catch(failed)
  } catch (err: unknown) {
    failed(err)
  }
}

function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
