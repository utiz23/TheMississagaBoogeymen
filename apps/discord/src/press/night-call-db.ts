import {
  getLatestGame,
  getNightCallRow,
  listCallGameUserIds,
  upsertNightCall,
} from '@eanhl/db/queries'
import type { CallPort } from './night-call.ts'

/**
 * The call check's database port (migration 0096). Loaded only while `NIGHT_CALL_CHECK` is `log` or
 * `on` (press-main), so with the switch off this module is never imported and the table is never
 * touched. The user ids of the linked players are read here and used in memory only: the only thing
 * written is the match id, the state and two times.
 */
export const dbCallPort: CallPort = {
  latestGame: getLatestGame,
  userIds: listCallGameUserIds,
  readRow: getNightCallRow,
  write: upsertNightCall,
}
