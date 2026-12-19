import {
  claimDiscordPost,
  claimManualNight,
  claimNightAuto,
  listSupersededAutoCards,
  markNightPostDeleted,
  getLatestGame,
  getNightArticleSlug,
  getNightCallRow,
  listNightCandidates,
  listRequestedNightPosts,
  markNightPostFailed,
  markNightPostPosted,
  markNightPostSkipped,
  settleStaleManualNightPosts,
  claimDiscordUnlock,
  listDiscordPostCandidates,
  listDiscordUnlockCandidates,
  markDiscordPostFailed,
  markDiscordPostPosted,
  markDiscordPostSkipped,
  markDiscordUnlockFailed,
  markDiscordUnlockPosted,
  markDiscordUnlockSkipped,
} from '@eanhl/db/queries'
import type { PosterStore } from './cycle.ts'
import type { UnlockStore } from './cycle-unlocks.ts'
import type { NightStore } from './cycle-night.ts'
import type { NightCallReadPort } from './night-call.ts'

export const dbStore: PosterStore = {
  candidates: (since, limit) => listDiscordPostCandidates({ since, limit }),
  claim: claimDiscordPost,
  markPosted: markDiscordPostPosted,
  markFailed: markDiscordPostFailed,
  markSkipped: markDiscordPostSkipped,
}

export const dbUnlockStore: UnlockStore = {
  candidates: (since, limit) => listDiscordUnlockCandidates({ since, limit }),
  claim: claimDiscordUnlock,
  markPosted: markDiscordUnlockPosted,
  markFailed: markDiscordUnlockFailed,
  markSkipped: markDiscordUnlockSkipped,
}

export const dbNightStore: NightStore = {
  candidates: (since) => listNightCandidates({ since }),
  claimAuto: claimNightAuto,
  requested: listRequestedNightPosts,
  claimManual: claimManualNight,
  olderAutoCards: listSupersededAutoCards,
  markDeleted: markNightPostDeleted,
  articleSlug: getNightArticleSlug,
  markPosted: markNightPostPosted,
  markFailed: markNightPostFailed,
  markSkipped: markNightPostSkipped,
  settleStale: settleStaleManualNightPosts,
}

/**
 * The call check's reads (migration 0096). Used only while `NIGHT_CALL_CHECK` is `log` or `on`: with
 * the switch off nothing calls these, so the code runs before the table exists.
 */
export const dbNightCallPort: NightCallReadPort = {
  readRow: getNightCallRow,
  latestGame: getLatestGame,
}
