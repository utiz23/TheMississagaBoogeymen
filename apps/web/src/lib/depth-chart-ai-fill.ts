/**
 * AI fill-in cards on the depth chart (operator's rule, 2026-12-06: "fill open
 * slots with AI if there is not enough people to fill").
 *
 * After placement (lib/depth-chart-build.ts) a forward or defense slot with no
 * player gets an AI fill-in card. The goalie row never gets one: the AI
 * goalies are players and already have their cards there.
 *
 * A card can name an AI skater. The only position source is the position the
 * GM gave on the skater's approved AI deal (`player_contracts.ai_position`,
 * exactly LW, C, RW, LD or RD). With no such deal for the slot's position the
 * card is generic. The engine table AIP1 (lib/ai-roster/aip1.ts) is not used:
 * its readings are from video of mixed game titles, so a name from it would
 * be a guess for this title.
 */

export type SkaterSlotPos = 'LW' | 'C' | 'RW' | 'LD' | 'RD'

const SKATER_SLOT_POSITIONS: readonly SkaterSlotPos[] = ['LW', 'C', 'RW', 'LD', 'RD']

/** One AI fill-in card. */
export interface AiFill {
  position: SkaterSlotPos
  /** The AI skaters whose deal gives this position; empty = a generic card. */
  names: string[]
}

/** The chart's skater slots: an `AiFill` where the slot is open, null where a player has it. */
export interface AiFillChart {
  forwards: { lw: AiFill | null; c: AiFill | null; rw: AiFill | null }[]
  defense: { ld: AiFill | null; rd: AiFill | null }[]
}

/** An AI skater with a known position. */
export interface AiNamedSkater {
  name: string
  position: SkaterSlotPos
}

/** The fields of a `listAiRoster` row that this file reads. */
export interface AiSkaterSource {
  playerId: number | null
  name: string
  goalieSide: 'home' | 'away' | null
  deal: {
    aiPosition: string | null
    signedTitleId: number
    signedTitleOrder: number | null
  } | null
}

/** The game title the chart shows. */
export interface ChartTitle {
  id: number
  releaseOrder: number | null
}

/**
 * The skater slots of a placed chart (`BuiltDepthChart` fits). Only "open or
 * not" is read: null = no player has the slot.
 */
export interface SkaterSlots {
  forwards: readonly { lw: unknown; c: unknown; rw: unknown }[]
  defense: readonly { ld: unknown; rd: unknown }[]
}

/** How many forward and defense slots have no player. Goalie slots are not counted. */
export function openSkaterSlotCount(chart: SkaterSlots): number {
  const slots = [
    ...chart.forwards.flatMap((l) => [l.lw, l.c, l.rw]),
    ...chart.defense.flatMap((p) => [p.ld, p.rd]),
  ]
  return slots.filter((s) => s === null).length
}

function slotPosition(text: string | null): SkaterSlotPos | null {
  const upper = text?.trim().toUpperCase()
  return SKATER_SLOT_POSITIONS.find((p) => p === upper) ?? null
}

/** True when the deal was signed for this title or for an earlier one. */
function signedByThisTitle(deal: NonNullable<AiSkaterSource['deal']>, title: ChartTitle): boolean {
  if (deal.signedTitleId === title.id) return true
  if (deal.signedTitleOrder === null || title.releaseOrder === null) return false
  return deal.signedTitleOrder <= title.releaseOrder
}

/**
 * The AI skaters a card can name, in the order of `rows` (`listAiRoster`: A-Z).
 *
 * Left out, so nothing is guessed:
 *  - an AI goalie (never in a skater slot);
 *  - an AI player with a `players` row (the chart places him as a player);
 *  - a skater whose deal has no position, or a position that is not exactly
 *    one of the five slot positions ("D" does not say left or right);
 *  - a skater whose deal was signed for a later title than the chart's.
 */
export function aiSkatersWithPosition(
  rows: readonly AiSkaterSource[],
  title: ChartTitle,
): AiNamedSkater[] {
  const out: AiNamedSkater[] = []
  for (const row of rows) {
    if (row.goalieSide !== null || row.playerId !== null || row.deal === null) continue
    const name = row.name.trim()
    const position = slotPosition(row.deal.aiPosition)
    if (name === '' || position === null || !signedByThisTitle(row.deal, title)) continue
    out.push({ name, position })
  }
  return out
}

/**
 * Which skater slots become AI fill-in cards: every forward and defense slot
 * with no player. The named skaters of a position are dealt to that position's
 * open slots in turn, top slot first, so each name shows one time. One open RD
 * slot and two AI RDs: the card has both names.
 */
export function aiFillChart(chart: SkaterSlots, named: readonly AiNamedSkater[] = []): AiFillChart {
  const open: Record<SkaterSlotPos, AiFill[]> = { LW: [], C: [], RW: [], LD: [], RD: [] }
  const fill = (slot: unknown, position: SkaterSlotPos): AiFill | null => {
    if (slot !== null) return null
    const card: AiFill = { position, names: [] }
    open[position].push(card)
    return card
  }
  const out: AiFillChart = {
    forwards: chart.forwards.map((l) => ({
      lw: fill(l.lw, 'LW'),
      c: fill(l.c, 'C'),
      rw: fill(l.rw, 'RW'),
    })),
    defense: chart.defense.map((p) => ({ ld: fill(p.ld, 'LD'), rd: fill(p.rd, 'RD') })),
  }
  for (const position of SKATER_SLOT_POSITIONS) {
    const cards = open[position]
    named
      .filter((n) => n.position === position)
      .forEach((n, i) => cards[i % cards.length]?.names.push(n.name))
  }
  return out
}
