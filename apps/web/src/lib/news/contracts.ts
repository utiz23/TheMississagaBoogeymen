// Pretend contracts on the news fact sheets (task contracts-b, contracts v2). Pure: the loader
// passes the approved deals (`listApprovedContracts`: members and AI players, never the GM's
// reason, explanation or note) and the season clock at the sheet's last game.
//
// What goes on a sheet:
// - per member line `contract`: the deal as the contract pages show it (type, cap hit, club
//   seasons, seasons left, contract year / free agent) and the member's place on the payroll.
// - the pay-versus-play story (operator 2026-11-29: "if a high paid player has a bad game that
//   contrast is brought up"): `pay` (top / mid / low pay) and `contrast` (top pay with a quiet
//   night, top pay with a big night, low pay with a big night). Words only; the numbers a writer
//   quotes are the line's own stats and the deal's.
// - `perPoint`: the cap hit per point of this game (the site's own "$ per point" text).
// - the AI goalie's deal on its line (no tier, no contrast: never a teammate's pay).
// - sheet level `contractNews`: signings since the club's previous game, and on the first night
//   of a new title the deals that ran down (free agents).
//
// Rules: a guest has no deal (the deals come from the member-only read); a member without an
// approved deal has none; an AI skater has no line (never in a game's player rows).
import {
  FRONT_OFFICE_MIN_SIGNINGS,
  PAY_MIN_PAYROLL,
  PAY_TOP_COUNT,
  emptyContractNews,
  nightKey,
  type ContractStatusWord,
  type DealKind,
  type NewsContractNews,
  type NewsDealLine,
  type NewsGameFacts,
  type NewsPlayerContract,
  type NewsPlayerLine,
  type PayContrast,
  type PayTier,
} from '@eanhl/db/news'
import type { PublicContractRow } from '@eanhl/db/queries'
import { formatPerPoint } from '../contracts/format.ts'
import {
  firstSeasonOfTitle,
  lastSeasonIndex,
  seasonIndexById,
  titleOrderAt,
  type SeasonCalendar,
} from '../contracts/seasons.ts'
import { contractView, type ContractView, type SeasonClock } from '../contracts/view.ts'

/** A deal and the page view of it (names, texts, seasons left) at the sheet's clock. */
export interface Deal {
  row: PublicContractRow
  view: ContractView
}

/** Goalie nights: a rough night is under this save % on at least `GOALIE_MIN_SHOTS` shots. */
export const GOALIE_ROUGH_PCT = 85
export const GOALIE_ROUGH_MIN_SHOTS = 10
/** A big goalie night: at least this save % on at least `GOALIE_BIG_MIN_SHOTS` shots (the AI steal rule). */
export const GOALIE_BIG_PCT = 92
export const GOALIE_BIG_MIN_SHOTS = 15
/** A skater's big night without a verdict from his norm: this many points. */
export const BIG_NIGHT_POINTS = 3
/** Signings older than this before the sheet's last game are no news when the club has no earlier game. */
export const SIGNING_MAX_AGE_MS = 7 * 86_400_000

export interface DealBook {
  deals: Deal[]
  /** Deals of members (`playerId`), by player id. */
  byPlayer: Map<number, Deal>
  /** Live (not free agent) deals of members, AI players left out, biggest cap hit first. */
  payroll: Deal[]
  /** The cap hit under which a deal is "low pay" (the median); null below `PAY_MIN_PAYROLL`. */
  median: number | null
}

const isMemberLive = (d: Deal): boolean =>
  !d.view.isAi && d.view.playerId !== null && d.view.state !== 'free-agent'

export function buildDealBook(rows: readonly PublicContractRow[], clock: SeasonClock): DealBook {
  const deals = rows.map((row) => ({ row, view: contractView(row, clock) }))
  const payroll = deals
    .filter(isMemberLive)
    .sort((a, b) => b.view.capHit - a.view.capHit || a.view.gamertag.localeCompare(b.view.gamertag))
  const byPlayer = new Map<number, Deal>()
  for (const d of deals) if (d.view.playerId !== null) byPlayer.set(d.view.playerId, d)
  const median =
    payroll.length >= PAY_MIN_PAYROLL
      ? (payroll[Math.floor(payroll.length / 2)]?.view.capHit ?? null)
      : null
  return { deals, byPlayer, payroll, median }
}

const statusOf = (d: Deal): ContractStatusWord =>
  d.view.state === 'free-agent'
    ? 'free agent'
    : d.view.state === 'contract-year'
      ? 'contract year'
      : 'signed'

/** The member's place on the payroll: rank (ties share the better rank), tier. All null without a tier. */
export function payPlace(
  book: DealBook,
  deal: Deal,
): { payRank: number | null; payrollSize: number | null; pay: PayTier | null } {
  const none = { payRank: null, payrollSize: null, pay: null }
  if (book.median === null || !isMemberLive(deal)) return none
  const cap = deal.view.capHit
  const rank = 1 + book.payroll.filter((d) => d.view.capHit > cap).length
  const pay: PayTier = rank <= PAY_TOP_COUNT ? 'top pay' : cap < book.median ? 'low pay' : 'mid pay'
  return { payRank: rank, payrollSize: book.payroll.length, pay }
}

/** A skater's night against his own norm: `quiet` (under it, or no points when he usually scores), `big`, or null. */
function skaterNight(p: NewsPlayerLine): 'quiet' | 'big' | null {
  const n = p.norm
  if (n?.labels.points === 'quiet for him') return 'quiet'
  if (n !== null && p.points === 0 && n.perGame.points >= 1) return 'quiet'
  if (n?.labels.points === 'big for him' || n?.labels.goals === 'big for him') return 'big'
  if (p.points >= BIG_NIGHT_POINTS) return 'big'
  return null
}

function goalieNight(p: NewsPlayerLine): 'quiet' | 'big' | null {
  if (p.savePct === null || p.saves === null || p.goalsAgainst === null) return null
  const faced = p.saves + p.goalsAgainst
  if (p.savePct < GOALIE_ROUGH_PCT && faced >= GOALIE_ROUGH_MIN_SHOTS) return 'quiet'
  if (p.savePct >= GOALIE_BIG_PCT && faced >= GOALIE_BIG_MIN_SHOTS) return 'big'
  return null
}

/** Pay against play in one game; null for a game that ended early, a free agent, or no tier. */
export function payContrast(
  pay: PayTier | null,
  p: NewsPlayerLine,
  game: NewsGameFacts,
): PayContrast | null {
  if (pay === null || pay === 'mid pay' || game.endedEarly) return null
  const night = p.isGoalie ? goalieNight(p) : skaterNight(p)
  if (night === null) return null
  if (pay === 'top pay') return night === 'quiet' ? 'top pay, quiet night' : 'top pay, big night'
  return night === 'big' ? 'low pay, big night' : null
}

/** One deal as a sheet line. `contrast` and `perPoint` are the game-specific parts. */
export function toSheetContract(
  book: DealBook,
  deal: Deal,
  extra: { contrast: PayContrast | null; perPoint: string | null },
  withPlace = true,
): NewsPlayerContract {
  const v = deal.view
  const place = withPlace ? payPlace(book, deal) : { payRank: null, payrollSize: null, pay: null }
  return {
    type: v.contractType,
    typeText: v.typeDetail,
    capHit: v.capHit,
    capText: v.capText,
    seasons: v.lengthYears,
    termText: v.termText,
    seasonsLeft: v.yearsLeft,
    status: statusOf(deal),
    ...place,
    contrast: extra.contrast,
    perPoint: extra.perPoint,
    approvedNight: nightKey(deal.row.approvedAt ?? new Date(0)),
  }
}

/**
 * Every game's member lines with their `contract`, and the AI goalie's deal. A member without a
 * deal keeps `null`. A free agent's line shows the ended deal with status `free agent` and no
 * pay tier or contrast.
 */
export function applyContracts(games: readonly NewsGameFacts[], book: DealBook): NewsGameFacts[] {
  return games.map((game) => {
    const players = game.players.map((p): NewsPlayerLine => {
      const deal = book.byPlayer.get(p.playerId)
      if (deal === undefined || deal.view.isAi) return { ...p, contract: null }
      const place = payPlace(book, deal)
      const live = deal.view.state !== 'free-agent'
      const perPoint =
        live && !p.isGoalie && !game.endedEarly ? formatPerPoint(deal.view.capHit, p.points) : null
      return {
        ...p,
        contract: toSheetContract(book, deal, {
          contrast: payContrast(place.pay, p, game),
          perPoint,
        }),
      }
    })
    const ai = game.aiGoalie
    if (ai === null) return { ...game, players }
    const aiDeal = book.deals.find(
      (d) => d.view.isAi && d.row.aiGoalieSide !== null && sameName(d.view.gamertag, ai.name),
    )
    return {
      ...game,
      players,
      aiGoalie: {
        ...ai,
        contract:
          aiDeal === undefined
            ? null
            : toSheetContract(book, aiDeal, { contrast: null, perPoint: null }, false),
      },
    }
  })
}

const sameName = (a: string, b: string) =>
  a.replace(/\s+/g, ' ').trim().toLowerCase() === b.replace(/\s+/g, ' ').trim().toLowerCase()

function kindOf(d: Deal): DealKind {
  if (!d.view.isAi) return 'member'
  return d.row.aiGoalieSide !== null ? 'ai goalie' : 'call-up'
}

function dealLine(d: Deal, name: string): NewsDealLine {
  return {
    name,
    kind: kindOf(d),
    typeText: d.view.typeDetail,
    capText: d.view.capText,
    seasons: d.view.lengthYears,
    termText: d.view.termText,
    status: statusOf(d),
  }
}

/** The index of the season a deal was signed in (the first season of its title as a fallback). */
function signedIndexOf(row: PublicContractRow, cal: SeasonCalendar): number {
  const byId = seasonIndexById(cal, row.signedSeasonId)
  if (byId !== null) return byId
  return (row.signedTitleOrder === null ? null : firstSeasonOfTitle(cal, row.signedTitleOrder)) ?? 0
}

export interface ContractNewsInput {
  book: DealBook
  clock: SeasonClock
  /** A name the sheet may write for a member (people, else a member not at press level "out"); null = never name. */
  nameOf: (playerId: number) => string | null
  /** When the sheet's last game ended. */
  lastPlayedAt: Date
  /** When the club's latest counted game before the sheet's first game ended; null when none. */
  previousPlayedAt: Date | null
  /** The sheet is the title's first night (no earlier game of this title on another night). */
  titleFirstNight: boolean
  /** Release order of the title the sheet's games belong to. */
  titleOrder: number | null
}

function nameFor(d: Deal, nameOf: (playerId: number) => string | null): string | null {
  if (d.view.isAi) return d.view.gamertag === '' ? null : d.view.gamertag
  return d.view.playerId === null ? null : nameOf(d.view.playerId)
}

/**
 * Deal news (operator D9 a / D8 b): `signings` = deals approved after the club's previous game and
 * up to the sheet's last game (no earlier game: within a week); 4 or more at once are one
 * "front office" item. `ranDown` = on the title's first night, the members whose deals ended
 * before this title began.
 */
export function buildContractNews(input: ContractNewsInput): NewsContractNews {
  const since =
    input.previousPlayedAt ?? new Date(input.lastPlayedAt.getTime() - SIGNING_MAX_AGE_MS)
  const signings: NewsDealLine[] = []
  for (const d of [...input.book.deals].sort((a, b) => b.view.capHit - a.view.capHit)) {
    const at = d.row.approvedAt
    if (at === null || at <= since || at > input.lastPlayedAt) continue
    const name = nameFor(d, input.nameOf)
    if (name !== null) signings.push(dealLine(d, name))
  }
  const ranDown: NewsDealLine[] = []
  if (input.titleFirstNight && input.titleOrder !== null) {
    const cal = input.clock.calendar
    for (const d of input.book.deals) {
      if (d.view.isAi || d.view.state !== 'free-agent') continue
      const endsIn = titleOrderAt(
        cal,
        lastSeasonIndex(d.row.lengthYears, signedIndexOf(d.row, cal)),
      )
      if (endsIn === null || endsIn >= input.titleOrder) continue
      const name = nameFor(d, input.nameOf)
      if (name !== null) ranDown.push(dealLine(d, name))
    }
  }
  if (signings.length === 0 && ranDown.length === 0) return emptyContractNews()
  return {
    signings,
    frontOffice: signings.length >= FRONT_OFFICE_MIN_SIGNINGS,
    ranDown,
  }
}
