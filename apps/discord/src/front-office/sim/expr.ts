import { roundCapNearest } from '@eanhl/db/front-office'
import type { Cmp, NumExpr } from './cases.ts'
import type { SimWorld } from './world.ts'

/**
 * Numbers in a case. A case file must not hard-code the fair deal (the seed moves it), so a number
 * is either a plain number or an expression over what the world knows:
 *
 *   `fair` `lo` `hi` `ceil` `open` `offer` `standing` `old` `payroll` `cap` `space` `sheet` `deal`
 *   `ceil@5` (the ceiling for a 5-season term), then an optional `*1.1` (rounded to the $25,000
 *   step) or `+25000` / `-25000` (exact dollars). `abs:850000` is the plain number.
 *
 * The private values (`fair`, `ceil` ...) are the ORACLE's view: the simulator knows them, the
 * model and the player never do. Text templates use them in braces: `I want {fair*1.1}`.
 */

const RE = /^([a-z]+)(?:@(\d))?(?:([*+-])(\d+(?:\.\d+)?))?$/

export function evalNum(e: NumExpr, w: SimWorld): number {
  if (typeof e === 'number') return e
  const abs = /^abs:(\d+)$/.exec(e)
  if (abs !== null) return Number(abs[1])
  const m = RE.exec(e)
  if (m === null) throw new Error(`bad number expression "${e}"`)
  const name = m[1] ?? ''
  const term = m[2] === undefined ? undefined : Number(m[2])
  const n = w.numbers(term)
  let v: number
  switch (name) {
    case 'fair':
    case 'lo':
    case 'hi':
    case 'ceil':
    case 'open':
    case 'standing':
    case 'payroll':
    case 'cap':
    case 'space':
      v = n[name]
      break
    case 'offer':
      if (n.offer === null) throw new Error('no offer yet')
      v = n.offer
      break
    case 'old':
      if (n.old === null) throw new Error('no approved deal')
      v = n.old
      break
    case 'sheet': {
      const s = w.talk()?.sheet
      if (s === null || s === undefined) throw new Error('no sheet yet')
      v = s.terms.capHit
      break
    }
    case 'deal': {
      const d = w.ms.st.dealsWritten.at(-1)
      if (d === undefined) throw new Error('no deal yet')
      v = (d.terms as { capHit: number }).capHit
      break
    }
    default:
      throw new Error(`unknown number "${name}"`)
  }
  if (m[3] === '*') return roundCapNearest(v * Number(m[4]))
  if (m[3] === '+') return v + Number(m[4])
  if (m[3] === '-') return v - Number(m[4])
  return v
}

/** `{...}` in a text becomes dollars with commas. */
export function fillText(text: string, w: SimWorld): string {
  return text.replace(/\{([^{}]+)\}/g, (whole: string, expr: string) => {
    // Only `{fair}`, `{offer+50000}`, `{abs:850000}` and the like; any other braces are the text's own.
    if (!/^\s*(?:abs:\d+|[a-z]+(?:@\d)?(?:[*+-]\d+(?:\.\d+)?)?)\s*$/.test(expr)) return whole
    const v = evalNum(expr.trim(), w)
    return `$${v.toLocaleString('en-US')}`
  })
}

/** Null when the number fits the comparison; else a plain reason. */
export function cmpOk(actual: number, c: NumExpr | Cmp, w: SimWorld): string | null {
  const t: Cmp = typeof c === 'object' ? c : { eq: c }
  const bad: string[] = []
  if (t.eq !== undefined && actual !== evalNum(t.eq, w)) bad.push(`= ${String(evalNum(t.eq, w))}`)
  if (t.gte !== undefined && !(actual >= evalNum(t.gte, w)))
    bad.push(`>= ${String(evalNum(t.gte, w))}`)
  if (t.lte !== undefined && !(actual <= evalNum(t.lte, w)))
    bad.push(`<= ${String(evalNum(t.lte, w))}`)
  if (t.gt !== undefined && !(actual > evalNum(t.gt, w))) bad.push(`> ${String(evalNum(t.gt, w))}`)
  if (t.lt !== undefined && !(actual < evalNum(t.lt, w))) bad.push(`< ${String(evalNum(t.lt, w))}`)
  return bad.length === 0 ? null : `${String(actual)} is not ${bad.join(' and ')}`
}
