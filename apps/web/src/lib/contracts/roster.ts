type ContractAiSide = 'home' | 'away'

/**
 * The 27 pretend deals of contracts v2 (operator answers 2026-11-28/29, task contracts-v2): 23
 * running (11 real players, 2 AI goalies, 10 AI skaters) and 4 expired free agents. The names
 * are the team's sheet names; `playerId` is the `players` row. AI skaters have no row (except
 * Jimmy Cap). Jerseys, sides and positions of AI players are what the GM gave; null = unknown.
 */

export type RosterKind = 'real' | 'ai-goalie' | 'ai-skater'

export interface RosterEntry {
  /** Stable key for tables and tests. */
  key: string
  /** The name the team uses (sheet name); an AI skater's name is stored on the deal. */
  name: string
  /** `players.id`, or null for an AI skater with no row. */
  playerId: number | null
  kind: RosterKind
  expired: boolean
  aiSide: ContractAiSide | null
  /** Jersey in the game; may be moved by the member-priority rule. */
  aiJersey: number | null
  aiPosition: string | null
  /** Beev: entry-level deal to the end of the current season, whatever length that takes. */
  elcThroughCurrent?: boolean
}

const real = (
  key: string,
  name: string,
  playerId: number,
  extra: Partial<RosterEntry> = {},
): RosterEntry => ({
  key,
  name,
  playerId,
  kind: 'real',
  expired: false,
  aiSide: null,
  aiJersey: null,
  aiPosition: null,
  ...extra,
})

const aiGoalie = (
  key: string,
  name: string,
  playerId: number,
  side: ContractAiSide,
): RosterEntry => ({
  key,
  name,
  playerId,
  kind: 'ai-goalie',
  expired: false,
  aiSide: side,
  aiJersey: null,
  aiPosition: 'G',
})

const aiSkater = (
  key: string,
  name: string,
  extra: Partial<RosterEntry> & { playerId?: number | null } = {},
): RosterEntry => ({
  key,
  name,
  playerId: null,
  kind: 'ai-skater',
  expired: false,
  aiSide: null,
  aiJersey: null,
  aiPosition: null,
  ...extra,
})

export const CONTRACT_ROSTER: readonly RosterEntry[] = [
  real('silky', 'Silky', 2),
  real('joey', 'Joey Flopfish', 5),
  real('erb', 'Erb', 1),
  real('stick', 'Stick Menace', 3),
  real('raz', 'Raz', 6),
  real('zwang', 'Z Wang', 11),
  real('beev', 'Beev', 8, { elcThroughCurrent: true }),
  real('daquarius', 'DaQuarius McBum', 13),
  real('scoot', 'Scoot', 10),
  real('benson', 'Benson', 12),
  real('utiz23', 'Utiz23', 28),
  aiGoalie('lehmann', 'Matteo Lehmann', 229, 'home'),
  aiGoalie('wagner', 'Jonas Wagner', 230, 'away'),
  aiSkater('jennings', 'Jennings', { aiSide: 'home' }),
  aiSkater('petrov', 'Petrov', { aiSide: 'home', aiJersey: 7 }),
  aiSkater('martinez', 'Martinez', { aiSide: 'home' }),
  aiSkater('nagy', 'Nagy', { aiSide: 'away', aiPosition: 'RD' }),
  aiSkater('wilson', 'Wilson', { aiSide: 'away', aiJersey: 96 }),
  aiSkater('dvorak', 'Dvorak', { aiSide: 'away' }),
  aiSkater('lee', 'Lee'),
  aiSkater('jimmycap', 'Jimmy Cap', { playerId: 231 }),
  aiSkater('gill', 'Gill', { aiPosition: 'RW' }),
  aiSkater('jackson', 'Jackson', { aiPosition: 'LD' }),
  real('adolph', 'adolph151', 25, { expired: true }),
  real('awesomelion', 'AwesomeLion', 20, { expired: true }),
  real('mjw', 'MJW501', 23, { expired: true }),
  real('bosh', 'BoshBandrews', 21, { expired: true }),
]

export const EXPECTED_RUNNING = 23
export const EXPECTED_EXPIRED = 4
