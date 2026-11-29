// Bot memory, step 1: the press store's `loadMemory`, on the database. One loader for every
// writer (`loadMemoryForWriter`); `guardPlayersLoader` gives it the names of "out" and absent
// members so a GM storyline that names one of them is blocked.
import {
  getClubMemberIds,
  getMemoryToWriters,
  listMemoryStorylines,
  loadCardInputs,
  loadClubCardInputs,
  loadDisplayNames,
  loadPressLevels,
  recordStorylineOffers,
  storylineCoverage,
} from '@eanhl/db/queries'
import { guardPlayersLoader, loadMemoryForWriter, type MemoryLoadDeps } from '../memory/load.ts'
import type { PressMemoryStore } from './memory.ts'

export function pressMemoryDeps(log: (m: string) => void): MemoryLoadDeps {
  return {
    getMemoryToWriters,
    loadCardInputs,
    loadClubCardInputs,
    listMemoryStorylines,
    storylineCoverage,
    recordStorylineOffers,
    loadGuardPlayers: guardPlayersLoader({ getClubMemberIds, loadDisplayNames, loadPressLevels }),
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
}
