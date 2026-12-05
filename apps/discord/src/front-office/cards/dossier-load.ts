import {
  ownStatsOf,
  parseGoalSpec,
  type ClubGroupNorm,
  type CountedGame,
  type DealTerms,
  type FoClubSeason,
  type FoContract,
  type FoPlayer,
  type GoalRow,
  type PositionGroup,
  type PositionSplit,
  type TeamRecordSplit,
} from '@eanhl/db/front-office'
import { seasonsLeftOf } from '@eanhl/db/news'
import { deadlineAt, edmontonFriendly } from '../deadline.ts'
import { goalFact } from '../goals-flow.ts'
import { goalWords } from '../prompts.ts'
import type { DossierBundle, DossierGoal } from './dossier.ts'

/**
 * Reads the data bundle of a player dossier (talk v3). Read only. The three first reads are the
 * talk store's own (his deal, his goals, his counted games). The others are optional: a store that
 * does not have them (the simulator, a test) gives a dossier without those parts. Every read fails
 * soft: a part that cannot be read is left out and the talk goes on (`onError` gets one line).
 */
export interface DossierSource {
  getApprovedContract(playerId: number): Promise<FoContract | null>
  listGoalsFor(playerId: number, clubSeasonId: number): Promise<GoalRow[]>
  listCountedGames(playerId: number, fromIso: string): Promise<CountedGame[]>
  /** FIX-H: his last 26 counted games by position group. */
  getPositionSplit?(playerId: number): Promise<PositionSplit>
  /** FIX-H: the club's norm per position group, this player left out. */
  listClubGroupNorms?(excludePlayerId: number): Promise<Record<PositionGroup, ClubGroupNorm>>
  /** FIX-H: the team's record with and without him. */
  getTeamRecordSplit?(playerId: number): Promise<TeamRecordSplit>
  /** Bot memory: active storylines about him. */
  listStorylinesFor?(playerId: number, now: Date): Promise<{ title: string; angle: string }[]>
  /** Bot memory: his claims that are not rejected. */
  listClaimsFor?(playerId: number, now: Date): Promise<{ text: string; trust: string }[]>
  /** How the press stands with him. */
  listPressRelationsFor?(playerId: number, now: Date): Promise<{ who: string; level: string }[]>
}

export interface DossierTalkState {
  mode: 'self' | 'agent'
  turns: number
  table: DealTerms[]
  sheetOpen: DealTerms | null
  latestAsk: { capHit: number; seasons?: number } | null
  finalGiven: boolean
  rudeMessages: number
}

export interface LoadDossierArgs {
  src: DossierSource
  player: FoPlayer
  /** The name the lines use for him. */
  name: string
  season: FoClubSeason
  /** `Snapshot.inputs` of the talk: his career line (his own numbers). */
  snapshotInputs: unknown
  talk: DossierTalkState
  now: Date
  onError?: (part: string, err: unknown) => void
}

function goalOf(g: GoalRow): DossierGoal | null {
  const spec = parseGoalSpec(g.spec)
  if (spec === null) return null
  return { text: goalWords(goalFact(spec)), status: g.status, setter: g.setter }
}

export async function loadDossierBundle(a: LoadDossierArgs): Promise<DossierBundle> {
  const { src, player } = a
  const soft = async <T>(part: string, read: () => Promise<T>, empty: T): Promise<T> => {
    try {
      return await read()
    } catch (err: unknown) {
      a.onError?.(part, err)
      return empty
    }
  }
  const [contract, goals, games, split, norms, record, storylines, claims, relationships] =
    await Promise.all([
      soft('deal', () => src.getApprovedContract(player.id), null),
      soft('goals', () => src.listGoalsFor(player.id, a.season.id), []),
      soft('games', () => src.listCountedGames(player.id, a.season.startsAt), []),
      soft('split', async () => (await src.getPositionSplit?.(player.id)) ?? null, null),
      soft('norms', async () => (await src.listClubGroupNorms?.(player.id)) ?? null, null),
      soft('record', async () => (await src.getTeamRecordSplit?.(player.id)) ?? null, null),
      soft('storylines', async () => (await src.listStorylinesFor?.(player.id, a.now)) ?? [], []),
      soft('claims', async () => (await src.listClaimsFor?.(player.id, a.now)) ?? [], []),
      soft('press', async () => (await src.listPressRelationsFor?.(player.id, a.now)) ?? [], []),
    ])
  const deadline = deadlineAt(a.season)
  return {
    player: { name: a.name, pressLevel: player.pressLevel },
    season: {
      label: a.season.label,
      deadlineText: deadline === null ? null : edmontonFriendly(deadline),
    },
    deal:
      contract === null
        ? null
        : {
            contractType: contract.contractType,
            capHit: contract.capHit,
            lengthYears: contract.lengthYears,
            seasonsLeft: seasonsLeftOf(contract.lengthYears, contract.signedIndex, a.season.index),
          },
    talk: a.talk,
    goals: goals.flatMap((g) => {
      const d = goalOf(g)
      return d === null ? [] : [d]
    }),
    lastGames: [...games].reverse().slice(0, 5),
    seasonStats: ownStatsOf(a.snapshotInputs, games),
    split,
    norms,
    record,
    storylines,
    claims,
    relationships,
  }
}
