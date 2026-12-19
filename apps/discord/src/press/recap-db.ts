import { getPlayerForDiscordUser, getRecapSnapshot, requestManualNight } from '@eanhl/db/queries'
import type { RecapPort } from './recap.ts'

/** `/recap` over the database: reads the latest night and writes one manual request row. */
export const dbRecapPort: RecapPort = {
  getPlayerForDiscordUser,
  snapshot: getRecapSnapshot,
  request: requestManualNight,
}
