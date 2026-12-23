// "How the Overall works": the plain-words page behind the Overall on the player page (design point 5,
// docs/superpowers/specs/2026-12-19-overall-and-game-score-design.md). Static text; the recipe numbers
// come from RECIPE_V1 and the profile rules, the test results from the two designs.
import type { Metadata } from 'next'
import type { ReactNode } from 'react'
import {
  ARROW_GAMES,
  ARROW_MIN_GAMES,
  FORM_GAMES,
  FORM_MIN_GAMES,
  RECIPE_V1,
  type Part,
} from '@eanhl/db/skill'
import { BroadcastPanel } from '@/components/ui/broadcast-panel'
import { PART_NAMES, partWeights, percent, positionMixes, scaleValue } from './numbers'

export const metadata: Metadata = { title: 'How the Overall works' }

const R = RECIPE_V1
const MIN_MINUTES = R.minToiSeconds / 60
const PARTS: readonly Part[] = ['offence', 'defence', 'possession']

/** Not exported by the section's display rules (apps/web/src/lib/overall/section-model.ts, STEADY). */
const STEADY_PERCENT = 8

interface Question {
  id: string
  heading: string
  body: ReactNode
}

function WeightTable({ part }: { part: Part }) {
  return (
    <table className="w-full max-w-sm border-collapse text-[15px]">
      <caption className="pb-2 text-left font-condensed text-sm font-bold uppercase tracking-[0.1em] text-fg-1">
        {PART_NAMES[part]}
      </caption>
      <tbody>
        {partWeights(R, part).map((row) => (
          <tr key={row.name} className="border-t border-border-subtle">
            <th scope="row" className="py-1.5 pr-4 text-left font-normal text-fg-2">
              {row.name}
              {row.against ? <span className="text-fg-4"> (counts against)</span> : null}
            </th>
            <td className="tabular py-1.5 text-right font-condensed font-bold text-fg-1">
              {row.weight}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

function MixTable() {
  return (
    <table className="w-full max-w-lg border-collapse text-[15px]">
      <thead>
        <tr>
          <th scope="col" className="pb-2 text-left">
            <span className="sr-only">Position</span>
          </th>
          {PARTS.map((part) => (
            <th
              key={part}
              scope="col"
              className="pb-2 text-right font-condensed text-sm font-bold uppercase tracking-[0.1em] text-fg-1"
            >
              {PART_NAMES[part]}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {positionMixes(R).map((row) => (
          <tr key={row.position} className="border-t border-border-subtle">
            <th scope="row" className="py-1.5 pr-4 text-left font-normal text-fg-2">
              {row.position}
            </th>
            {PARTS.map((part) => (
              <td
                key={part}
                className="tabular py-1.5 text-right font-condensed font-bold text-fg-1"
              >
                {row.parts[part]}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  )
}

const QUESTIONS: readonly Question[] = [
  {
    id: 'seventy',
    heading: 'What does 70 mean?',
    body: (
      <>
        <p>
          70 is the average opponent at your position. Centres are compared with the centres we play
          against, wingers with wingers, defencemen with defencemen. These opponents are the skaters
          we played in 6s games of the same game title, with {MIN_MINUTES} minutes or more on the
          ice. Drop-in players on the other team count too.
        </p>
        <p>
          The scale runs from {R.scale.min} to {R.scale.max}. A step is the usual spread between
          opponents in a stat (the standard deviation). One step above the average opponent is worth{' '}
          {R.scale.perStep} points. So {scaleValue(R, 1)} is one step above the average, and{' '}
          {scaleValue(R, -1)} is one step below.
        </p>
        <p>
          Example: a part at 84 is &ldquo;70 average +14&rdquo;. On the player page, the drop-down
          under a score shows which stats gave those 14 points.
        </p>
        <p>Each game title has its own Overall. Games in one title do not count in another.</p>
      </>
    ),
  },
  {
    id: 'parts',
    heading: 'What is in each part?',
    body: (
      <>
        <p>
          Each part mixes some stats. For each game, the site compares each stat with the average
          opponent at your position, in steps. Goals, assists and the other counts are per 60
          minutes, so a short game and a long game compare fairly. EA&rsquo;s two ratings are used
          as they are. No stat counts more than {R.cap} steps above or below the average in one
          game.
        </p>
        <p>
          The steps are added with the weights below. Then each part is put on the same spread
          again, so the three parts have the same size.
        </p>
        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {PARTS.map((part) => (
            <WeightTable key={part} part={part} />
          ))}
        </div>
        <p>
          Giveaways per puck minute is your giveaways for each minute you have the puck. More
          giveaways lower Possession. In a game with few passes or little time with the puck, pass %
          and giveaways per puck minute are pulled toward a normal value, so one odd game does not
          count too much.
        </p>
      </>
    ),
  },
  {
    id: 'left-out',
    heading: 'Why are hits and plus-minus left out?',
    body: (
      <>
        <p>
          Hits, plus-minus, penalties and faceoffs are not in the parts, so they are not in the
          Overall. They still count a little in the game score.
        </p>
        <p>
          Plus-minus is a team number. It shows what the players on the ice did together, not what
          you did.
        </p>
        <p>
          A hit shows how you play, not if the play worked. Defence counts what a play wins:
          takeaways, interceptions and blocked shots.
        </p>
        <p>EA&rsquo;s teamplay rating is mostly hits and faceoffs, so it is left out too.</p>
      </>
    ),
  },
  {
    id: 'twenty-games',
    heading: `Why does the Overall need ${String(R.minGames.main)} games?`,
    body: (
      <>
        <p>
          A counted game is a finished 6s club game where you played {MIN_MINUTES} minutes or more.
          3s games and DNF games do not count. Only team members get an Overall.
        </p>
        <p>
          A few games can mislead: a hot week can look like skill. So the Overall and the rank start
          at {R.minGames.main} counted games. In our tests on 2026-12-19, a draft of the Overall
          told our regular players apart well after about 8 games. {R.minGames.main} is more than
          twice that, so nobody is judged on a few nights.
        </p>
        <p>
          The Overall also moves slowly on purpose. At each position, your games are averaged
          together with {R.priorGames} pretend games of an average opponent. After {R.priorGames}{' '}
          games at a position, your own games and the pretend games weigh the same. The more you
          play, the less the pretend games count. All games of a title count the same: an old game
          counts as much as last night&rsquo;s.
        </p>
        <p>
          A position needs {R.minGames.position} games before its own number shows. Those games
          still count in the main Overall. The main Overall mixes your positions by the number of
          games you played at each.
        </p>
      </>
    ),
  },
  {
    id: 'shared-rank',
    heading: 'What does a shared rank mean?',
    body: (
      <>
        <p>
          A shared rank means the numbers are too close to tell the players apart. The page shows it
          as &ldquo;1ST · SHARED&rdquo;, and the next rank skips a place: 1, 1, 3.
        </p>
        <p>
          The site goes down the list from the top. Each player shares the rank of the group above,
          unless the site is at least {percent(R.rank.sure)} sure that the player is below the best
          player in that group.
        </p>
        <p>
          To get that chance, the site makes {R.rank.draws} new seasons for each player. Each new
          season picks games at random from the player&rsquo;s own counted games, and a game can be
          picked more than once. When the player is below the best player of the group in at least{' '}
          {percent(R.rank.sure)} of these seasons, the player gets a rank of their own.
        </p>
        <p>
          The random picks are the same every time, so the same games always give the same ranks.
        </p>
      </>
    ),
  },
  {
    id: 'arrow',
    heading: 'What does the arrow mean?',
    body: (
      <>
        <p>
          The arrow compares your Overall now with your Overall {ARROW_GAMES} counted games ago. The
          change is the difference between the two whole numbers. Example: {ARROW_GAMES} counted
          games ago your Overall was 85, and now it is 87. The arrow shows ▲2. A drop shows ▼.
        </p>
        <p>No change: no arrow. Under {ARROW_MIN_GAMES} counted games: no arrow.</p>
      </>
    ),
  },
  {
    id: 'form',
    heading: 'What does Form show?',
    body: (
      <>
        <p>
          Form starts at {FORM_MIN_GAMES} counted games. It compares your last {FORM_GAMES} games
          with your season:
        </p>
        <ul className="list-disc space-y-2 pl-5">
          <li>your Overall and each part before these {FORM_GAMES} games, and now</li>
          <li>the positions you played in these {FORM_GAMES} games</li>
          <li>
            your stats in these {FORM_GAMES} games next to your season stats. The season is all your
            counted games in this title, the last {FORM_GAMES} too.
          </li>
        </ul>
        <p>
          A stat is steady when its value in the last {FORM_GAMES} games is within {STEADY_PERCENT}%
          of its season value. For giveaways per puck minute, lower is better. A position change can
          explain a jump: wing is easier than centre.
        </p>
      </>
    ),
  },
  {
    id: 'mix',
    heading: 'How are the three parts mixed?',
    body: (
      <>
        <p>Each position has its own mix of the three parts:</p>
        <MixTable />
        <p>
          The mix for each position is fixed. It is the same for every player and does not change
          during the season. A new mix would be a new version, and every game would be calculated
          again.
        </p>
        <p>
          On 2026-12-21 we tried eight mixes: version 1 and seven others. The top 4 stayed the same
          under all eight.
        </p>
      </>
    ),
  },
  {
    id: 'centre',
    heading: 'Is centre harder than wing?',
    body: (
      <>
        <p>
          Yes. The same player scores about 4 points lower at centre than on the wing. Most of the
          gap is in Offence. In Defence, a centre scores a little higher than a winger.
        </p>
        <p>
          Version 1 does not correct for this. We tested one correction for everybody, and it did
          not predict how each player&rsquo;s positions differ. So the Positions tab on the player
          page shows your number at each position.
        </p>
      </>
    ),
  },
  {
    id: 'ea-ratings',
    heading: 'Why does the Overall use EA’s ratings?',
    body: (
      <>
        <p>
          Offence and Defence each use one of EA&rsquo;s own ratings. EA&rsquo;s offence rating is{' '}
          {percent(R.weights.offence.eaOffence ?? 0)} of Offence, and EA&rsquo;s defence rating is{' '}
          {percent(R.weights.defence.eaDefence ?? 0)} of Defence. Together they are about 30% of the
          Overall. EA does not explain how it makes these ratings.
        </p>
        <p>
          On 2026-12-21 we tested the Overall without them. The order of the players hardly changed.
          But the Overall followed goal difference less closely and changed more from game to game.
          So the ratings stay in version 1.
        </p>
      </>
    ),
  },
  {
    id: 'other-sites',
    heading: 'Can I compare my Overall with other sites?',
    body: (
      <p>
        No. Our 70 is the average opponent we played, at your position, in this game title. Other
        sites use other scales, other opponents and other weights, so their numbers mean something
        else. Use the Overall to compare teammates.
      </p>
    ),
  },
]

export default function OverallHowItWorksPage() {
  return (
    <article aria-labelledby="overall-title" className="space-y-8">
      <BroadcastPanel className="px-6 py-8 nav:px-10 nav:py-10">
        <p className="font-condensed text-xs font-semibold uppercase tracking-[0.24em] text-fg-4">
          Overall · version 1
        </p>
        <h1
          id="overall-title"
          className="mt-2 font-condensed text-4xl font-black uppercase leading-[0.95] tracking-[0.02em] text-fg-1 sm:text-5xl nav:text-[56px]"
        >
          How the Overall works
        </h1>
        <p className="mt-5 max-w-[70ch] text-[15px] leading-[1.65] text-fg-2">
          The Overall rates a skater on three parts: Offence, Defence and Possession. Each part
          compares you with the opponents we play, at your position. Goalies have no Overall.
        </p>
      </BroadcastPanel>

      <nav
        aria-labelledby="overall-contents"
        className="border border-border bg-surface p-5 nav:p-6"
      >
        <p
          id="overall-contents"
          className="font-condensed text-[11px] font-semibold uppercase tracking-[0.22em] text-fg-4"
        >
          Questions
        </p>
        <ol className="mt-3 grid grid-cols-1 gap-x-6 gap-y-2 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
          {QUESTIONS.map((q) => (
            <li key={q.id}>
              <a
                href={`#${q.id}`}
                className="font-condensed text-xs font-bold uppercase tracking-[0.1em] text-fg-3 transition-colors hover:text-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
              >
                {q.heading}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <div className="border-t border-border pt-2">
        {QUESTIONS.map((q) => (
          <section
            key={q.id}
            id={q.id}
            aria-labelledby={`${q.id}-heading`}
            className="scroll-mt-24 border-b border-border-subtle py-7 last:border-b-0"
          >
            <h2
              id={`${q.id}-heading`}
              className="font-condensed text-lg font-bold uppercase tracking-[0.08em] text-fg-1"
            >
              {q.heading}
            </h2>
            <div className="mt-3 max-w-[70ch] space-y-4 text-[15px] leading-[1.65] text-fg-2">
              {q.body}
            </div>
          </section>
        ))}
      </div>
    </article>
  )
}
