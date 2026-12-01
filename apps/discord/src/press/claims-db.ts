import {
  getClaimSwitches,
  insertMemoryEvents,
  listClaimStatements,
  listPressRoster,
  markClaimRun,
  monthNewsSpendUsd,
} from '@eanhl/db/queries'
import type { ClaimStore } from '../memory/claims-flow.ts'

/** The claim store on the database (the `@eanhl/db` queries); spread into `pressDbStore`. */
export const claimsDbStore: ClaimStore = {
  // `claims_extract`: `getClaimSwitches` is false on a missing column or any read error.
  claimSwitchOn: async () => (await getClaimSwitches()).extract,
  insertClaimEvents: insertMemoryEvents,
  listClaimStatements,
  markClaimRun,
  listPressRoster,
  monthNewsSpendUsd,
}
