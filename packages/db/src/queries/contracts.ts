import { and, eq, sql, type SQL } from 'drizzle-orm'
import { db } from '../client.js'
import { playerContracts } from '../schema/index.js'
import type {
  ContractAiSide,
  ContractProposer,
  ContractStatus,
  ContractType,
} from '../schema/index.js'
import { MEMBER_CONDITION, listRosterMenuMembers, type RosterMenuMember } from './club-members.js'
import { execLockSql } from './front-office-exec.js'
import { closeTalksOnGmEdit } from './gm-override.js'
import type { FoTx } from './front-office.js'

/**
 * Pretend player contracts (task contracts-a, migration 0088; contracts-v2, migration 0089). The
 * site proposes a deal from the member's stats; the GM approves or edits it; only APPROVED deals
 * are public. A term counts club seasons (`club_seasons`): seasons left are not stored, the web
 * app counts the seasons since the signing season (`apps/web/src/lib/contracts/seasons.ts`).
 *
 * Member rule: a deal with a `players` row belongs to a team member (`MEMBER_CONDITION`). An AI
 * skater has no `players` row (`ai_name` instead). Every public read below enforces this in SQL,
 * so a guest never shows even if a row were written for one. AI goalies and Jimmy Cap are members
 * and their deals show, marked AI.
 */

/** One deal as stored, with the signing title's name and order. */
export interface ContractRow {
  id: number
  /** Null for an AI skater (then `aiName` is set). */
  playerId: number | null
  aiName: string | null
  aiJersey: number | null
  aiSide: ContractAiSide | null
  aiPosition: string | null
  isAi: boolean
  signedSeasonId: number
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
  /** The in-depth explanation (0090). Admin only. */
  explanation: string | null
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
  /** Null for an AI skater (no player page, no link). */
  playerId: number | null
  isAi: boolean
  /** `players.ai_goalie_side` of an AI goalie; null for every other deal. */
  aiGoalieSide: ContractAiSide | null
  /** Side of an AI skater's bench set, when known. */
  aiSide: ContractAiSide | null
  /** An AI skater's position from the GM (LD, RD, W), when known. */
  aiPosition: string | null
  signedSeasonId: number
  contractType: ContractType
  /** Whole dollars. */
  capHit: number
  lengthYears: number
  signedTitleId: number
  signedTitleName: string
  signedTitleOrder: number | null
  proposedBy: ContractProposer
  approvedAt: Date | null
  /** The player's gamertag, or an AI skater's name. */
  gamertag: string
  jerseyNumber: number | null
}

// A type alias, not an interface: `db.execute<T>` needs T to fit `Record<string, unknown>`.
// eslint-disable-next-line @typescript-eslint/consistent-type-definitions
type RawContract = {
  id: number | string
  player_id: number | string | null
  ai_name?: string | null
  ai_jersey?: number | string | null
  ai_side?: ContractAiSide | null
  ai_position?: string | null
  is_ai?: boolean
  signed_season_id: number | string
  ai_goalie_side?: ContractAiSide | null
  contract_type: ContractType
  cap_hit: number | string
  length_years: number | string
  signed_title_id: number | string
  signed_title_name: string
  signed_title_order: number | string | null
  status: ContractStatus
  proposed_by: ContractProposer
  why: string | null
  explanation?: string | null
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
    playerId: r.player_id === null ? null : Number(r.player_id),
    aiName: r.ai_name ?? null,
    aiJersey: r.ai_jersey === null || r.ai_jersey === undefined ? null : Number(r.ai_jersey),
    aiSide: r.ai_side ?? null,
    aiPosition: r.ai_position ?? null,
    isAi: r.is_ai ?? false,
    signedSeasonId: Number(r.signed_season_id),
    contractType: r.contract_type,
    capHit: Number(r.cap_hit),
    lengthYears: Number(r.length_years),
    signedTitleId: Number(r.signed_title_id),
    signedTitleName: r.signed_title_name,
    signedTitleOrder: r.signed_title_order === null ? null : Number(r.signed_title_order),
    status: r.status,
    proposedBy: r.proposed_by,
    why: r.why,
    explanation: r.explanation ?? null,
    gmNote: r.gm_note,
    createdAt: new Date(r.created_at),
    approvedAt: toDate(r.approved_at),
    replacedAt: toDate(r.replaced_at),
  }
}

const CONTRACT_COLUMNS = sql`c.id, c.player_id, c.ai_name, c.ai_jersey, c.ai_side, c.ai_position, c.is_ai,
  c.signed_season_id, c.contract_type, c.cap_hit, c.length_years, c.signed_title_id, gt.name as signed_title_name, gt.release_order as signed_title_order,
  c.status, c.proposed_by, c.why, c.explanation, c.gm_note, c.created_at, c.approved_at, c.replaced_at`

/** The columns a public page may read: no `gm_note`, no `why`, no `replaced_at`. */
const PUBLIC_CONTRACT_COLUMNS = sql`c.id, c.player_id, c.is_ai, c.ai_side, c.ai_position, c.signed_season_id,
  c.contract_type, c.cap_hit, c.length_years,
  c.signed_title_id, gt.name as signed_title_name, gt.release_order as signed_title_order,
  c.proposed_by, c.approved_at`

/**
 * The SQL behind the public reads, split out so a test can read it without a database. Approved
 * deals only: an AI deal (`is_ai`, with or without a `players` row: Jimmy Cap has one but is no
 * member), or a team member (`MEMBER_CONDITION`; AI goalies are members); one player when `playerId` is given.
 */
export function approvedContractsQuery(playerId?: number) {
  return sql`select ${PUBLIC_CONTRACT_COLUMNS},
      coalesce(p.gamertag, c.ai_name) as gamertag,
      coalesce(pp.jersey_number, c.ai_jersey) as jersey_number,
      p.ai_goalie_side
    from player_contracts c
    left join players p on p.id = c.player_id
    join game_titles gt on gt.id = c.signed_title_id
    left join player_profiles pp on pp.player_id = p.id
    where c.status = 'approved'
      and (c.player_id is null or c.is_ai or ${MEMBER_CONDITION})
      ${playerId === undefined ? sql`` : sql`and c.player_id = ${playerId}`}
    order by c.cap_hit desc, lower(coalesce(p.gamertag, c.ai_name))`
}

type RawPublicContract = Pick<
  RawContract,
  | 'id'
  | 'player_id'
  | 'is_ai'
  | 'ai_side'
  | 'ai_position'
  | 'signed_season_id'
  | 'ai_goalie_side'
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
    playerId: r.player_id === null ? null : Number(r.player_id),
    isAi: r.is_ai ?? false,
    aiGoalieSide: r.ai_goalie_side ?? null,
    aiSide: r.ai_side ?? null,
    aiPosition: r.ai_position ?? null,
    signedSeasonId: Number(r.signed_season_id),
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

/** One member's approved deal, or null (no deal, or not a member). */
export async function getApprovedContract(playerId: number): Promise<PublicContractRow | null> {
  const rows = await db.execute<RawPublicContract>(approvedContractsQuery(playerId))
  const first = rows[0]
  return first === undefined ? null : publicContractFromRow(first)
}

/** Can this player have a deal at all: a team member (AI goalies are members). */
export function contractPlayerQuery(playerId: number) {
  return sql`select p.id from players p
    where p.id = ${playerId} and ${MEMBER_CONDITION}`
}

export async function isContractPlayer(playerId: number): Promise<boolean> {
  return (await db.execute<{ id: number }>(contractPlayerQuery(playerId))).length > 0
}

/**
 * The members who can get a deal on the admin page: on the roster of `gameTitleId` (the default
 * title) or pinned to it, never an AI goalie. Same set as the nav's Roster menu "current" group.
 * (The AI goalies' deals come from the backfill.)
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
 * Not public. It starts in the current season (`signedSeasonId`); approval keeps that season.
 */
export async function saveContractProposal(args: {
  playerId: number
  input: ContractInput
  why: string
  explanation?: string | null
  signedTitleId: number
  signedSeasonId: number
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
        signedSeasonId: args.signedSeasonId,
        status: 'proposed',
        proposedBy: 'site',
        why: args.why,
        explanation: args.explanation ?? null,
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
      .set({ status: 'approved', approvedAt: args.now })
      .where(eq(playerContracts.id, open.id))
    return { ok: true, id: open.id } as const
  })
}

/**
 * The GM's own deal ("Edit and approve"): approved at once, `proposed_by` = gm. The old approved
 * deal and any open proposal become `replaced`.
 *
 * Override hook (front office step 1, design 8.4): the player's open front office talks become
 * `overridden` in the SAME transaction (`closeTalksOnGmEdit`; the GM note is stored as the private
 * override note). The execution advisory lock is taken first, so this edit and an execution take
 * their locks in one order and cannot deadlock; if one still fails with a retryable code, the
 * whole edit rolls back and `GmEditRetryableError` is thrown.
 */
export async function saveGmContract(args: {
  playerId: number
  input: ContractInput
  gmNote: string | null
  signedTitleId: number
  signedSeasonId: number
  now: Date
  /** Who made the edit, for the audit line of a closed talk. */
  actor?: { playerId: number | null; name: string }
}): Promise<number> {
  return db.transaction(async (tx) => {
    await tx.execute(execLockSql())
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
        signedSeasonId: args.signedSeasonId,
        status: 'approved',
        proposedBy: 'gm',
        gmNote: args.gmNote,
        createdAt: args.now,
        approvedAt: args.now,
      })
      .returning({ id: playerContracts.id })
    const id = insertedId(row)
    await closeTalksOnGmEdit(
      (fn) =>
        tx.transaction((sp) =>
          fn({
            execute: async <T extends Record<string, unknown>>(query: SQL) =>
              (await sp.execute<T>(query)) as readonly T[],
          } satisfies FoTx),
        ),
      args.playerId,
      {
        note: args.gmNote,
        now: args.now,
        actor: args.actor ?? { playerId: null, name: 'admin' },
      },
    )
    return id
  })
}

/**
 * "Approve all": every open proposal becomes the approved deal of its owner (a player or an AI
 * skater); the old approved deal becomes `replaced` (history). One transaction. Returns how many
 * deals were approved. Proposals keep their signing season.
 */
export async function approveAllContractProposals(now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    const open = await tx
      .select()
      .from(playerContracts)
      .where(eq(playerContracts.status, 'proposed'))
      .for('update')
    for (const row of open) {
      const owner =
        row.playerId !== null
          ? eq(playerContracts.playerId, row.playerId)
          : sql`lower(${playerContracts.aiName}) = lower(${row.aiName})`
      await tx
        .update(playerContracts)
        .set({ status: 'replaced', replacedAt: now })
        .where(and(owner, eq(playerContracts.status, 'approved')))
      await tx
        .update(playerContracts)
        .set({ status: 'approved', approvedAt: now })
        .where(eq(playerContracts.id, row.id))
    }
    return open.length
  })
}

/** Someone who has at least one deal row: a player or an AI skater. Admin page only. */
export interface ContractOwner {
  playerId: number | null
  /** Gamertag, or an AI skater's name. */
  name: string
  jerseyNumber: number | null
  aiPosition: string | null
  isAi: boolean
}

/** Every owner of a deal row (any status), A to Z. */
export async function listContractOwners(): Promise<ContractOwner[]> {
  const rows = await db.execute<{
    player_id: number | string | null
    name: string
    jersey_number: number | string | null
    ai_position: string | null
    is_ai: boolean
  }>(
    sql`select c.player_id, coalesce(p.gamertag, c.ai_name) as name,
        coalesce(max(pp.jersey_number), max(c.ai_jersey)) as jersey_number,
        max(c.ai_position) as ai_position, bool_or(c.is_ai) as is_ai
      from player_contracts c
      left join players p on p.id = c.player_id
      left join player_profiles pp on pp.player_id = p.id
      group by c.player_id, coalesce(p.gamertag, c.ai_name)
      order by lower(coalesce(p.gamertag, c.ai_name))`,
  )
  return rows.map((r) => ({
    playerId: r.player_id === null ? null : Number(r.player_id),
    name: r.name,
    jerseyNumber: r.jersey_number === null ? null : Number(r.jersey_number),
    aiPosition: r.ai_position,
    isAi: r.is_ai,
  }))
}

/** Every deal row (any status) of AI skaters (no `players` row), newest first. Admin page only. */
export async function listAiSkaterContracts(): Promise<ContractRow[]> {
  const rows = await db.execute<RawContract>(
    sql`select ${CONTRACT_COLUMNS}
      from player_contracts c
      join game_titles gt on gt.id = c.signed_title_id
      where c.player_id is null
      order by c.id desc`,
  )
  return rows.map(contractFromRow)
}
