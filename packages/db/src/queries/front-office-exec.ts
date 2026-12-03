/* eslint-disable @typescript-eslint/consistent-type-definitions -- raw row types must be type aliases for db.execute<T> */
import { sql, type SQL } from 'drizzle-orm'
import {
  FO_LIMITS,
  capCheck,
  sheetHash,
  validateSheet,
  type AcceptResult,
  type AcceptedBy,
  type ExecResult,
  type FoActor,
  type NegotiationState,
  type UndoResult,
} from '../front-office/index.js'
import { DISCORD_USER_ID_RE } from './discord-ids.js'
import {
  DISCORD_ID_SQL,
  FO_CAP,
  FO_LIVE_STATES,
  currentPlace,
  foDb,
  loadCalendar,
  loadCapDeals,
  negotiationByIdSql,
  negotiationFromRow,
  num,
  writeFoAudit,
  capOwnerKey,
  type FoDb,
  type FoTx,
  type NegRaw,
} from './front-office.js'

// Front office, step 1: the three acts that bind (design 8.1), the one-transaction execution
// (8.3) and the operator's Undo and override (8.4). Nothing here talks to Discord. A generated
// line never reaches this file: it takes ids, a Discord user id from a button press, a version and
// a hash.
//
// Locks, in this order, in every writer here: (1) one transaction advisory lock for all front
// office executions and undos, so two talks cannot both pass the cap check on the same payroll;
// (2) the talk row `FOR UPDATE`; (3) the player's approved deal `FOR UPDATE`; (4) every approved
// deal `FOR UPDATE` (the payroll the cap check reads), in id order. The unique partial index on
// `player_contracts.batch` for `fo:` rows is a second lock: even a bug cannot insert two deals for
// one talk.

const ts = (d: Date): SQL => sql`${d.toISOString()}::timestamptz`

/** The transaction advisory lock all executions and undos take first. */
export function execLockSql(): SQL {
  return sql`select pg_advisory_xact_lock(hashtext('front_office_execute'))`
}

// ── B1 and B2: accept ────────────────────────────────────────────────────────

export function playerDiscordSql(playerId: number): SQL {
  return sql`select ${DISCORD_ID_SQL} as discord_user_id from players p where p.id = ${playerId}`
}

/**
 * The accept itself: the guards sit in the WHERE, so a stale sheet, a wrong state or a second click
 * changes nothing even if the code above them were wrong.
 */
export function acceptSql(a: {
  talkId: number
  version: number
  hash: string
  by: AcceptedBy
  now: Date
}): SQL {
  return sql`update front_office_negotiations as n
    set state = 'accepted', accepted_at = ${ts(a.now)}, accepted_by = ${a.by}, updated_at = ${ts(a.now)}
    where n.id = ${a.talkId} and n.state = 'offered' and n.accepted_at is null
      and n.executed_contract_id is null
      and n.sheet_version = ${a.version} and n.sheet_hash = ${a.hash}
    returning n.id`
}

/**
 * B1: the player's Accept button. Allowed only for the talk's player (the Discord user id of the
 * press matches his), a `talks` row in state `offered`, the current sheet version and hash. A
 * wrong user, an old version, a wrong state: nothing changes. A second press of the same button is
 * `{ ok: true, already: true }`.
 */
export async function acceptSheet(
  a: { talkId: number; userId: string; version: number; hash: string },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<AcceptResult> {
  return d.transaction(async (tx) => {
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(a.talkId, true)))[0]
    if (raw === undefined) return { ok: false, code: 'not_found' }
    const row = negotiationFromRow(raw)
    if (row.origin !== 'talks') return { ok: false, code: 'wrong_origin' }
    const owner = (
      await tx.execute<{ discord_user_id: string | null }>(playerDiscordSql(row.playerId))
    )[0]?.discord_user_id
    if (!DISCORD_USER_ID_RE.test(a.userId) || owner == null || owner !== a.userId)
      return { ok: false, code: 'wrong_user' }
    const sameSheet =
      row.sheetHash !== null && row.sheetVersion === a.version && row.sheetHash === a.hash
    if (
      sameSheet &&
      (row.state === 'accepted' || row.state === 'executed') &&
      row.acceptedBy === 'player'
    )
      return { ok: true, already: true }
    if (row.state !== 'offered') return { ok: false, code: 'wrong_state' }
    if (!sameSheet) return { ok: false, code: 'stale_sheet' }
    const done = await tx.execute(acceptSql({ ...a, by: 'player', now }))
    if (done.length === 0) return { ok: false, code: 'wrong_state' }
    await writeFoAudit(
      tx,
      { playerId: row.playerId, name: 'player' },
      {
        kind: 'fo_accept',
        target: `talk ${String(row.id)}`,
        summary: `Talk ${String(row.id)} sheet ${String(a.version)} accepted`,
      },
      now,
    )
    return { ok: true, already: false }
  })
}

/** The deadline: the season's `ends_at` minus the lead. Computed in SQL, from the stored date. */
export function deadlineDueSql(clubSeasonId: number, now: Date): SQL {
  return sql`select (cs.ends_at is not null
      and ${ts(now)} >= cs.ends_at - make_interval(hours => ${FO_LIMITS.deadlineLeadHours}::int)) as due
    from club_seasons cs where cs.id = ${clubSeasonId}`
}

/**
 * B2: Sully accepts for a silent player. Only a `default` row in state `offered`, and only when the
 * deadline (season end minus 24 hours, read from the database now) has come. It is the only
 * accept without a user.
 */
export async function acceptDefault(
  talkId: number,
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<AcceptResult> {
  return d.transaction(async (tx) => {
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(talkId, true)))[0]
    if (raw === undefined) return { ok: false, code: 'not_found' }
    const row = negotiationFromRow(raw)
    if (row.origin !== 'default') return { ok: false, code: 'wrong_origin' }
    if (
      (row.state === 'accepted' || row.state === 'executed') &&
      row.acceptedBy === 'sully_default'
    )
      return { ok: true, already: true }
    if (row.state !== 'offered') return { ok: false, code: 'wrong_state' }
    if (row.sheetHash === null || row.sheetVersion < 1) return { ok: false, code: 'stale_sheet' }
    const due = (
      await tx.execute<{ due: boolean | null }>(deadlineDueSql(row.clubSeasonId, now))
    )[0]
    if (due?.due !== true) return { ok: false, code: 'before_deadline' }
    const done = await tx.execute(
      acceptSql({
        talkId,
        version: row.sheetVersion,
        hash: row.sheetHash,
        by: 'sully_default',
        now,
      }),
    )
    if (done.length === 0) return { ok: false, code: 'wrong_state' }
    await writeFoAudit(
      tx,
      { playerId: null, name: 'front office' },
      {
        kind: 'fo_accept',
        target: `talk ${String(talkId)}`,
        summary: `Talk ${String(talkId)} accepted by Sully at the deadline`,
      },
      now,
    )
    return { ok: true, already: false }
  })
}

// ── Execution ────────────────────────────────────────────────────────────────

export function playerApprovedDealLockSql(playerId: number): SQL {
  return sql`select c.id from player_contracts c
    where c.player_id = ${playerId} and c.status = 'approved'
    order by c.id
    for update of c`
}

/** A blocked talk: only from `accepted`, so a second call cannot rewrite another state. */
export function blockSql(
  talkId: number,
  state: 'blocked' | 'blocked_stale',
  reason: string,
  now: Date,
): SQL {
  return sql`update front_office_negotiations as n
    set state = ${state}, ended_reason = ${reason.slice(0, 300)}, updated_at = ${ts(now)}
    where n.id = ${talkId} and n.state = 'accepted'
    returning n.id`
}

export function retireDealSql(contractId: number, now: Date): SQL {
  return sql`update player_contracts as c set status = 'replaced', replaced_at = ${ts(now)}
    where c.id = ${contractId} and c.status = 'approved'
    returning c.id`
}

/** The new deal: approved at once, `proposed_by` office, batch `fo:<talk id>` (a unique index). */
export function insertOfficeDealSql(a: {
  talkId: number
  playerId: number
  clubSeasonId: number
  contractType: string
  capHit: number
  seasons: number
  now: Date
}): SQL {
  return sql`insert into player_contracts
      (player_id, is_ai, contract_type, cap_hit, length_years, signed_title_id, signed_season_id,
       batch, status, proposed_by, created_at, approved_at)
    values (${a.playerId}, false, ${a.contractType}, ${a.capHit}, ${a.seasons},
      (select cs.game_title_id from club_seasons cs where cs.id = ${a.clubSeasonId}),
      ${a.clubSeasonId}, ${`fo:${String(a.talkId)}`}, 'approved', 'office', ${ts(a.now)}, ${ts(a.now)})
    returning id`
}

/** `executed_contract_id` and `executed_at` are set in the same statement as the state (the 0093 CHECK). */
export function markExecutedSql(talkId: number, contractId: number, now: Date): SQL {
  return sql`update front_office_negotiations as n
    set state = 'executed', executed_contract_id = ${contractId}, executed_at = ${ts(now)},
      updated_at = ${ts(now)}
    where n.id = ${talkId} and n.state = 'accepted' and n.executed_contract_id is null
    returning n.id`
}

type DealIdRaw = { id: number | string }

/**
 * Design 8.3, one transaction. A second call (a second click, a second tab, a retry after a
 * crash) is `already_done` and writes nothing. The steps, after the locks:
 *   1. the talk must be `accepted` (by `acceptedBy` when given) with no executed deal;
 *   2. the player's approved deal must be the deal the talk opened on, and the talk's club season
 *      must still be the running one: else `blocked_stale`, no deal written;
 *   3. the sheet must match its hash and pass `validateSheet`: else `blocked`;
 *   4. the cap check runs again on the locked rows: else `blocked`;
 *   5. the old deal is retired, the new one inserted, the talk linked and set `executed`.
 * Nothing is announced here.
 */
export async function executeAgreedDeal(
  a: { talkId: number; acceptedBy?: AcceptedBy },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<ExecResult> {
  return d.transaction(async (tx) => {
    await tx.execute(execLockSql())
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(a.talkId, true)))[0]
    if (raw === undefined) return { status: 'not_accepted' }
    const row = negotiationFromRow(raw)
    if (row.state === 'executed' || (row.state === 'accepted' && row.executedContractId !== null))
      return { status: 'already_done', contractId: row.executedContractId }
    if (row.state !== 'accepted' || row.acceptedAt === null) return { status: 'not_accepted' }
    if (a.acceptedBy !== undefined && row.acceptedBy !== a.acceptedBy)
      return { status: 'not_accepted' }

    // 2. the deal and the season must be the ones the talk opened on
    const held = await tx.execute<DealIdRaw>(playerApprovedDealLockSql(row.playerId))
    const approvedNow = held[0] === undefined ? null : num(held[0].id)
    const cal = await loadCalendar(tx)
    const place = currentPlace(cal, now)
    const season = place === null ? undefined : cal[place]
    if (
      place === null ||
      season === undefined ||
      approvedNow !== row.baseContractId ||
      season.id !== row.clubSeasonId
    ) {
      await tx.execute(blockSql(row.id, 'blocked_stale', 'the deal or the season changed', now))
      await writeFoAudit(
        tx,
        { playerId: null, name: 'front office' },
        {
          kind: 'fo_blocked',
          target: `talk ${String(row.id)}`,
          summary: `Talk ${String(row.id)} blocked: the deal or the season changed`,
        },
        now,
      )
      return { status: 'blocked_stale' }
    }

    // 3. the sheet
    const sheet = row.sheet
    if (sheet === null || row.sheetHash === null)
      return blocked(tx, row.id, now, { status: 'blocked_range', code: 'no_sheet' })
    if (
      sheet.talkId !== row.id ||
      sheet.version !== row.sheetVersion ||
      sheetHash(row.id, sheet.version, sheet.terms, row.clubSeasonId) !== row.sheetHash
    )
      return blocked(tx, row.id, now, { status: 'blocked_range', code: 'bad_hash' })
    const valid = validateSheet(sheet.terms, row.snapshot)
    if (!valid.ok) return blocked(tx, row.id, now, { status: 'blocked_range', code: valid.code })

    // 4. the cap, on the locked rows
    const deals = await loadCapDeals(tx, cal, true)
    const cap = capCheck({
      deals,
      replaceOwner: capOwnerKey({ playerId: row.playerId, aiName: null }),
      next: sheet.terms,
      currentIndex: place,
      cap: FO_CAP,
    })
    if (!cap.ok)
      return blocked(tx, row.id, now, {
        status: 'blocked_cap',
        season: cap.season,
        payroll: cap.payroll,
        over: cap.over,
      })

    // 5. write
    if (approvedNow !== null) await tx.execute(retireDealSql(approvedNow, now))
    const inserted = (
      await tx.execute<DealIdRaw>(
        insertOfficeDealSql({
          talkId: row.id,
          playerId: row.playerId,
          clubSeasonId: row.clubSeasonId,
          contractType: sheet.terms.contractType,
          capHit: sheet.terms.capHit,
          seasons: sheet.terms.seasons,
          now,
        }),
      )
    )[0]
    if (inserted === undefined) throw new Error('player_contracts insert returned no row')
    const contractId = num(inserted.id)
    const linked = await tx.execute(markExecutedSql(row.id, contractId, now))
    if (linked.length === 0) throw new Error('the talk could not be set to executed') // rolls back
    await writeFoAudit(
      tx,
      { playerId: null, name: 'front office' },
      {
        kind: 'fo_executed',
        target: `talk ${String(row.id)}`,
        summary: `Talk ${String(row.id)} executed: deal ${String(contractId)} for player ${String(row.playerId)}`,
      },
      now,
    )
    return { status: 'executed', contractId }
  })
}

/** Sets the talk `blocked` and returns the given result (the contract rows were not touched). */
async function blocked(
  tx: FoTx,
  talkId: number,
  now: Date,
  result: ExecResult,
): Promise<ExecResult> {
  const reason =
    result.status === 'blocked_cap'
      ? `cap: season ${String(result.season)} over by ${String(result.over)}`
      : result.status === 'blocked_range'
        ? `sheet: ${result.code}`
        : 'blocked'
  await tx.execute(blockSql(talkId, 'blocked', reason, now))
  await writeFoAudit(
    tx,
    { playerId: null, name: 'front office' },
    {
      kind: 'fo_blocked',
      target: `talk ${String(talkId)}`,
      summary: `Talk ${String(talkId)} blocked (${reason})`,
    },
    now,
  )
  return result
}

// ── Undo (design 8.4) ────────────────────────────────────────────────────────

export function dealsByIdSql(ids: readonly number[]): SQL {
  return sql`select c.id, c.status from player_contracts c
    where c.id in (${sql.join(
      ids.map((id) => sql`${id}`),
      sql`, `,
    )})
    order by c.id
    for update of c`
}

export function restoreDealSql(contractId: number, now: Date): SQL {
  return sql`update player_contracts as c
    set status = 'approved', replaced_at = null, approved_at = coalesce(c.approved_at, ${ts(now)})
    where c.id = ${contractId} and c.status = 'replaced'
    returning c.id`
}

export function reverseTalkSql(talkId: number, now: Date): SQL {
  return sql`update front_office_negotiations as n
    set state = 'reversed', ended_reason = 'undone by the operator', updated_at = ${ts(now)}
    where n.id = ${talkId} and n.state = 'executed'
    returning n.id`
}

type DealStatusRaw = { id: number | string; status: string }

/**
 * One transaction: the office deal becomes `replaced` and the deal it replaced (the talk's base
 * deal) becomes `approved` again. The talk is `reversed`; an Accept on the old sheet cannot execute
 * (`reversed` is neither `offered` nor `accepted`). Refused when the talk is not `executed`, when
 * the office deal is no longer the player's approved deal (the operator set another since), or
 * when the base deal cannot come back. A second Undo is `{ ok: true, already: true }`.
 */
export async function undoOfficeDeal(
  a: { talkId: number; actor: FoActor },
  now: Date = new Date(),
  d: FoDb = foDb(),
): Promise<UndoResult> {
  return d.transaction(async (tx) => {
    await tx.execute(execLockSql())
    const raw = (await tx.execute<NegRaw>(negotiationByIdSql(a.talkId, true)))[0]
    if (raw === undefined) return { ok: false, code: 'not_found' }
    const row = negotiationFromRow(raw)
    const newId = row.executedContractId
    if (row.state === 'reversed' && newId !== null)
      return {
        ok: true,
        already: true,
        retiredContractId: newId,
        restoredContractId: row.baseContractId,
      }
    if (row.state !== 'executed' || newId === null) return { ok: false, code: 'not_executed' }

    const ids = row.baseContractId === null ? [newId] : [newId, row.baseContractId]
    const found = await tx.execute<DealStatusRaw>(dealsByIdSql(ids))
    const statusOf = (id: number): string | undefined => found.find((r) => num(r.id) === id)?.status
    if (statusOf(newId) !== 'approved') return { ok: false, code: 'not_current' }
    if (row.baseContractId !== null && statusOf(row.baseContractId) !== 'replaced')
      return { ok: false, code: 'base_unavailable' }

    // retire first: the unique index allows one approved deal per player
    const retired = await tx.execute(retireDealSql(newId, now))
    if (retired.length === 0) throw new Error('the office deal could not be retired')
    if (row.baseContractId !== null) {
      const restored = await tx.execute(restoreDealSql(row.baseContractId, now))
      if (restored.length === 0) throw new Error('the replaced deal could not be restored')
    }
    const reversed = await tx.execute(reverseTalkSql(row.id, now))
    if (reversed.length === 0) throw new Error('the talk could not be set to reversed')
    await writeFoAudit(
      tx,
      a.actor,
      {
        kind: 'fo_undo',
        target: `talk ${String(row.id)}`,
        summary: `Talk ${String(row.id)} undone: deal ${String(newId)} retired, deal ${String(row.baseContractId)} back`,
      },
      now,
    )
    return {
      ok: true,
      already: false,
      retiredContractId: newId,
      restoredContractId: row.baseContractId,
    }
  })
}

// ── Override hook (design 8.4, B3) ───────────────────────────────────────────

/** Every talk of the player that is still going (any origin) becomes `overridden`. */
export function overrideCloseSql(playerId: number, note: string | null, now: Date): SQL {
  const liveList = sql.join(
    FO_LIVE_STATES.map((s: NegotiationState) => sql`${s}`),
    sql`, `,
  )
  return sql`update front_office_negotiations as n
    set state = 'overridden', ended_reason = 'the operator set a deal',
      override_note = coalesce(${note}, n.override_note), updated_at = ${ts(now)}
    where n.player_id = ${playerId} and n.state in (${liveList})
    returning n.id`
}

/**
 * Called INSIDE the existing GM-edit transaction (`saveGmContract`, "Edit and approve"): the
 * player's open talks become `overridden` in the same transaction, so an Accept pressed a moment
 * later finds a state that cannot execute. `note` is the operator's private reason: it is stored
 * in `override_note` and never written to the audit line. Returns the ids it closed.
 */
export async function overrideCloseTalk(
  tx: FoTx,
  playerId: number,
  opts: { note?: string | null; now?: Date; actor?: FoActor } = {},
): Promise<number[]> {
  const now = opts.now ?? new Date()
  const note =
    opts.note === undefined || opts.note === null || opts.note.trim() === ''
      ? null
      : opts.note.trim().slice(0, 2000)
  const rows = await tx.execute<DealIdRaw>(overrideCloseSql(playerId, note, now))
  const ids = rows.map((r) => num(r.id)).sort((x, y) => x - y)
  for (const id of ids) {
    await writeFoAudit(
      tx,
      opts.actor ?? { playerId: null, name: 'admin' },
      {
        kind: 'fo_override',
        target: `talk ${String(id)}`,
        summary: `Talk ${String(id)} closed: the operator set a deal`,
      },
      now,
    )
  }
  return ids
}
