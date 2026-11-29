// Bot memory, step 1: the press store's `loadMemory`, on the database. One loader for every
// writer (`loadMemoryForWriter`); `guardPlayersLoader` gives it the names of "out" and absent
// members so a GM storyline that names one of them is blocked.
import {
  getClubMemberIds,
  getClaimSwitches,
  getMemoryToWriters,
  listMemoryStorylines,
  loadCardInputs,
  loadClubCardInputs,
  loadDisplayNames,
  listPressRoster,
  loadPressLevels,
  recordStorylineOffers,
  storylineCoverage,
} from '@eanhl/db/queries'
import {
  guardPlayersLoader,
  loadMemoryForWriter,
  noteMemoryOffers,
  type MemoryLoadDeps,
} from '../memory/load.ts'
import type { PressMemoryStore } from './memory.ts'

/** Gamertag and nicknames of the press roster, by player id (the GM-text name scan). */
export async function loadNameAliases(): Promise<Map<number, string[]>> {
  const roster = await listPressRoster()
  return new Map(roster.map((r) => [r.playerId, [r.gamertag, ...r.aliases]]))
}

export function pressMemoryDeps(log: (m: string) => void): MemoryLoadDeps {
  return {
    getMemoryToWriters,
    getClaimSwitches,
    loadCardInputs,
    loadClubCardInputs,
    listMemoryStorylines,
    storylineCoverage,
    recordStorylineOffers,
    loadGuardPlayers: guardPlayersLoader({
      getClubMemberIds,
      loadDisplayNames,
      loadPressLevels,
      loadNameAliases,
    }),
    log,
  }
}

/** The memory method of the press store on the database (spread into `pressDbStore`). */
export const pressMemoryDbStore: Required<PressMemoryStore> = {
  loadMemory: (args) =>
    loadMemoryForWriter(
      pressMemoryDeps((m) => console.error(`[press] ${m}`)),
      args,
    ),
  noteOffers: (a) =>
    noteMemoryOffers(
      pressMemoryDeps((m) => console.error(`[press] ${m}`)),
      a.mem,
      a.writer,
      a.isTest,
      a.at,
    ),
}
