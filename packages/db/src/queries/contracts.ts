import { and, eq, sql } from 'drizzle-orm'
import { db } from '../client.js'
import { playerContracts } from '../schema/index.js'
import type { ContractProposer, ContractStatus, ContractType } from '../schema/index.js'
import { MEMBER_CONDITION, listRosterMenuMembers, type RosterMenuMember } from './club-members.js'
import { getSeasonPlayerMatchStats } from './players.js'

/**
 * Pretend player contracts (task contracts-a, migration 0088). The site proposes a deal from the
 * member's stats; the GM approves or edits it; only APPROVED deals are public. Years left are not
 * stored: the web app counts the titles that passed since the signing title
 * (`apps/web/src/lib/contracts/years.ts`).
 *
 * Member rule: a contract exists only for a team member (`MEMBER_CONDITION`) who is not an AI
 * goalie. Every public read below enforces this in SQL, so a guest or an AI goalie never shows
 * even if a row were written for one.
 */

/** One deal as stored, with the signing title's name and order. */
export interface ContractRow {
  id: number
  playerId: number
  contractType: ContractType
  /** Whole dollars. */
  capHit: number
  lengthYears: number
  signedTitleId: number
  signedTitleName: string
  /** `game_titles.release_order` of the signing title (null when the title has none). */
  signedTitleOrder: number | null
  status: ContractStatus
  proposedBy: ContractProposer
  why: string | null
  gmNote: string | null
  createdAt: Date
  approvedAt: Date | null
  replacedAt: Date | null
}

/**
 * An approved deal plus the member it belongs to (public pages). It is an explicit type, not an
 * extension of `ContractRow`: it has no `gmNote`, no `why` and no `replacedAt`. Those stay on the
 * admin page. The public SQL does not select them either.
 */
export interface PublicContractRow {
  id: number
  playerId: number
  contractType: ContractType
  /** Whole dollars. */
  capHit: number
  lengthYears: number
  signedTitleId: number
  signedTitleName: string
  signedTitleOrder: number | null
  proposedBy: ContractProposer
  approvedAt: Date | null
  gamertag: string
  jerseyNumber: number | null
}

// A type alias, not an interface: `db.execute<T>` needs T to fit `Record<string, unknown>`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawContract = {
  id: number | string
  player_id: number | string
  contract_type: ContractType
  cap_hit: number | string
  length_years: number | string
  signed_title_id: number | string
  signed_title_name: string
  signed_title_order: number | string | null
  status: ContractStatus
  proposed_by: ContractProposer
  why: string | null
  gm_note: string | null
  created_at: Date | string
  approved_at: Date | string | null
  replaced_at: Date | string | null
  gamertag?: string
  jersey_number?: number | string | null
}

const toDate = (v: Date | string | null): Date | null => (v === null ? null : new Date(v))

export function contractFromRow(r: RawContract): ContractRow {
  return {
    id: Number(r.id),
    playerId: Number(r.player_id),
    contractType: r.contract_type,
    capHit: Number(r.cap_hit),
    lengthYears: Number(r.length_years),
    signedTitleId: Number(r.signed_title_id),
    signedTitleName: r.signed_title_name,
    signedTitleOrder: r.signed_title_order === null ? null : Number(r.signed_title_order),
    status: r.status,
    proposedBy: r.proposed_by,
    why: r.why,
    gmNote: r.gm_note,
    createdAt: new Date(r.created_at),
    approvedAt: toDate(r.approved_at),
    replacedAt: toDate(r.replaced_at),
  }
}

const CONTRACT_COLUMNS = sql`c.id, c.player_id, c.contract_type, c.cap_hit, c.length_years,
  c.signed_title_id, gt.name as signed_title_name, gt.release_order as signed_title_order,
  c.status, c.proposed_by, c.why, c.gm_note, c.created_at, c.approved_at, c.replaced_at`

/** The columns a public page may read: no `gm_note`, no `why`, no `replaced_at`. */
const PUBLIC_CONTRACT_COLUMNS = sql`c.id, c.player_id, c.contract_type, c.cap_hit, c.length_years,
  c.signed_title_id, gt.name as signed_title_name, gt.release_order as signed_title_order,
  c.proposed_by, c.approved_at`

/**
 * The SQL behind the public reads, split out so a test can read it without a database. Approved
 * deals only, for team members who are not AI goalies; one player when `playerId` is given.
 */
export function approvedContractsQuery(playerId?: number) {
  return sql`select ${PUBLIC_CONTRACT_COLUMNS}, p.gamertag, pp.jersey_number
    from player_contracts c
    join players p on p.id = c.player_id
    join game_titles gt on gt.id = c.signed_title_id
    left join player_profiles pp on pp.player_id = p.id
    where c.status = 'approved'
      and p.ai_goalie_side is null
      and ${MEMBER_CONDITION}
      ${playerId === undefined ? sql`` : sql`and c.player_id = ${playerId}`}
    order by c.cap_hit desc, lower(p.gamertag)`
}

type RawPublicContract = Pick<
  RawContract,
  | 'id'
  | 'player_id'
  | 'contract_type'
  | 'cap_hit'
  | 'length_years'
  | 'signed_title_id'
  | 'signed_title_name'
  | 'signed_title_order'
  | 'proposed_by'
  | 'approved_at'
  | 'gamertag'
  | 'jersey_number'
>

/** Field by field on purpose: a private column can never ride along by a spread. */
export function publicContractFromRow(r: RawPublicContract): PublicContractRow {
  return {
    id: Number(r.id),
    playerId: Number(r.player_id),
    contractType: r.contract_type,
    capHit: Number(r.cap_hit),
    lengthYears: Number(r.length_years),
    signedTitleId: Number(r.signed_title_id),
    signedTitleName: r.signed_title_name,
    signedTitleOrder: r.signed_title_order === null ? null : Number(r.signed_title_order),
    proposedBy: r.proposed_by,
    approvedAt: toDate(r.approved_at),
    gamertag: r.gamertag ?? '',
    jerseyNumber:
      r.jersey_number === null || r.jersey_number === undefined ? null : Number(r.jersey_number),
  }
}

function insertedId(row: { id: number } | undefined): number {
  if (row === undefined) throw new Error('player_contracts insert returned no row')
  return row.id
}

/** Every approved deal of a team member (no guests, no AI goalies), biggest cap hit first. */
export async function listApprovedContracts(): Promise<PublicContractRow[]> {
  const rows = await db.execute<RawPublicContract>(approvedContractsQuery())
  return rows.map(publicContractFromRow)
}

/** One member's approved deal, or null (no deal, a guest, an AI goalie). */
export async function getApprovedContract(playerId: number): Promise<PublicContractRow | null> {
  const rows = await db.execute<RawPublicContract>(approvedContractsQuery(playerId))
  const first = rows[0]
  return first === undefined ? null : publicContractFromRow(first)
}

/** Can this player have a deal at all: a team member who is not an AI goalie. */
export function contractPlayerQuery(playerId: number) {
  return sql`select p.id from players p
    where p.id = ${playerId} and p.ai_goalie_side is null and ${MEMBER_CONDITION}`
}

export async function isContractPlayer(playerId: number): Promise<boolean> {
  return (await db.execute<{ id: number }>(contractPlayerQuery(playerId))).length > 0
}

/**
 * The members who can get a deal: on the roster of `gameTitleId` (the default title) or pinned to
 * it, never an AI goalie. Same set as the nav's Roster menu "current" group.
 */
export async function listContractMembers(gameTitleId: number): Promise<RosterMenuMember[]> {
  return (await listRosterMenuMembers(gameTitleId)).filter((m) => m.isCurrent)
}

/** Every deal row (any status) of these players, newest first. Admin page only. */
export async function listContractsForPlayers(
  playerIds: readonly number[],
): Promise<ContractRow[]> {
  if (playerIds.length === 0) return []
  const rows = await db.execute<RawContract>(
    sql`select ${CONTRACT_COLUMNS}
      from player_contracts c
      join game_titles gt on gt.id = c.signed_title_id
      where c.player_id in (${sql.join(
        playerIds.map((id) => sql`${id}`),
        sql`, `,
      )})
      order by c.id desc`,
  )
  return rows.map(contractFromRow)
}

/** What the proposal rule reads for a set of players (see `apps/web/src/lib/contracts/proposal.ts`). */
export interface ContractStatInputs {
  /** Club games per player across every title (one row per game in `player_match_stats`). */
  totalGames: Map<number, number>
  /** Per-match rows in `gameTitleId`, in the shape `computeSeasonAvgs` reads. */
  titleRows: Awaited<ReturnType<typeof getSeasonPlayerMatchStats>>
}

/** The club-game counts and the current title's per-match rows for the given players. */
export async function getContractStatInputs(
  playerIds: readonly number[],
  gameTitleId: number,
): Promise<ContractStatInputs> {
  if (playerIds.length === 0) return { totalGames: new Map(), titleRows: [] }
  const ids = [...playerIds]
  const [counts, titleRows] = await Promise.all([
    db.execute<{ player_id: number | string; games: string | number }>(
      sql`select pms.player_id, count(*) as games
        from player_match_stats pms
        where pms.player_id in (${sql.join(
          ids.map((id) => sql`${id}`),
          sql`, `,
        )})
        group by pms.player_id`,
    ),
    // "Before the end of time": the query reads games played before a date; every game counts here.
    getSeasonPlayerMatchStats(gameTitleId, new Date('9999-01-01T00:00:00Z'), ids),
  ])
  return {
    totalGames: new Map(counts.map((r) => [Number(r.player_id), Number(r.games)] as const)),
    titleRows,
  }
}

// ─── Writes (admin only; the web actions check the admin first) ─────────────────────────────

/** The deal's numbers as the admin form or the proposal rule gives them (already validated). */
export interface ContractInput {
  contractType: ContractType
  capHit: number
  lengthYears: number
}

export type ContractWriteResult =
  | { ok: true; id: number }
  | { ok: false; code: 'no_proposal' | 'changed' }

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0]

async function retire(tx: Tx, playerId: number, status: 'approved' | 'proposed', now: Date) {
  await tx
    .update(playerContracts)
    .set({ status: 'replaced', replacedAt: now })
    .where(and(eq(playerContracts.playerId, playerId), eq(playerContracts.status, status)))
}

/**
 * Store a fresh site proposal: any open proposal becomes `replaced`, the new one is `proposed`.
 * Not public. `signedTitleId` is the default title now (the approval sets it again).
 */
export async function saveContractProposal(args: {
  playerId: number
  input: ContractInput
  why: string
  signedTitleId: number
  now: Date
}): Promise<number> {
  return db.transaction(async (tx) => {
    await retire(tx, args.playerId, 'proposed', args.now)
    const [row] = await tx
      .insert(playerContracts)
      .values({
        playerId: args.playerId,
        contractType: args.input.contractType,
        capHit: args.input.capHit,
        lengthYears: args.input.lengthYears,
        signedTitleId: args.signedTitleId,
        status: 'proposed',
        proposedBy: 'site',
        why: args.why,
        createdAt: args.now,
      })
      .returning({ id: playerContracts.id })
    return insertedId(row)
  })
}

/**
 * Approve the open proposal as it is. The old approved deal becomes `replaced`. `expected` is the
 * deal the GM saw: when the stored proposal differs (someone proposed again meanwhile) nothing
 * changes and the result says `changed`.
 */
export async function approveContractProposal(args: {
  playerId: number
  expected: ContractInput
  signedTitleId: number
  now: Date
}): Promise<ContractWriteResult> {
  return db.transaction(async (tx) => {
    const [open] = await tx
      .select()
      .from(playerContracts)
      .where(
        and(eq(playerContracts.playerId, args.playerId), eq(playerContracts.status, 'proposed')),
      )
      .for('update')
    if (open === undefined) return { ok: false, code: 'no_proposal' } as const
    if (
      open.contractType !== args.expected.contractType ||
      open.capHit !== args.expected.capHit ||
      open.lengthYears !== args.expected.lengthYears
    ) {
      return { ok: false, code: 'changed' } as const
    }
    await retire(tx, args.playerId, 'approved', args.now)
    await tx
      .update(playerContracts)
      .set({ status: 'approved', approvedAt: args.now, signedTitleId: args.signedTitleId })
      .where(eq(playerContracts.id, open.id))
    return { ok: true, id: open.id } as const
  })
}

/**
 * The GM's own deal ("Edit and approve"): approved at once, `proposed_by` = gm. The old approved
 * deal and any open proposal become `replaced`.
 */
export async function saveGmContract(args: {
  playerId: number
  input: ContractInput
  gmNote: string | null
  signedTitleId: number
  now: Date
}): Promise<number> {
  return db.transaction(async (tx) => {
    await retire(tx, args.playerId, 'approved', args.now)
    await retire(tx, args.playerId, 'proposed', args.now)
    const [row] = await tx
      .insert(playerContracts)
      .values({
        playerId: args.playerId,
        contractType: args.input.contractType,
        capHit: args.input.capHit,
        lengthYears: args.input.lengthYears,
        signedTitleId: args.signedTitleId,
        status: 'approved',
        proposedBy: 'gm',
        gmNote: args.gmNote,
        createdAt: args.now,
        approvedAt: args.now,
      })
      .returning({ id: playerContracts.id })
    return insertedId(row)
  })
}
