import { contractBand, type BandFact, type BandTone } from '@/lib/contracts/band'
import { PRETEND_TAG } from '@/lib/contracts/format'
import type { PlayerContractState } from '@/lib/contracts/view'

/**
 * The player hero's contract band (mockup H2, with H4 "no approved deal" and H5 "free agent").
 * Server component. Always visible on a member's page. Only an approved deal ever reaches it
 * (`ContractView` is built from an approved public row, with no GM note and no proposal text).
 *
 * Compact since 2026-12-06: two dense rows, so the band fits in the free room of the hero's
 * middle column and the hero keeps the height the stat ledger gives it. The words are in
 * `lib/contracts/band.ts`; this file only lays them out.
 */

/** Frame, left edge, chip and big value, per state. */
const TONE: Record<BandTone, { frame: string; edge: string; chip: string; lead: string }> = {
  active: {
    frame: 'border-border bg-surface/40',
    edge: 'bg-fg-5',
    chip: 'border border-border text-fg-3',
    lead: 'text-fg-1',
  },
  'contract-year': {
    frame: 'border-otl/50 bg-otl/5',
    edge: 'bg-otl',
    chip: 'border border-otl bg-otl text-background',
    lead: 'text-fg-1',
  },
  'free-agent': {
    frame: 'border-accent-strong bg-accent-soft',
    edge: 'bg-accent',
    chip: 'border border-accent-readable bg-accent-readable text-background',
    lead: 'text-accent-readable',
  },
  none: {
    frame: 'border-dashed border-fg-6',
    edge: 'bg-fg-6',
    chip: 'border border-fg-6 text-fg-3',
    lead: 'text-fg-1',
  },
}

const FACT_TONE: Record<BandFact['tone'], string> = {
  strong: 'text-fg-1',
  plain: 'text-fg-3',
  amber: 'text-otl',
}

/**
 * In a narrow band (the phone hero) the heading, the big value and the chip do not fit on one row.
 * The big value and the chip then go after the "pretend" label: row 1 = heading + label, row 2 =
 * value + chip. That is one row less than each of them on its own row.
 */
const NARROW_SECOND = '@max-[260px]:order-1'

export function ContractBand({ state }: { state: PlayerContractState }) {
  const band = contractBand(state)
  if (band === null) return null
  const tone = TONE[band.tone]
  return (
    <section
      aria-label="Contract"
      className={`@container relative border py-2 pl-4 pr-3 ${tone.frame}`}
    >
      <span aria-hidden className={`absolute inset-y-0 left-0 w-1 ${tone.edge}`} />
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
        <span className="font-condensed text-[10px] font-extrabold uppercase leading-none tracking-[0.2em] text-fg-1">
          Contract
        </span>
        {band.lead !== null && (
          <span
            className={`${NARROW_SECOND} font-condensed text-[22px] font-extrabold uppercase leading-none ${tone.lead}`}
            title={band.lead.label}
          >
            <span className="sr-only">{band.lead.label}: </span>
            {band.lead.value}
          </span>
        )}
        <span
          className={`${NARROW_SECOND} px-1.5 py-[3px] font-condensed text-[10px] font-extrabold uppercase leading-none tracking-[0.12em] ${tone.chip}`}
        >
          {band.chip}
        </span>
        <span className="ml-auto font-condensed text-[10px] uppercase leading-none tracking-[0.1em] text-fg-4">
          {PRETEND_TAG}
        </span>
      </div>
      {band.sentence ? (
        <p className="pt-1.5 text-xs leading-snug text-fg-3">{band.facts[0]?.text}</p>
      ) : (
        <p className="pt-1.5 font-condensed text-[11px] font-semibold uppercase leading-snug tracking-[0.06em]">
          {band.facts.map((fact, i) => (
            // One block per fact: a line breaks between facts first, inside a fact only when the
            // column is narrower than the fact.
            <span key={fact.text} className="inline-block" title={fact.title}>
              <span className={FACT_TONE[fact.tone]}>{fact.text}</span>
              {i < band.facts.length - 1 && (
                <span aria-hidden className="px-1.5 text-fg-6">
                  ·
                </span>
              )}
            </span>
          ))}
        </p>
      )}
    </section>
  )
}
