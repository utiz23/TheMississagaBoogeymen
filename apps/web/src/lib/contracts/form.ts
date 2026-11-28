import type { ContractTypeId } from './format.ts'

/** Limits the admin form enforces (the table's checks are the backstop). */
export const MIN_CAP_HIT = 100_000
export const MAX_CAP_HIT = 20_000_000
export const MIN_YEARS = 1
export const MAX_YEARS = 8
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
  if (!Number.isInteger(years) || years < MIN_YEARS || years > MAX_YEARS) {
    return {
      ok: false,
      message: `Years must be a whole number from ${String(MIN_YEARS)} to ${String(MAX_YEARS)}.`,
    }
  }
  const cap = parseCapHit(str(form.get('capHit')) ?? '')
  if (cap === null || cap < MIN_CAP_HIT || cap > MAX_CAP_HIT) {
    return { ok: false, message: 'Cap hit must be whole dollars from $100,000 to $20,000,000.' }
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
