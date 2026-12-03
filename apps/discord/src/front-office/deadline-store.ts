import type { FoDeadlineStore } from './deadline.ts'

/**
 * The deadline run's database side (plan task F11): a thin layer over the F5 query functions. It
 * is a separate file so the entry point and `deadline-cli` can open it without touching the talk
 * store. The import of `@eanhl/db/queries` needs `DATABASE_URL`, so it happens inside the function,
 * after the caller has checked its config. Every method takes its own clock (`now`) from here.
 *
 * `getSettings` answers all switches OFF when the read fails (F5 `getFoSettings`): the run does
 * nothing then (design 9).
 */
export async function loadDeadlineDbStore(): Promise<FoDeadlineStore> {
  const m = await import('@eanhl/db/queries')
  const db = m.foDb()
  return {
    getSettings: () => m.getFoSettings(db),
    getClubSeason: () => m.getClubSeason(new Date(), db),
    listDeadlineCandidates: (now) => m.listDeadlineCandidates(now, db),
    listNoSignPlayerIds: (clubSeasonId) => m.listNoSignPlayerIds(clubSeasonId, db),
    listGoalsFor: (playerId, clubSeasonId) => m.listGoalsFor(playerId, clubSeasonId, db),
    getCoachWord: (playerId) => m.getCoachWord(playerId, db),
    getPlayer: (playerId) => m.getFoPlayer(playerId, db),
    findLiveNegotiation: (playerId, clubSeasonId, origin) =>
      m.findLiveNegotiation(playerId, clubSeasonId, origin, db),
    openNegotiation: (n) => m.openTalk(n, new Date(), db),
    updateNegotiation: (id, patch) => m.updateNegotiation(id, patch, new Date(), db),
    setSheet: (a) => m.setSheet(a, new Date(), db),
    acceptDefault: (talkId) => m.acceptDefault(talkId, new Date(), db),
    executeAgreedDeal: (talkId, acceptedBy) =>
      m.executeAgreedDeal({ talkId, acceptedBy }, new Date(), db),
    audit: (kind, detail) => {
      const d = detail as { target?: unknown; summary?: unknown }
      return m.auditFo(
        {
          kind,
          target: typeof d.target === 'string' ? d.target : '',
          summary: typeof d.summary === 'string' ? d.summary : '',
        },
        new Date(),
        db,
      )
    },
  }
}
