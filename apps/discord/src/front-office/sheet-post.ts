import { capCheck, type DealTerms, type Sheet } from '@eanhl/db/front-office'
import type { BotMessage } from '../bot-rest.ts'
import { formatUsdShort } from './checks.ts'
import { acceptId, notYetId, pickId } from './gateway.ts'
import type { CapSheetView } from './web.ts'

/**
 * The term sheet post and Dot's cap check (plan task F9). Code-made text and buttons only: no model
 * writes any of it, and nothing here reads private state.
 *
 * The cap check runs on the cap sheet of the web app (the payroll of every approved deal) and the
 * pure `capCheck` of the front office rules. It runs when a term sheet is made and again, on the
 * locked rows, inside the execution transaction (design 8.2).
 */

/** Emphasis characters that would change how a checked line looks in Discord (names with underscores). */
export function lineText(text: string): string {
  return text.replace(/[\\*_~`|>]/g, '\\$&')
}

/** A plain bot message: no mention of anybody. */
export function plainMessage(text: string): BotMessage {
  return { content: lineText(text), allowed_mentions: { parse: [] } }
}

const BUTTON = 2
const ROW = 1
const SECONDARY = 2
const SUCCESS = 3

/** The term sheet: the fixed text and the two buttons (Accept, Not yet). */
export function sheetMessage(sheet: Sheet, hash: string): BotMessage {
  return {
    content: sheet.text,
    allowed_mentions: { parse: [] },
    components: [
      {
        type: ROW,
        components: [
          {
            type: BUTTON,
            style: SUCCESS,
            label: 'Accept',
            custom_id: acceptId(sheet.talkId, sheet.version, hash.slice(0, 8)),
          },
          {
            type: BUTTON,
            style: SECONDARY,
            label: 'Not yet',
            custom_id: notYetId(sheet.talkId, sheet.version),
          },
        ],
      },
    ],
  }
}

const PRIMARY = 1

const seasonsText = (n: number): string => `${String(n)} ${n === 1 ? 'season' : 'seasons'}`

/**
 * The code-made options block of an offer post (talk v2): the two deals, one per line, in code
 * words. No model writes it, so every amount and term in it is exactly the code's.
 */
export function optionsText(options: readonly DealTerms[]): string {
  return [
    'Your deals:',
    ...options.map(
      (o, i) =>
        `${String(i + 1)}. ${o.contractType}, ${formatUsdShort(o.capHit)} a season, ${seasonsText(o.seasons)}`,
    ),
  ].join('\n')
}

/**
 * An offer post: Ray's line, the options block and one "Take N seasons" button per option. `seq` is
 * which options post of the talk this is (the first is 1); a button of an older post is stale.
 */
export function optionsMessage(
  line: string,
  options: readonly DealTerms[],
  talkId: number,
  seq: number,
): BotMessage {
  return {
    content: `${lineText(line)}\n\n${optionsText(options)}`,
    allowed_mentions: { parse: [] },
    components: [
      {
        type: ROW,
        components: options.map((o, i) => ({
          type: BUTTON,
          style: i === 0 ? PRIMARY : SECONDARY,
          label: `Take ${seasonsText(o.seasons)}`,
          custom_id: pickId(talkId, seq, o.seasons),
        })),
      },
    ],
  }
}

/** The labels of the first and last season of a sheet, from the cap sheet (design 5.5). */
export function sheetLabels(
  cap: CapSheetView,
  seasons: number,
  fallbackStart: string,
): { start: string; end: string } {
  const start = cap.currentLabel === '' ? fallbackStart : cap.currentLabel
  const named = cap.payrollBySeason.find((s) => s.k === seasons - 1)?.label
  const end = named ?? (seasons <= 1 ? start : `${String(seasons - 1)} seasons after ${start}`)
  return { start, end }
}

export type CapOutcome =
  | {
      ok: true
      /** Payroll of this season with the new deal. */
      payroll: number
      cap: number
    }
  | {
      ok: false
      /** The payroll the deal would cause in the first season that is over, and how far over. */
      payroll: number
      cap: number
      over: number
      seasonLabel: string | null
    }

/**
 * Dot's check of one deal for one player against the cap sheet. The replaced owner is the player's
 * own deal on the sheet (its owner key is read from the sheet, not built). A bad number throws
 * `RangeError` in the rules; this returns `null` then (the caller treats it as unavailable).
 */
export function runCapCheck(
  cap: CapSheetView,
  playerId: number,
  next: DealTerms,
): CapOutcome | null {
  const own = cap.deals.find((d) => d.playerId === playerId)
  try {
    const r = capCheck({
      deals: cap.deals.map((d) => ({
        ownerKey: d.ownerKey,
        capHit: d.capHit,
        lengthYears: d.lengthYears,
        signedIndex: d.signedIndex,
      })),
      replaceOwner: own?.ownerKey ?? `p${String(playerId)}`,
      next,
      currentIndex: cap.currentIndex,
      cap: cap.cap,
    })
    if (r.ok) return { ok: true, payroll: r.payrollBySeason[0] ?? cap.payroll, cap: cap.cap }
    const k = r.season - cap.currentIndex
    return {
      ok: false,
      payroll: r.payroll,
      cap: cap.cap,
      over: r.over,
      seasonLabel: cap.payrollBySeason.find((s) => s.k === k)?.label ?? null,
    }
  } catch {
    return null
  }
}
