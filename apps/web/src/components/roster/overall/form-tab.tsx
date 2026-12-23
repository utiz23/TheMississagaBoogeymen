import {
  Ban,
  Crosshair,
  Hand,
  Repeat2,
  Route,
  ShieldCheck,
  Target,
  type LucideIcon,
} from 'lucide-react'
import type { TitleProfile } from '@eanhl/db/queries'
import type { FormStat, Part } from '@eanhl/db/skill'
import {
  dateRange,
  FORM_STAT_LABELS,
  formatStat,
  formChange,
  formNotice,
  LOWER_IS_BETTER,
  wholeNumber,
} from '@/lib/overall/section-model'
import { PART_META, PARTS } from './points-drop'
import { PositionSplit } from './position-meta'

export const STAT_ICONS: Record<FormStat, LucideIcon> = {
  goals: Crosshair,
  assists: Route,
  shots: Target,
  takeaways: Hand,
  interceptions: ShieldCheck,
  passesCompleted: Repeat2,
  passPct: Repeat2,
  giveawaysPerPuckMinute: Ban,
}

const GROUPS: Record<Part, FormStat[]> = {
  offence: ['goals', 'assists', 'shots'],
  defence: ['takeaways', 'interceptions'],
  possession: ['passesCompleted', 'passPct', 'giveawaysPerPuckMinute'],
}

/** Before → now, in whole numbers. */
function ScoreChange({ from, to }: { from: number; to: number }) {
  const change = Math.round(to) - Math.round(from)
  const kind = change > 0 ? 'is-better' : change < 0 ? 'is-worse' : ''
  return (
    <span className={`ovr-chip ${kind}`}>
      {change === 0 ? '±0' : `${change > 0 ? '▲' : '▼'} ${String(Math.abs(change))}`}
    </span>
  )
}

/** The arrow shows which way the value went; the colour shows whether that is good. */
function StatChange({
  stat,
  season,
  last,
}: {
  stat: FormStat
  season: number | null
  last: number | null
}) {
  const change = formChange(season, last, LOWER_IS_BETTER.has(stat))
  if (change === null) return <span className="ovr-chip">–</span>
  if (change.kind === 'steady') return <span className="ovr-chip">steady</span>
  const up = (last ?? 0) > (season ?? 0)
  return (
    <span className={`ovr-chip is-${change.kind}`}>
      {up ? '▲' : '▼'}
      {change.percent === null ? '' : ` ${String(change.percent)}%`}
    </span>
  )
}

export function FormTab({ me }: { me: TitleProfile }) {
  const { overall, form } = me.detail
  if (overall === null || form === null) {
    return <p className="ovr-empty">{formNotice(me.games)}</p>
  }
  return (
    <div>
      <div className="ovr-form">
        <div className="ovr-box ovr-form-box">
          <h3>Last 20 games · {dateRange(form.from, form.to)}</h3>
          <p className="ovr-form-score">
            <span className="ovr-form-before">{wholeNumber(form.before.overall)}</span>
            <span aria-hidden>→</span>
            <span className="ovr-form-now">{wholeNumber(overall.overall)}</span>
            <ScoreChange from={form.before.overall} to={overall.overall} />
          </p>
          <ul>
            {PARTS.map((part) => (
              <li key={part}>
                <span>{PART_META[part].label}</span>
                <span>
                  {wholeNumber(form.before[part])} → <strong>{wholeNumber(overall[part])}</strong>
                </span>
                <ScoreChange from={form.before[part]} to={overall[part]} />
              </li>
            ))}
          </ul>
          <h4>Positions, last 20</h4>
          <PositionSplit games={form.positions} shown="games" />
        </div>

        <table className="ovr-table">
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Stat</span>
              </th>
              <th scope="col">Season</th>
              <th scope="col">Last 20</th>
              <th scope="col">
                <span className="sr-only">Change</span>
              </th>
            </tr>
          </thead>
          {PARTS.map((part) => (
            <tbody key={part}>
              <tr className="ovr-table-group">
                <th colSpan={4} scope="colgroup">
                  {PART_META[part].label}
                </th>
              </tr>
              {GROUPS[part].map((stat) => {
                const Icon = STAT_ICONS[stat]
                return (
                  <tr key={stat}>
                    <th scope="row">
                      <Icon size={15} aria-hidden />
                      {FORM_STAT_LABELS[stat]}
                    </th>
                    <td>{formatStat(stat, form.season[stat], 2)}</td>
                    <td>
                      <strong>{formatStat(stat, form.last[stat], 2)}</strong>
                    </td>
                    <td>
                      <StatChange stat={stat} season={form.season[stat]} last={form.last[stat]} />
                    </td>
                  </tr>
                )
              })}
            </tbody>
          ))}
        </table>
      </div>
      <p className="ovr-note">
        Stats per 60 minutes. Steady = within 8% of the season. The Overall is compared with the
        Overall before these 20 games. A position change can explain a jump: wing is easier than
        centre.
      </p>
    </div>
  )
}
