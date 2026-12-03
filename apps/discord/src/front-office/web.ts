/* eslint-disable @typescript-eslint/dot-notation -- raw JSON records: tsc (noPropertyAccessFromIndexSignature) needs brackets */
import type { Snapshot } from '@eanhl/db/front-office'
import { INTERNAL_TOKEN_HEADER } from '../web-client.ts'

/**
 * The service's reads of the web app's two internal routes (plan task F6, caller duties in F9):
 *
 * - GET `/internal/front-office/fair-deal/<playerId>`: the frozen fair deal (`Snapshot`);
 * - GET `/internal/front-office/cap-sheet`: Dot's cap facts (payroll, cap, payroll by season, deals).
 *
 * A failed read is NEVER "no history" and never "payroll 0": 404 is `none` (an AI player, a
 * non-member, a player with no approved deal), anything else that is not a good answer is
 * `unavailable`, and the caller refuses to go on. The token goes in the header and nowhere else;
 * an error names the status only.
 */

/** What a fair-deal read says. */
export type FairDealRead =
  | { status: 'ok'; snapshot: Snapshot }
  | { status: 'none' }
  | { status: 'unavailable' }

/** One running approved deal of the cap sheet (the fields the service uses). */
export interface CapSheetDealView {
  ownerKey: string
  playerId: number | null
  name: string
  isAi: boolean
  contractType: string
  capHit: number
  lengthYears: number
  signedIndex: number
  yearsLeft: number
}

export interface CapSheetSeasonView {
  k: number
  label: string | null
  payroll: number
  space: number
}

export interface CapSheetView {
  currentIndex: number
  currentLabel: string
  cap: number
  payroll: number
  capSpace: number
  payrollBySeason: CapSheetSeasonView[]
  deals: CapSheetDealView[]
}

export type CapSheetRead = { status: 'ok'; sheet: CapSheetView } | { status: 'unavailable' }

export interface FoWebClient {
  fairDeal(playerId: number): Promise<FairDealRead>
  capSheet(): Promise<CapSheetRead>
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

const CONTRACT_TYPES = ['one-way', 'two-way']

/** A snapshot from JSON; null when the shape is wrong (the caller then says unavailable). */
export function parseSnapshot(v: unknown): Snapshot | null {
  if (!isRecord(v) || !isRecord(v['fair'])) return null
  const f = v['fair']
  if (typeof f['contractType'] !== 'string' || !CONTRACT_TYPES.includes(f['contractType']))
    return null
  if (!isNum(f['capHit']) || !isNum(f['seasons']) || !isNum(f['value'])) return null
  if (typeof v['ruleVersion'] !== 'string' || typeof v['at'] !== 'string') return null
  return {
    fair: {
      contractType: f['contractType'] as 'one-way' | 'two-way',
      capHit: f['capHit'],
      seasons: f['seasons'],
      value: f['value'],
    },
    ruleVersion: v['ruleVersion'],
    inputs: v['inputs'] ?? null,
    at: v['at'],
  }
}

/** A cap sheet from JSON; null when the shape is wrong. Deals and seasons are copied field by field. */
export function parseCapSheet(v: unknown): CapSheetView | null {
  if (!isRecord(v)) return null
  if (!isNum(v['currentIndex']) || !isNum(v['cap']) || !isNum(v['payroll'])) return null
  if (!Array.isArray(v['deals']) || !Array.isArray(v['payrollBySeason'])) return null
  const deals: CapSheetDealView[] = []
  for (const d of v['deals'] as unknown[]) {
    if (!isRecord(d)) return null
    if (
      typeof d['ownerKey'] !== 'string' ||
      typeof d['name'] !== 'string' ||
      typeof d['contractType'] !== 'string' ||
      !isNum(d['capHit']) ||
      !isNum(d['lengthYears']) ||
      !isNum(d['signedIndex']) ||
      !isNum(d['yearsLeft'])
    )
      return null
    deals.push({
      ownerKey: d['ownerKey'],
      playerId: isNum(d['playerId']) ? d['playerId'] : null,
      name: d['name'],
      isAi: d['isAi'] === true,
      contractType: d['contractType'],
      capHit: d['capHit'],
      lengthYears: d['lengthYears'],
      signedIndex: d['signedIndex'],
      yearsLeft: d['yearsLeft'],
    })
  }
  const seasons: CapSheetSeasonView[] = []
  for (const s of v['payrollBySeason'] as unknown[]) {
    if (!isRecord(s) || !isNum(s['k']) || !isNum(s['payroll']) || !isNum(s['space'])) return null
    seasons.push({
      k: s['k'],
      label: typeof s['label'] === 'string' ? s['label'] : null,
      payroll: s['payroll'],
      space: s['space'],
    })
  }
  return {
    currentIndex: v['currentIndex'],
    currentLabel: typeof v['currentLabel'] === 'string' ? v['currentLabel'] : '',
    cap: v['cap'],
    payroll: v['payroll'],
    capSpace: isNum(v['capSpace']) ? v['capSpace'] : v['cap'] - v['payroll'],
    payrollBySeason: seasons,
    deals,
  }
}

export function createFoWebClient(
  opts: { webBaseUrl: string; token: string },
  fetchImpl: typeof fetch = fetch,
): FoWebClient {
  const get = async (path: string): Promise<Response | null> => {
    try {
      return await fetchImpl(`${opts.webBaseUrl}${path}`, {
        headers: { [INTERNAL_TOKEN_HEADER]: opts.token },
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      return null
    }
  }
  return {
    async fairDeal(playerId) {
      if (!Number.isInteger(playerId) || playerId <= 0) return { status: 'unavailable' }
      const res = await get(`/internal/front-office/fair-deal/${String(playerId)}`)
      if (res === null) return { status: 'unavailable' }
      if (res.status === 404) return { status: 'none' }
      if (!res.ok) return { status: 'unavailable' }
      const snapshot = parseSnapshot(await res.json().catch(() => null))
      return snapshot === null ? { status: 'unavailable' } : { status: 'ok', snapshot }
    },
    async capSheet() {
      const res = await get('/internal/front-office/cap-sheet')
      if (!res?.ok) return { status: 'unavailable' }
      const sheet = parseCapSheet(await res.json().catch(() => null))
      return sheet === null ? { status: 'unavailable' } : { status: 'ok', sheet }
    },
  }
}
