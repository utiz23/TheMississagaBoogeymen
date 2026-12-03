import type { DealTerms } from '@eanhl/db/front-office'
import type { FoBriefInput, FoFacts, FoLineKey } from './prompts.ts'
import { FO_LINES } from './prompts.ts'
import type { FoSpeaker } from './voices.ts'

/**
 * Test fixtures of the F8 writer tests (and for F9 to F12 and the simulator to reuse): a full
 * brief input for every line key. Placeholder names only ("Player A"); the numbers are made up.
 */

export const FX_OFFER: DealTerms = { contractType: 'one-way', capHit: 4_250_000, seasons: 3 }

export const FX_FACTS: FoFacts = {
  cap: { payroll: 86_125_000, cap: 104_000_000, overBy: 1_300_000, seasonLabel: 'Season 3' },
  deals: [
    {
      who: 'own',
      contractType: 'one-way',
      capHit: 4_000_000,
      seasonsLeft: 2,
      lastSeasonLabel: 'Season 3',
    },
    {
      who: 'named',
      name: 'Player B',
      contractType: 'one-way',
      capHit: 5_000_000,
      seasonsLeft: 1,
      lastSeasonLabel: 'Season 2',
    },
  ],
  goal: { kind: 'points_pg', target: 1.8, games: 8, days: 21, actual: 2.1 },
  seasonLabels: ['Season 2', 'Season 4, NHL 27 or 28'],
}

/** A complete input for `key` spoken by `speaker`. */
export type FxOver = { [K in keyof FoBriefInput]?: FoBriefInput[K] | undefined }

export function fxInput(
  key: FoLineKey,
  speaker: FoSpeaker,
  pressLevel: 'full' | 'easy' = 'full',
  over: FxOver = {},
): FoBriefInput {
  const decision = {
    stance:
      key === 'final'
        ? ('final' as const)
        : key === 'agree'
          ? ('agree' as const)
          : ('hold' as const),
    offer: FX_OFFER,
    reasonKeys: key === 'move' ? (['goal_met'] as const).slice() : [],
    allowedNumbers: [FX_OFFER.capHit, FX_OFFER.seasons],
  }
  const input: FoBriefInput = {
    speaker,
    key,
    present: ['ray', 'dot', 'bunk', 'hal', 'sully'],
    player: { name: 'Player A', pressLevel },
    decision,
    deal: FX_OFFER,
    facts: FX_FACTS,
    playerText: 'I want more money, I think I earned it',
    rosterNames: ['Player A', 'Player B', 'Stick Menace'],
  }
  // an override of `undefined` removes the field
  const merged: Record<string, unknown> = { ...input, ...over }
  return Object.fromEntries(
    Object.entries(merged).filter(([, v]) => v !== undefined),
  ) as unknown as FoBriefInput
}

/** Every (key, speaker) pair of the registry. */
export function allPairs(): [FoLineKey, FoSpeaker][] {
  return (Object.keys(FO_LINES) as FoLineKey[]).flatMap((k) =>
    FO_LINES[k].speakers.map((s): [FoLineKey, FoSpeaker] => [k, s]),
  )
}
