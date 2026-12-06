import type { DossierBundle } from './dossier.ts'

/**
 * A sample dossier bundle shaped like the trial talk of 2026-12-05 (made-up data with the trial's
 * numbers): a skater who played 13 of his last 26 games at defence, a down year, the team's record
 * with and without him, and one open season goal. The tests and the task report use it.
 */
export const TRIAL_SAMPLE: DossierBundle = {
  player: { name: 'Silky', pressLevel: 'full' },
  season: { label: 'Season 2, NHL 27', deadlineText: 'Jan 13 at 5:00 PM' },
  deal: { contractType: 'one-way', capHit: 13_400_000, lengthYears: 6, seasonsLeft: 1 },
  talk: {
    mode: 'self',
    turns: 2,
    table: [
      { contractType: 'one-way', capHit: 13_375_000, seasons: 6 },
      { contractType: 'one-way', capHit: 14_425_000, seasons: 2 },
    ],
    sheetOpen: null,
    latestAsk: { capHit: 20_000_000, seasons: 6 },
    finalGiven: false,
    rudeMessages: 0,
  },
  goals: [
    { text: '1.5 points a game over the next 8 games', status: 'active', setter: 'ray' },
    { text: '12 points over the next 8 games', status: 'met', setter: 'ray' },
  ],
  lastGames: [
    {
      playedAt: '2026-12-04T03:10:00.000Z',
      goals: 0,
      assists: 2,
      pim: 0,
      position: 'D',
      saves: 0,
      shotsAgainst: 0,
    },
    {
      playedAt: '2026-12-04T02:40:00.000Z',
      goals: 1,
      assists: 0,
      pim: 2,
      position: 'D',
      saves: 0,
      shotsAgainst: 0,
    },
    {
      playedAt: '2026-12-03T04:05:00.000Z',
      goals: 2,
      assists: 1,
      pim: 0,
      position: 'F',
      saves: 0,
      shotsAgainst: 0,
    },
    {
      playedAt: '2026-12-03T03:30:00.000Z',
      goals: 0,
      assists: 1,
      pim: 0,
      position: 'D',
      saves: 0,
      shotsAgainst: 0,
    },
    {
      playedAt: '2026-12-02T03:15:00.000Z',
      goals: 1,
      assists: 1,
      pim: 0,
      position: 'F',
      saves: 0,
      shotsAgainst: 0,
    },
  ],
  seasonStats: { kind: 'ppg', now: 1.35, games: 26, usual: 2.33, direction: 'down' },
  split: {
    window: 26,
    games: 26,
    top: 'F',
    slots: {
      LW: { slot: 'LW', games: 0, goals: 0, assists: 0, points: 0, ppg: null },
      C: { slot: 'C', games: 9, goals: 9, assists: 8, points: 17, ppg: 1.89 },
      RW: { slot: 'RW', games: 4, goals: 3, assists: 2, points: 5, ppg: 1.25 },
    },
    groups: {
      F: {
        group: 'F',
        games: 13,
        share: 0.5,
        goals: 12,
        assists: 10,
        points: 22,
        ppg: 1.69,
        saves: 0,
        shotsAgainst: 0,
        savePct: null,
      },
      D: {
        group: 'D',
        games: 13,
        share: 0.5,
        goals: 3,
        assists: 10,
        points: 13,
        ppg: 1,
        saves: 0,
        shotsAgainst: 0,
        savePct: null,
      },
      G: {
        group: 'G',
        games: 0,
        share: 0,
        goals: 0,
        assists: 0,
        points: 0,
        ppg: null,
        saves: 0,
        shotsAgainst: 0,
        savePct: null,
      },
    },
  },
  norms: {
    F: { group: 'F', games: 210, players: 5, ppg: 1.84, savePct: null },
    D: { group: 'D', games: 96, players: 4, ppg: 0.92, savePct: null },
    G: { group: 'G', games: 40, players: 2, ppg: null, savePct: 0.781 },
  },
  record: {
    with: { wins: 79, losses: 53, otl: 9, games: 132, winPct: 59.8 },
    without: { wins: 12, losses: 5, otl: 1, games: 17, winPct: 70.6 },
  },
  storylines: [
    {
      title: 'Contract year',
      angle: 'His deal ends this season and he has said he wants to stay.',
    },
  ],
  claims: [{ text: 'Said he would finish the season above two points a game.', trust: 'claim' }],
  relationships: [{ who: 'pettibone', level: 'simmering' }],
}
