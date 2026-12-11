import type { ReadyAuditRow, ReadyMember, ReadyStore } from './ready.ts'

/**
 * The database side of the ready ping: read-only queries (packages/db `ready-ping.ts`) and the
 * audit line write (`auditFo`, the same way the other front office parts write their state). The
 * import of `@eanhl/db/queries` opens the pool, so the entry point calls this only after the config
 * check and only when the ready ping is on.
 */
export async function loadReadyStore(): Promise<ReadyStore> {
  const q = await import('@eanhl/db/queries')
  return {
    activeTitleId: () => q.getActiveGameTitleId(),
    members: async (titleId): Promise<ReadyMember[]> => await q.listReadyPingMembers(titleId),
    winStreak: (titleId) => q.getWinStreak(titleId),
    openFinals: (titleId) => q.getOpenClubFinalsAttempt(titleId),
    audit: async (since): Promise<ReadyAuditRow[]> => await q.listReadyAudit(since),
    write: (entry, at) => q.auditFo(entry, at),
  }
}
