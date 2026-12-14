/**
 * Opponent club metadata ingestion.
 *
 * After matches are ingested, any opponent club IDs that don't have a row in
 * opponent_clubs are fetched from EA clubs/info and stored. This enables
 * opponent logo display on match-facing UI surfaces.
 *
 * We never fetch info for our own club (Boogeymen ID comes from GameTitle.eaClubId).
 * Boogeymen branding is local/manual — EA crest data is for opponents only.
 */

import { db, matches, opponentClubs, type GameTitle } from '@eanhl/db'
import { eq, inArray } from 'drizzle-orm'
import { fetchClubInfo, throttle } from '@eanhl/ea-client'
import type { EaPlatform } from '@eanhl/ea-client'

/**
 * In-memory backoff for clubs/info. EA answers 500 for some opponent clubs on
 * every pass. After `maxFailures` failed attempts in a row, a club is not asked
 * again until `windowMs` after its last failure. One attempt is then allowed; if
 * it fails, the club is blocked for another window. A success clears the club.
 * State is lost on restart (the club is asked again once). Match ingest does
 * not use this.
 */
export class OpponentInfoBackoff {
  private readonly state = new Map<string, { failures: number; blockedUntil: number }>()

  constructor(
    private readonly now: () => number = Date.now,
    private readonly maxFailures = 4,
    private readonly windowMs = 24 * 60 * 60 * 1000,
  ) {}

  /** True when the club must not be asked now. */
  isSkipped(key: string): boolean {
    const entry = this.state.get(key)
    return entry !== undefined && this.now() < entry.blockedUntil
  }

  /** Record a failed attempt. Returns true when this failure starts a skip window. */
  recordFailure(key: string): boolean {
    const entry = this.state.get(key) ?? { failures: 0, blockedUntil: 0 }
    entry.failures++
    const starts = entry.failures >= this.maxFailures
    if (starts) entry.blockedUntil = this.now() + this.windowMs
    this.state.set(key, entry)
    return starts
  }

  recordSuccess(key: string): void {
    this.state.delete(key)
  }
}

const opponentInfoBackoff = new OpponentInfoBackoff()

export async function fetchAndStoreOpponentClubs(title: GameTitle): Promise<void> {
  // Collect all distinct opponent club IDs seen for this game title
  const seenRows = await db
    .selectDistinct({ eaClubId: matches.opponentClubId })
    .from(matches)
    .where(eq(matches.gameTitleId, title.id))

  if (seenRows.length === 0) return

  const seenIds = seenRows.map((r) => r.eaClubId)

  // Find which ones we already have metadata for.
  // Any row in opponent_clubs was fetched — null useBaseAsset means EA returned
  // no customKit, which is a valid terminal state (not a reason to re-fetch).
  const knownRows = await db
    .select({ eaClubId: opponentClubs.eaClubId })
    .from(opponentClubs)
    .where(inArray(opponentClubs.eaClubId, seenIds))

  const completeIds = new Set(knownRows.map((r) => r.eaClubId))
  const missingIds = seenIds.filter((id) => !completeIds.has(id))

  if (missingIds.length === 0) {
    console.log(`[opponents] All opponent clubs already known for ${title.slug}`)
    return
  }

  // Clubs whose clubs/info keeps failing are not asked again for 24 h (no log line per pass).
  const backoffKey = (eaClubId: string) => `${title.slug}:${eaClubId}`
  const unknownIds = missingIds.filter((id) => !opponentInfoBackoff.isSkipped(backoffKey(id)))
  if (unknownIds.length === 0) return

  const now = new Date()
  let upserted = 0

  const noteFailure = (eaClubId: string): void => {
    if (opponentInfoBackoff.recordFailure(backoffKey(eaClubId))) {
      console.warn(
        `[opponents] skipping clubs/info for ${eaClubId} (${title.slug}) for 24 h after repeated failures`,
      )
    }
  }

  // EA clubs/info only accepts one club ID per request — fetch one at a time.
  for (const eaClubId of unknownIds) {
    await throttle()

    let response: Awaited<ReturnType<typeof fetchClubInfo>>
    try {
      response = await fetchClubInfo({
        platform: title.eaPlatform as EaPlatform,
        clubId: eaClubId,
        baseUrl: title.apiBaseUrl,
      })
    } catch (err) {
      console.warn(`[opponents] clubs/info fetch failed for ${eaClubId} (${title.slug}):`, err)
      noteFailure(eaClubId)
      continue
    }

    const clubData = response[eaClubId]
    if (!clubData) {
      console.warn(`[opponents] No club info returned for ${eaClubId} (${title.slug})`)
      noteFailure(eaClubId)
      continue
    }
    const name = typeof clubData.name === 'string' ? clubData.name : eaClubId
    const crestAssetId = clubData.customKit?.crestAssetId ?? null
    const useBaseAsset = clubData.customKit?.useBaseAsset ?? null

    await db
      .insert(opponentClubs)
      .values({ eaClubId, name, crestAssetId, useBaseAsset, fetchedAt: now })
      .onConflictDoUpdate({
        target: opponentClubs.eaClubId,
        set: { name, crestAssetId, useBaseAsset, fetchedAt: now },
      })
    opponentInfoBackoff.recordSuccess(backoffKey(eaClubId))
    upserted++
  }

  console.log(
    `[opponents] ${title.slug}: fetched info for ${String(upserted)}/${String(unknownIds.length)} new opponent clubs`,
  )
}
