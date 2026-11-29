import { formatCapHit, type ContractTypeId } from './format.ts'
import { ELC_MAX_CAP_HIT, MAX_CAP_HIT, MAX_SEASONS, MIN_CAP_HIT } from './size.ts'

/**
 * Limits the admin form enforces (the table's checks are the backstop): the NHL cap rules of
 * 2026-27 (league minimum $850K, maximum cap hit $20.8M, entry-level deals up to $1M) and terms
 * of 1 to 7 club seasons. A final-year entry-level deal may run longer, up to 20 seasons.
 */
export { MAX_CAP_HIT, MIN_CAP_HIT }
export const MIN_YEARS = 1
export const MAX_YEARS = MAX_SEASONS
export const MAX_ENTRY_YEARS = 20
export const NOTE_MAX = 300

export const CONTRACT_TYPE_IDS: readonly ContractTypeId[] = ['entry-level', 'two-way', 'one-way']

export interface DealFields {
  contractType: ContractTypeId
  capHit: number
  lengthYears: number
}

export type ParseResult<T> = { ok: true; value: T } | { ok: false; message: string }

/**
 * A cap hit as the GM may type it: 850000, 850,000, $850,000, 850K, 1.2M. Whole dollars only;
 * null when it is not a number or not a whole dollar amount.
 */
export function parseCapHit(raw: string): number | null {
  const m = /^\$?\s*(\d[\d,]*(?:\.\d+)?)\s*([km])?$/i.exec(raw.trim())
  if (m === null) return null
  const digits = (m[1] ?? '').replace(/,/g, '')
  const unit = (m[2] ?? '').toLowerCase()
  const n = Number(digits) * (unit === 'k' ? 1000 : unit === 'm' ? 1_000_000 : 1)
  if (!Number.isFinite(n)) return null
  const rounded = Math.round(n * 100) / 100
  return Number.isInteger(rounded) ? rounded : null
}

const str = (v: FormDataEntryValue | null): string | null => (typeof v === 'string' ? v : null)

/** The player id field of an admin form. */
export function parsePlayerId(form: FormData): number | null {
  const v = str(form.get('playerId'))
  if (v === null || !/^\d{1,9}$/.test(v)) return null
  const n = Number(v)
  return n > 0 ? n : null
}

/** The type, years and cap hit fields ("Edit and approve", and the deal the GM saw on "Approve"). */
export function parseDealFields(form: FormData): ParseResult<DealFields> {
  const type = CONTRACT_TYPE_IDS.find((t) => t === str(form.get('contractType')))
  if (type === undefined) return { ok: false, message: 'Pick a contract type.' }
  const yearsRaw = str(form.get('lengthYears'))
  const years = yearsRaw !== null && /^\d{1,2}$/.test(yearsRaw.trim()) ? Number(yearsRaw) : NaN
  const maxYears = type === 'entry-level' ? MAX_ENTRY_YEARS : MAX_YEARS
  if (!Number.isInteger(years) || years < MIN_YEARS || years > maxYears) {
    return {
      ok: false,
      message: `Seasons must be a whole number from ${String(MIN_YEARS)} to ${String(maxYears)}.`,
    }
  }
  const cap = parseCapHit(str(form.get('capHit')) ?? '')
  if (cap === null || cap < MIN_CAP_HIT || cap > MAX_CAP_HIT) {
    return {
      ok: false,
      message: `Cap hit must be whole dollars from ${formatCapHit(MIN_CAP_HIT)} (league minimum) to ${formatCapHit(MAX_CAP_HIT)} (the maximum).`,
    }
  }
  if (type === 'entry-level' && cap > ELC_MAX_CAP_HIT) {
    return {
      ok: false,
      message: `An entry-level deal is up to ${formatCapHit(ELC_MAX_CAP_HIT)}.`,
    }
  }
  return { ok: true, value: { contractType: type, capHit: cap, lengthYears: years } }
}

/** The GM's private note: trimmed, empty = none, at most 300 characters. */
export function parseNote(form: FormData): ParseResult<string | null> {
  const raw = (str(form.get('gmNote')) ?? '').trim()
  if (raw === '') return { ok: true, value: null }
  if (raw.length > NOTE_MAX) {
    return { ok: false, message: `The note is at most ${String(NOTE_MAX)} characters.` }
  }
  return { ok: true, value: raw }
}

/** A calendar date as the admin form sends it (YYYY-MM-DD), read as UTC midnight. Null when invalid. */
export function parseDateOnly(raw: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim())
  if (m === null) return null
  const d = new Date(`${raw.trim()}T00:00:00Z`)
  if (Number.isNaN(d.getTime())) return null
  // Reject 2026-02-31 style dates that roll over.
  return d.toISOString().slice(0, 10) === raw.trim() ? d : null
}

function parseId(form: FormData, field: string): number | null {
  const v = str(form.get(field))
  if (v === null || !/^\d{1,9}$/.test(v)) return null
  const n = Number(v)
  return n > 0 ? n : null
}

/** The season id and the date of the "set end" form. An empty date clears the end (`date: null`). */
export function parseSeasonEnd(
  form: FormData,
): ParseResult<{ seasonId: number; endsAt: Date | null }> {
  const seasonId = parseId(form, 'seasonId')
  if (seasonId === null) return { ok: false, message: 'Missing season.' }
  const raw = (str(form.get('date')) ?? '').trim()
  if (raw === '') return { ok: true, value: { seasonId, endsAt: null } }
  const date = parseDateOnly(raw)
  if (date === null) return { ok: false, message: 'Type the date as YYYY-MM-DD.' }
  return { ok: true, value: { seasonId, endsAt: date } }
}

/** The title id and the start date of the "start next season" form. */
export function parseSeasonStart(
  form: FormData,
): ParseResult<{ gameTitleId: number; startsAt: Date }> {
  const gameTitleId = parseId(form, 'gameTitleId')
  if (gameTitleId === null) return { ok: false, message: 'Missing game title.' }
  const date = parseDateOnly(str(form.get('date')) ?? '')
  if (date === null) return { ok: false, message: 'Type the start date as YYYY-MM-DD.' }
  return { ok: true, value: { gameTitleId, startsAt: date } }
}
