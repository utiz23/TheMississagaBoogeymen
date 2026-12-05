import type { AiRosterRow } from '@eanhl/db/queries'
import { formatCapHit, termShort, typeDetail } from '../contracts/format.ts'
import { contractView, type SeasonClock } from '../contracts/view.ts'
import {
  AIP1_ENTRIES,
  aip1ForName,
  type Aip1Confidence,
  type Aip1Entry,
  type Aip1Side,
} from './aip1.ts'

/**
 * The AI fill-in page (`/roster/ai`) as plain data. Pure: rows from `listAiRoster` (database
 * numbers only), the season clock, and the engine table AIP1. No link data on purpose: an AI
 * player is not a team member, so the page never links to a player page.
 */

export const FARM_CLUB_LINE = "The Oregon Outlaws are the Boogeymen's farm club."
export const NOT_READ_YET = 'Not read yet'
export const AI_GOALIE_ROLE = 'AI goalie'
export const AI_CALL_UP_ROLE = 'Oregon Outlaws call-up'

/** The pretend deal as the page prints it. */
export interface AiDealView {
  /** "2-way deal", "Entry-level (2-way)". */
  typeText: string
  /** "$850K". */
  capText: string
  /** "1 season". */
  termText: string
  /** "contract year", "3 seasons left", "free agent"; null when the season clock is missing. */
  leftText: string | null
}

/** What the engine read from video for one surname. */
export interface AiEngineView {
  position: string
  /** How sure the engine is of the position. */
  confidence: Aip1Confidence
  /** "#4", or "Not readable" when the engine saw the player but not the number. */
  numberText: string
  /** The engine's remark on the number, or a note that the site number is different. */
  numberNote: string | null
  /** "NHL 26". */
  title: string
  side: Aip1Side
}

export interface AiFillInView {
  key: string
  name: string
  /** The number the site has (profile or deal); null when it has none. */
  jerseyNumber: number | null
  kind: 'goalie' | 'skater'
  /** "AI goalie" or "Oregon Outlaws call-up". */
  roleText: string
  /** "home set" / "away set": from the site, else from the engine; null when nobody knows. */
  sideText: string | null
  /** The position the GM gave on the deal (LD, RD, RW), when there is one. */
  gmPosition: string | null
  /** "GM says LD": shown when the engine has no position, or a different one. Else null. */
  positionNote: string | null
  /** "15", or "—" when the site has no total. */
  gamesText: string
  /** Why there is no total ("not tracked", "none recorded"); null when there is one. */
  gamesNote: string | null
  deal: AiDealView | null
  /** Null = the engine has not read this player yet. */
  engine: AiEngineView | null
}

/** An AI player the engine saw on video who has no deal on the site. */
export interface AiVideoOnlyView {
  key: string
  /** "Keith". */
  name: string
  engine: AiEngineView
}

export interface AiRosterView {
  goalies: AiFillInView[]
  skaters: AiFillInView[]
  /** Engine rows that matched nobody on the site's list. */
  videoOnly: AiVideoOnlyView[]
}

const sideWords = (side: Aip1Side): string => `${side} set`

/** "KEITH" as a name: "Keith". */
function titleCase(surname: string): string {
  const lower = surname.toLowerCase()
  return lower.charAt(0).toUpperCase() + lower.slice(1)
}

export function engineView(entry: Aip1Entry, siteNumber: number | null = null): AiEngineView {
  // The engine's remark comes first. With none, say so when the site holds a different number.
  const differs = entry.number !== null && siteNumber !== null && entry.number !== siteNumber
  const numberNote =
    entry.number === null
      ? null
      : (entry.numberNote ?? (differs ? `the site has #${String(siteNumber)}` : null))
  return {
    position: entry.position,
    confidence: entry.confidence,
    numberText: entry.number === null ? 'Not readable' : `#${String(entry.number)}`,
    numberNote,
    title: entry.title,
    side: entry.side,
  }
}

function dealView(row: AiRosterRow, clock: SeasonClock | null): AiDealView | null {
  const deal = row.deal
  if (deal === null) return null
  if (clock === null) {
    return {
      typeText: typeDetail(deal.contractType),
      capText: formatCapHit(deal.capHit),
      termText: termShort(deal.lengthYears),
      leftText: null,
    }
  }
  const v = contractView(deal, clock)
  return { typeText: v.typeDetail, capText: v.capText, termText: v.termText, leftText: v.leftText }
}

function gamesOf(row: AiRosterRow): { gamesText: string; gamesNote: string | null } {
  if (row.gamesPlayed !== null) return { gamesText: String(row.gamesPlayed), gamesNote: null }
  // No players row: the site keeps no game lines for this AI skater.
  return { gamesText: '—', gamesNote: row.playerId === null ? 'not tracked' : 'none recorded' }
}

function fillInView(
  row: AiRosterRow,
  index: number,
  clock: SeasonClock | null,
  entry: Aip1Entry | null,
): AiFillInView {
  const kind = row.goalieSide !== null ? 'goalie' : 'skater'
  const siteSide = row.goalieSide ?? row.deal?.aiSide ?? null
  const side = siteSide ?? entry?.side ?? null
  const gmPosition = kind === 'goalie' ? null : (row.deal?.aiPosition ?? null)
  return {
    key: row.playerId !== null ? `p${String(row.playerId)}` : `a${String(index)}-${row.name}`,
    name: row.name,
    jerseyNumber: row.jerseyNumber,
    kind,
    roleText: kind === 'goalie' ? AI_GOALIE_ROLE : AI_CALL_UP_ROLE,
    sideText: side === null ? null : sideWords(side),
    gmPosition,
    positionNote:
      gmPosition !== null && gmPosition !== entry?.position ? `GM says ${gmPosition}` : null,
    ...gamesOf(row),
    deal: dealView(row, clock),
    engine: entry === null ? null : engineView(entry, row.jerseyNumber),
  }
}

/**
 * The page's three lists. Rows keep the order of the query (goalies first, then A-Z). An engine
 * row is tied to a site player by surname, without case; an engine row that matches nobody goes
 * to `videoOnly`, in the engine's order.
 */
export function buildAiRosterView(
  rows: readonly AiRosterRow[],
  clock: SeasonClock | null,
  entries: readonly Aip1Entry[] = AIP1_ENTRIES,
): AiRosterView {
  const used = new Set<Aip1Entry>()
  const views = rows.map((row, i) => {
    const entry = aip1ForName(row.name, entries)
    if (entry !== null) used.add(entry)
    return fillInView(row, i, clock, entry)
  })
  return {
    goalies: views.filter((v) => v.kind === 'goalie'),
    skaters: views.filter((v) => v.kind === 'skater'),
    videoOnly: entries
      .filter((e) => !used.has(e))
      .map((e) => ({
        key: `v-${e.surname.toLowerCase()}`,
        name: titleCase(e.surname),
        engine: engineView(e),
      })),
  }
}
