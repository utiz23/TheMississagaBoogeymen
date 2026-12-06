import type { ContractView, PlayerContractState } from './view.ts'

/**
 * The words of the player hero's contract band (the compact box on /roster/[id]). Pure: the
 * component only lays these out. Two rows: a lead row (the big value and a chip) and one line of
 * facts.
 */

/** Which colours the band takes. `none` = a member with no approved deal. */
export type BandTone = 'active' | 'contract-year' | 'free-agent' | 'none'

export interface BandFact {
  text: string
  /** `strong` = the deal itself (type, term), `amber` = it ends this season, `plain` = the rest. */
  tone: 'strong' | 'plain' | 'amber'
  /** The long form for a hover, when `text` uses the short season name ("S1 NHL 28"). */
  title?: string
}

export interface BandModel {
  tone: BandTone
  /** The chip beside the heading: "5 seasons left", "Contract year", "Free agent", "No approved deal". */
  chip: string
  /** The big value: the cap hit, or "Unsigned" for a free agent. Null when there is no deal. */
  lead: { label: string; value: string } | null
  /** The facts line, in reading order. `sentence` = one plain sentence, not a list of facts. */
  facts: BandFact[]
  sentence: boolean
}

export const NO_DEAL_CHIP = 'No approved deal'
export const NO_DEAL_LINE =
  'Nothing shows on the roster, cards and tables until the GM approves a deal.'

function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function dealBand(v: ContractView): BandModel {
  if (v.state === 'free-agent') {
    const ended: BandFact =
      v.runsThroughShort === null
        ? {
            text: `Deal ended; signed ${v.signedShort}`,
            tone: 'plain',
            title: `Deal ended; signed ${v.signedLabel}`,
          }
        : {
            text: `Expired end of ${v.runsThroughShort}`,
            tone: 'plain',
            ...(v.expiresText === null ? {} : { title: v.expiresText }),
          }
    return {
      tone: 'free-agent',
      chip: 'Free agent',
      lead: { label: 'Status', value: 'Unsigned' },
      facts: [
        { text: `Last deal ${v.capText}`, tone: 'strong' },
        { text: v.typeDetail, tone: 'plain' },
        { text: v.termText, tone: 'plain' },
        ended,
      ],
      sentence: false,
    }
  }
  const contractYear = v.state === 'contract-year'
  const facts: BandFact[] = [
    { text: v.typeDetail, tone: 'strong' },
    { text: v.termText, tone: 'strong' },
  ]
  if (v.runsThroughShort !== null) {
    facts.push({
      text: `Free agent after ${v.runsThroughShort}`,
      tone: contractYear ? 'amber' : 'plain',
      ...(v.runsThrough === null ? {} : { title: `Free agent after ${v.runsThrough}` }),
    })
  }
  facts.push({
    text: `Signed ${v.signedShort}`,
    tone: 'plain',
    title: `Signed for ${v.signedLabel}`,
  })
  if (v.isAi) facts.push({ text: 'AI player', tone: 'plain' })
  return {
    tone: contractYear ? 'contract-year' : 'active',
    chip: capitalize(v.leftText),
    lead: { label: 'Cap hit', value: v.capText },
    facts,
    sentence: false,
  }
}

/** What the band shows for a player, or null when the page shows no band at all. */
export function contractBand(state: PlayerContractState): BandModel | null {
  if (state.kind === 'hidden') return null
  if (state.kind === 'none') {
    return {
      tone: 'none',
      chip: NO_DEAL_CHIP,
      lead: null,
      facts: [{ text: NO_DEAL_LINE, tone: 'plain' }],
      sentence: true,
    }
  }
  return dealBand(state.view)
}

/** The facts as one line of text ("One-way · 6 seasons · Free agent after S1 NHL 28 · ..."). */
export function bandLine(model: BandModel): string {
  return model.facts.map((f) => f.text).join(' · ')
}
