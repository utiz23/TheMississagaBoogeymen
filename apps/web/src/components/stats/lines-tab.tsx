import type { LineChemistry, LineRecord, LineSlot } from '@eanhl/db/queries'
import { BroadcastPanel } from '@/components/ui/broadcast-panel'
import { PlayerLink } from '@/components/ui/player-link'
import { displayAlias } from '@/lib/display-alias'
import {
  HONEST_MIN_RATE_GAMES,
  HONEST_SHRINK_K,
  formatRatePct,
  formatSignedPerGame,
  honestBaseline,
  honestNumbers,
  honestVerdictLabel,
  type HonestBaseline,
  type HonestNumbers,
} from '@/lib/honest-numbers'
import { ChemistryEmpty } from './chemistry-tables'
import { LinesShowAll } from './lines-show-all'
import './lines-tab.css'

/** Lines that show before "Show all" is used. */
const LINES_TOP_COUNT = 5

/** What the page read: the lines, null for a mode with no lines (3s), or a failed read. */
export type LinesTabResult = { status: 'ok'; lines: LineChemistry | null } | { status: 'error' }

interface LinesTabProps {
  result: LinesTabResult
  titleName: string
  /** True when the page shows all modes: the tab then says that it counts 6s games only. */
  allModes: boolean
}

interface LineLike extends LineRecord {
  key: string
  slots: readonly LineSlot[]
}

// ─── Text helpers ─────────────────────────────────────────────────────────────

/** W–L with OTL as a loss: the form of the other chemistry tables. */
function shortRecord(r: LineRecord): string {
  return `${String(r.wins)}–${String(r.losses + r.otl)}`
}

/** The full split, for the tooltip of the short record. */
function recordBreakdown(r: LineRecord): string {
  const parts = [`${String(r.wins)} W`, `${String(r.losses)} L`]
  if (r.otl > 0) parts.push(`${String(r.otl)} OTL (counted as L)`)
  if (r.dnf > 0) parts.push(`${String(r.dnf)} DNF (not counted)`)
  return parts.join(' · ')
}

function perGame(value: number | null): string {
  return value === null ? '—' : value.toFixed(2)
}

/** Only a result that is NOT a tie with the team gets a colour. */
function verdictColor(n: HonestNumbers): string {
  if (n.verdict === 'above') return 'text-emerald-400'
  if (n.verdict === 'below') return 'text-rose-400'
  return 'text-zinc-400'
}

// ─── One slot of a line ───────────────────────────────────────────────────────

const NAME_CLASS = 'font-condensed text-sm font-semibold uppercase tracking-wide text-zinc-200'

function SlotName({ slot, short }: { slot: LineSlot; short: boolean }) {
  if (slot.kind !== 'player') {
    return (
      <span
        className="font-condensed text-sm font-semibold uppercase tracking-wide text-zinc-500"
        title={
          slot.kind === 'guest'
            ? 'A skater with too few games for a name of his own'
            : 'No human skater in this slot'
        }
      >
        {slot.kind === 'guest' ? 'Guest' : 'AI'}
      </span>
    )
  }
  return (
    <PlayerLink
      playerId={slot.playerId}
      className={`${NAME_CLASS} transition-colors hover:text-accent`}
      guestClassName={NAME_CLASS}
      title={slot.gamertag}
    >
      {short ? displayAlias(slot.playerName, slot.gamertag) : (slot.playerName ?? slot.gamertag)}
    </PlayerLink>
  )
}

function GamesChip({ games }: { games: number }) {
  return (
    <span className="inline-block whitespace-nowrap bg-zinc-800 px-1.5 py-0.5 font-condensed text-[10px] font-bold uppercase tabular-nums leading-none tracking-wider text-zinc-300">
      {String(games)} GP
    </span>
  )
}

// ─── The team baseline ────────────────────────────────────────────────────────

function TeamBaseline({
  team,
  baseline,
  allModes,
}: {
  team: LineRecord
  baseline: HonestBaseline
  allModes: boolean
}) {
  const details = [`${String(team.games)} GP`]
  if (team.dnf > 0) details.push(`${String(team.dnf)} DNF not counted`)
  if (baseline.goalDiffPerGame !== null) {
    details.push(`${formatSignedPerGame(baseline.goalDiffPerGame)} goal diff a game`)
  }
  details.push(allModes ? '6s games only' : '6s games')
  return (
    <BroadcastPanel intensity="soft" ticker={false} className="px-4 py-3">
      <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-condensed">
        <span className="text-xl font-bold tabular-nums tracking-wide text-zinc-50">
          <span className="mr-2 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
            Team:
          </span>
          {String(team.wins)}-{String(team.losses)}-{String(team.otl)}
          {baseline.winRate !== null ? `, ${formatRatePct(baseline.winRate, 1)}` : ''}
        </span>
        <span className="text-xs uppercase tracking-wider text-zinc-400">
          {details.join(' · ')}
        </span>
      </p>
      <p className="mt-1 text-xs text-zinc-500">
        W-L-OTL. Each line below is compared with this record.
      </p>
    </BroadcastPanel>
  )
}

// ─── One list (forward lines or defence pairs) ───────────────────────────────

const TH_CLASS =
  'px-3 py-2 text-right font-condensed text-[10px] font-semibold uppercase tracking-widest text-zinc-500'
const TD_CLASS = 'px-3 py-2.5 text-right font-condensed text-sm tabular-nums'

function LineList({
  id,
  title,
  noun,
  slotLabels,
  lines,
  baseline,
}: {
  id: string
  title: string
  noun: string
  /** One label per slot, in slot order: LW, C, RW or D, D. */
  slotLabels: readonly string[]
  lines: readonly LineLike[]
  baseline: HonestBaseline
}) {
  const rows = lines.map((line, index) => ({
    line,
    numbers: honestNumbers(line, baseline),
    extra: index >= LINES_TOP_COUNT ? 'lines-extra' : '',
  }))

  return (
    <section aria-labelledby={id} className="space-y-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h3
          id={id}
          className="font-condensed text-sm font-bold uppercase tracking-[0.18em] text-zinc-200"
        >
          {title}
        </h3>
        <span className="font-condensed text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
          {String(lines.length)} {noun} · most games first
        </span>
      </div>

      <BroadcastPanel intensity="soft" ticker={false}>
        <LinesShowAll total={lines.length} limit={LINES_TOP_COUNT} noun={noun}>
          {/* 900px and wider: a table like the other chemistry tables. */}
          <div className="overflow-x-auto max-[900px]:hidden">
            <table className="w-full min-w-[680px]">
              <thead>
                <tr className="border-b border-zinc-800 bg-surface-raised">
                  {slotLabels.map((label, i) => (
                    <th
                      key={`${label}-${String(i)}`}
                      scope="col"
                      className={`py-2 pr-3 text-left font-condensed text-[10px] font-semibold uppercase tracking-widest text-zinc-500 ${i === 0 ? 'pl-4' : 'pl-0'}`}
                    >
                      {label}
                    </th>
                  ))}
                  <th scope="col" title="Games together (DNF games too)" className={TH_CLASS}>
                    GP
                  </th>
                  <th scope="col" title="Record (W–L, OTL as a loss)" className={TH_CLASS}>
                    Record
                  </th>
                  <th scope="col" title="Team goals for a counted game" className={TH_CLASS}>
                    GF/G
                  </th>
                  <th scope="col" title="Team goals against a counted game" className={TH_CLASS}>
                    GA/G
                  </th>
                  <th
                    scope="col"
                    title="Goal difference a game, pulled toward the team average"
                    className={`${TH_CLASS} text-zinc-300`}
                  >
                    Diff/G
                  </th>
                  <th
                    scope="col"
                    title="Win %, pulled toward the team average"
                    className={TH_CLASS}
                  >
                    Win%
                  </th>
                  <th
                    scope="col"
                    title="The line's win % against the team's win % (95% range)"
                    className={`${TH_CLASS} pr-4`}
                  >
                    Vs team
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {rows.map(({ line, numbers, extra }) => (
                  <tr
                    key={line.key}
                    className={`transition-colors hover:bg-surface-raised ${extra}`}
                  >
                    {line.slots.map((slot, i) => (
                      <td
                        key={`${line.key}-${String(i)}`}
                        className={`py-2.5 pr-3 ${i === 0 ? 'pl-4' : 'pl-0'}`}
                      >
                        <SlotName slot={slot} short={false} />
                      </td>
                    ))}
                    <td className={TD_CLASS}>
                      <GamesChip games={numbers.games} />
                    </td>
                    <td className={`${TD_CLASS} text-zinc-200`} title={recordBreakdown(line)}>
                      {shortRecord(line)}
                      {line.dnf > 0 ? (
                        <span className="ml-1.5 text-[11px] text-zinc-500">
                          {String(line.dnf)} DNF
                        </span>
                      ) : null}
                    </td>
                    <td className={`${TD_CLASS} text-zinc-400`}>
                      {perGame(numbers.goalsForPerGame)}
                    </td>
                    <td className={`${TD_CLASS} text-zinc-400`}>
                      {perGame(numbers.goalsAgainstPerGame)}
                    </td>
                    <td className={`${TD_CLASS} font-semibold text-zinc-100`}>
                      {numbers.goalDiffPerGame !== null
                        ? formatSignedPerGame(numbers.goalDiffPerGame)
                        : '—'}
                    </td>
                    <td className={`${TD_CLASS} text-zinc-300`}>
                      {numbers.winRate !== null ? formatRatePct(numbers.winRate) : '—'}
                    </td>
                    <td
                      className={`${TD_CLASS} pr-4 text-xs uppercase tracking-wider ${verdictColor(numbers)}`}
                    >
                      {numbers.verdict !== null ? (
                        honestVerdictLabel(numbers.verdict)
                      ) : (
                        <span className="text-zinc-600">
                          Under {String(HONEST_MIN_RATE_GAMES)} games
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Phone and small tablet: one stacked card per line. No table, no
              side scroll (3 gamertags and 7 number columns need about 900px). */}
          <ul className="divide-y divide-zinc-800/60 min-[900px]:hidden">
            {rows.map(({ line, numbers, extra }) => (
              <li key={line.key} className={`px-3 py-3 ${extra}`}>
                <div
                  className="grid gap-x-2"
                  style={{
                    gridTemplateColumns: `repeat(${String(line.slots.length)}, minmax(0, 1fr))`,
                  }}
                >
                  {line.slots.map((slot, i) => (
                    <div key={`${line.key}-${String(i)}`} className="min-w-0">
                      <div className="font-condensed text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                        {slotLabels[i] ?? ''}
                      </div>
                      <div className="truncate py-1">
                        <SlotName slot={slot} short />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-condensed">
                  <span
                    className="text-2xl font-bold tabular-nums leading-none text-zinc-50"
                    title={recordBreakdown(line)}
                  >
                    {shortRecord(line)}
                  </span>
                  <GamesChip games={numbers.games} />
                  {line.dnf > 0 ? (
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500">
                      {String(line.dnf)} DNF
                    </span>
                  ) : null}
                  <span className="ml-auto whitespace-nowrap text-sm tabular-nums text-zinc-300">
                    {perGame(numbers.goalsForPerGame)}–{perGame(numbers.goalsAgainstPerGame)}
                    <span className="ml-1 text-[11px] uppercase tracking-wider text-zinc-500">
                      a game
                    </span>
                  </span>
                </div>
                {numbers.goalDiffPerGame !== null &&
                numbers.winRate !== null &&
                numbers.verdict !== null ? (
                  <p className="mt-1.5 flex flex-wrap items-baseline gap-x-2 gap-y-0.5 font-condensed text-xs uppercase tracking-wider text-zinc-400">
                    <span>
                      <span className="text-sm font-semibold tabular-nums text-zinc-100">
                        {formatSignedPerGame(numbers.goalDiffPerGame)}
                      </span>{' '}
                      goal diff a game
                    </span>
                    <span>
                      <span className="text-sm tabular-nums text-zinc-300">
                        {formatRatePct(numbers.winRate)}
                      </span>{' '}
                      wins
                    </span>
                    <span className={`ml-auto ${verdictColor(numbers)}`}>
                      {honestVerdictLabel(numbers.verdict)}
                    </span>
                  </p>
                ) : (
                  <p className="mt-1.5 font-condensed text-[11px] uppercase tracking-wider text-zinc-600">
                    Under {String(HONEST_MIN_RATE_GAMES)} counted games: record only
                  </p>
                )}
              </li>
            ))}
          </ul>
        </LinesShowAll>
      </BroadcastPanel>
    </section>
  )
}

// ─── The tab ──────────────────────────────────────────────────────────────────

/**
 * The "Lines" tab of the chemistry section: the team's baseline record, then the
 * forward lines and the defence pairs of the 6s games, most games first. A
 * record book first: each rate shows its games, is pulled toward the team
 * average and says when it is too close to call (lib/honest-numbers.ts).
 */
export function LinesTab({ result, titleName, allModes }: LinesTabProps) {
  if (result.status === 'error') {
    return <ChemistryEmpty message="Lines are not available right now." />
  }
  const data = result.lines
  if (data === null) {
    return (
      <ChemistryEmpty message="Lines are counted for 6s games only. A 3s game has no forward line and no defence pair." />
    )
  }
  if (data.team.games === 0) {
    return <ChemistryEmpty message={`No 6s games recorded for ${titleName} yet.`} />
  }

  const baseline = honestBaseline(data.team)

  return (
    <div className="space-y-5">
      <TeamBaseline team={data.team} baseline={baseline} allModes={allModes} />
      <LineList
        id="lines-forward"
        title="Forward lines"
        noun="forward lines"
        slotLabels={['LW', 'C', 'RW']}
        lines={data.forwardLines}
        baseline={baseline}
      />
      <LineList
        id="lines-defence"
        title="Defence pairs"
        noun="defence pairs"
        slotLabels={['D', 'D']}
        lines={data.defencePairs}
        baseline={baseline}
      />
      <div className="space-y-1 text-xs leading-relaxed text-zinc-500">
        <p>
          A line is the players in those slots for a full game. Guest: a skater with fewer than{' '}
          {String(data.regularMinGames)} games. AI: a slot with no human skater. A DNF game is in
          GP, but not in the record or the rates.
        </p>
        <p>
          The goal difference a game and the win % show at {String(HONEST_MIN_RATE_GAMES)} counted
          games or more. Both are pulled toward the team average (by {String(HONEST_SHRINK_K)} games
          at the team&apos;s rate), so a short hot streak does not look like a great line. &quot;Too
          close to call&quot;: the 95% range of the line&apos;s win % includes the team&apos;s win
          %.
        </p>
      </div>
    </div>
  )
}
