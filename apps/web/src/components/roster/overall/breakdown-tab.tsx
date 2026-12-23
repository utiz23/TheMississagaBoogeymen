'use client'

import { useState } from 'react'
import { ChevronDown, ChevronUp } from 'lucide-react'
import type { TitleProfile } from '@eanhl/db/queries'
import type { Ingredient, Part } from '@eanhl/db/skill'
import {
  breakdownShares,
  formatStat,
  leader,
  LOWER_IS_BETTER,
  wholeNumber,
} from '@/lib/overall/section-model'
import { PART_META, PARTS, PointsDrop } from './points-drop'

const ROWS: Record<Part, { key: Ingredient; label: string; digits: number }[]> = {
  offence: [
    { key: 'goals', label: 'Goals', digits: 2 },
    { key: 'assists', label: 'Assists', digits: 2 },
    { key: 'shots', label: 'Shots', digits: 1 },
    { key: 'eaOffence', label: 'EA offence rating', digits: 0 },
  ],
  defence: [
    { key: 'takeaways', label: 'Takeaways', digits: 1 },
    { key: 'interceptions', label: 'Interceptions', digits: 2 },
    { key: 'blockedShots', label: 'Blocked shots', digits: 2 },
    { key: 'eaDefence', label: 'EA defence rating', digits: 0 },
  ],
  possession: [
    { key: 'passesCompleted', label: 'Completed passes', digits: 1 },
    // Pass % is a share: 2 digits of it are the whole percent shown.
    { key: 'passPct', label: 'Pass %', digits: 2 },
    {
      key: 'giveawaysPerPuckMinute',
      label: 'Giveaways per puck min (fewer is better)',
      digits: 2,
    },
  ],
}

export function BreakdownTab({ me }: { me: TitleProfile }) {
  const [open, setOpen] = useState<ReadonlySet<Part>>(new Set())
  const { overall, points, stats } = me.detail
  if (overall === null) return null

  return (
    <div>
      <div className="ovr-three">
        {PARTS.map((part) => {
          const { label, Icon } = PART_META[part]
          const isOpen = open.has(part)
          const Chevron = isOpen ? ChevronUp : ChevronDown
          return (
            <div className="ovr-box" key={part}>
              <div className="ovr-box-head">
                <h3>
                  <Icon size={16} aria-hidden />
                  {label}
                </h3>
                <span>{wholeNumber(overall[part])}</span>
              </div>
              {ROWS[part].map((row) => {
                const { mine, average } = stats[row.key]
                const share = breakdownShares(mine, average)
                const lead = leader(mine, average, row.digits, LOWER_IS_BETTER.has(row.key))
                return (
                  <div className="ovr-stat" key={row.key}>
                    <div className="ovr-stat-line">
                      <span>{row.label}</span>
                      <span>
                        <strong>{formatStat(row.key, mine, row.digits)}</strong>
                        <small title="Average opponent">
                          {formatStat(row.key, average, row.digits)}
                        </small>
                      </span>
                    </div>
                    <div className="ovr-stat-bar" aria-hidden>
                      {share.mine !== null && (
                        <span
                          className={
                            lead === 'a' || lead === 'tie'
                              ? 'ovr-stat-fill is-good'
                              : 'ovr-stat-fill'
                          }
                          style={{ width: `${String(share.mine * 100)}%` }}
                        />
                      )}
                      {share.average !== null && (
                        <span
                          className="ovr-mark"
                          style={{ left: `${String(share.average * 100)}%` }}
                        />
                      )}
                    </div>
                  </div>
                )
              })}
              {points !== null && (
                <>
                  <button
                    type="button"
                    className="ovr-behind"
                    aria-expanded={isOpen}
                    onClick={() => {
                      setOpen((was) => {
                        const next = new Set(was)
                        if (!next.delete(part)) next.add(part)
                        return next
                      })
                    }}
                  >
                    Points behind {wholeNumber(overall[part])}
                    <Chevron size={16} aria-hidden />
                  </button>
                  {isOpen && <PointsDrop rows={points[part]} value={overall[part]} />}
                </>
              )}
            </div>
          )
        })}
      </div>
      <p className="ovr-note">
        Per 60 minutes; EA&apos;s ratings: average per game. White mark and small number = average
        opponent at the same positions.
      </p>
    </div>
  )
}
