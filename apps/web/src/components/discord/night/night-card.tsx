import type { DiscordNightCard, NightGame, NightPlayer, NightResult } from '@eanhl/db/discord'
import './night-card.css'

const TAG: Record<NightResult, string> = { WIN: 'W', LOSS: 'L', OTL: 'OTL', DNF: 'DNF' }

const plural = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`

/** The highlight's name shrinks as it gets longer (the points sit to its right). */
export function nameSize(name: string): 'l' | 'm' | 's' | 'xs' {
  const n = Array.from(name).length
  return n <= 10 ? 'l' : n <= 14 ? 'm' : n <= 18 ? 's' : 'xs'
}

/** "Dec 18 · 11 games · 6s", with "So far · " in front while the night is not over. */
export function subLine(card: DiscordNightCard): string {
  return [
    card.soFar ? 'So far' : null,
    card.dateLabel,
    plural(card.games, 'game', 'games'),
    card.modeLabel,
  ]
    .filter((x): x is string => x !== null)
    .join(' · ')
}

function statLine(p: NightPlayer): string {
  return [
    plural(p.goals, 'goal', 'goals'),
    plural(p.assists, 'assist', 'assists'),
    plural(p.gp, 'game', 'games'),
  ].join(' · ')
}

function ResultRow({ g }: { g: NightGame }) {
  return (
    <div className="ngt-g" data-r={g.result}>
      <span className="ngt-r">{TAG[g.result]}</span>
      <span className="ngt-n">{g.opponent}</span>
      <span className="ngt-s">{`${String(g.scoreFor)}-${String(g.scoreAgainst)}`}</span>
    </div>
  )
}

/**
 * The night card: the end-of-night picture Sped Bot posts (look: docs/planning/night-card/mock.html).
 * Static: the discord service screenshots `#discord-night`. Pure numbers and names from
 * `DiscordNightCard`, no free text. The top-scorer block and the milestones are left out when empty.
 */
export function NightCardView({ card }: { card: DiscordNightCard }) {
  const star = card.scorers[0] ?? null
  const hasRight = card.scorers.length > 0 || card.milestones.length > 0
  const titleName = card.title.name.trim()
  return (
    <div id="discord-night" className="ngt">
      <div className="ngt-hero">
        <div className="ngt-day">{card.dayLabel}</div>
        <div
          className="ngt-rec"
          data-len={String(Math.min(8, Math.max(5, card.recordText.length)))}
        >
          {card.recordText}
        </div>
        <div className="ngt-sub">{subLine(card)}</div>
        <div className="ngt-side">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/images/bgm-logo.png" alt="" />
          <div className="ngt-sum">
            <span>Goals</span>
            <b>{`${String(card.goals.for)}-${String(card.goals.against)}`}</b>
            <span>Shots</span>
            <b>{`${String(card.shots.for)}-${String(card.shots.against)}`}</b>
            <span>Shutouts</span>
            <b>{String(card.shutouts)}</b>
          </div>
        </div>
      </div>

      {star !== null && (
        <div className="ngt-star">
          <div className="ngt-star-who">
            <div className="ngt-lab ngt-red">Top scorer</div>
            <div className="ngt-nm" data-size={nameSize(star.name)}>
              {star.name}
            </div>
            <div className="ngt-ga">{statLine(star)}</div>
          </div>
          <div className="ngt-pt">
            {String(star.points)}
            <small> PTS</small>
          </div>
        </div>
      )}

      <div
        className="ngt-cols"
        data-solo={hasRight ? 'false' : 'true'}
        data-lead={star === null ? 'false' : 'true'}
      >
        <div>
          <h3 className="ngt-lab">Results</h3>
          {card.results.map((g, i) => (
            <ResultRow key={i} g={g} />
          ))}
        </div>
        {hasRight && (
          <div>
            {card.scorers.length > 0 && (
              <>
                <h3 className="ngt-lab">Top scorers</h3>
                <table className="ngt-table">
                  <colgroup>
                    <col />
                    <col style={{ width: 30 }} />
                    <col style={{ width: 28 }} />
                    <col style={{ width: 28 }} />
                    <col style={{ width: 33 }} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th />
                      <th>GP</th>
                      <th>G</th>
                      <th>A</th>
                      <th>P</th>
                    </tr>
                  </thead>
                  <tbody>
                    {card.scorers.map((p, i) => (
                      <tr key={i}>
                        <td>{p.name}</td>
                        <td>{p.gp}</td>
                        <td>{p.goals}</td>
                        <td>{p.assists}</td>
                        <td>{p.points}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </>
            )}
            {card.milestones.length > 0 && (
              <>
                <h3 className={`ngt-lab${card.scorers.length > 0 ? ' ngt-mt' : ''}`}>Milestones</h3>
                {card.milestones.map((m, i) => (
                  <div className="ngt-ms" key={i}>
                    <span>{m.name}</span>
                    <b>{`${String(m.value)} ${m.stat}`}</b>
                  </div>
                ))}
              </>
            )}
          </div>
        )}
      </div>

      <div className="ngt-foot">
        <span>
          {titleName === '' ? 'Record' : `${titleName} record`}{' '}
          <b>{`${String(card.title.record.wins)}-${String(card.title.record.losses)}-${String(card.title.record.otl)}`}</b>
        </span>
        <span>boogeymen.app</span>
      </div>
    </div>
  )
}
