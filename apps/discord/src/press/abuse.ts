import { REPORTERS, type NewsFactsResponse, type ReporterId } from '@eanhl/db/news'
import { NEWS_RULES_VERSION } from '../news/rules-version.ts'
import type { NewNewsItem } from '@eanhl/db/queries'
import { condemnationBody, condemnationWriter, writeCondemnation } from '../news/condemnation.ts'
import { articleSlug } from '../news/messages.ts'
import type { PressConfig } from './config.ts'
import type { Insult } from './hard-lines.ts'
import type { PressDeps, PressStore } from './pass.ts'
import { pressRecorder } from './question.ts'
import { extrasBudgetLeft } from './rules.ts'

/**
 * Graded reactions to abuse aimed at a reporter CHARACTER (operator 2026-11-29).
 *
 * The three tiers come from the screen (`Insult`, hard-lines.ts): mild = banter (the reporter is
 * amused, as before), strong = harsh personal abuse (a cooler reply, a bigger drop), severe = over
 * the line (one firm condemnation reply, one condemnation article, the relationship drops hard).
 *
 * What stays OFF-LIMITS and silent, whatever happens here: slurs, hate against a group, threats or harm
 * wishes against real people (teammates, family, anyone outside the fictional cast), private matters.
 * Those never reach this file: the screen returns `offLimits` for them.
 *
 * Code rules in this file (in memory, per process; a restart forgets them):
 * - repeated harsh abuse escalates: the third strong (or worse) message of one member within an hour
 *   is graded as tier 3;
 * - at most one condemnation article per member per night; none for a member at press level "easy"
 *   (that member gets the reply only).
 */

export const ABUSE_REPEAT_LIMIT = 3
export const ABUSE_REPEAT_WINDOW_MS = 3_600_000

interface Ledger {
  /** Member -> times of their strong or severe messages in the window. */
  harsh: Map<number, number[]>
  /** `playerId:night` of condemnation articles written or being written. */
  written: Set<string>
}

const ledgers = new WeakMap<PressDeps, Ledger>()

function ledgerOf(deps: PressDeps): Ledger {
  let l = ledgers.get(deps)
  if (l === undefined) {
    l = { harsh: new Map(), written: new Set() }
    ledgers.set(deps, l)
  }
  return l
}

/**
 * The tier of a graded message after the repeat rule. A strong or severe message is counted; the
 * third one in an hour is severe. Mild and none pass through.
 */
export function gradeInsult(deps: PressDeps, playerId: number, insult: Insult): Insult {
  if (insult !== 'strong' && insult !== 'severe') return insult
  const l = ledgerOf(deps)
  const now = deps.now().getTime()
  const times = (l.harsh.get(playerId) ?? []).filter((t) => now - t < ABUSE_REPEAT_WINDOW_MS)
  times.push(now)
  l.harsh.set(playerId, times)
  return times.length >= ABUSE_REPEAT_LIMIT ? 'severe' : insult
}

/** What the reply writer is told: the tier, or nothing for banter. */
export function abuseTier(insult: Insult): 'strong' | 'severe' | undefined {
  return insult === 'strong' || insult === 'severe' ? insult : undefined
}

/** The store methods the condemnation article needs; a store without them runs no article. */
export interface AbuseStore {
  insertNewsItem(item: NewNewsItem): Promise<number>
}

export function abuseStoreOf(store: PressStore): (PressStore & AbuseStore) | null {
  const s = store as PressStore & Partial<AbuseStore>
  return typeof s.insertNewsItem === 'function' ? (store as PressStore & AbuseStore) : null
}

const reason = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/**
 * After a tier-3 reply was sent: writes and stores ONE condemnation article for this member and
 * night, when the rules allow it. Never throws; every skip is one log line (no message text).
 * A real article waits for the news service's delivery pass (`sendAfter` = now); a trial one is a
 * test row and is never sent.
 */
export async function maybeCondemnationWire(
  deps: PressDeps,
  config: Pick<PressConfig, 'monthlyLimitUsd' | 'mode'>,
  args: {
    store: PressStore
    playerId: number
    player: string
    pressLevel: 'full' | 'easy'
    /** The reporter the abuse was aimed at. */
    target: ReporterId
    night: string
    facts: NewsFactsResponse
    /** The teammate's message: only for the code check, never shown to the model, never stored. */
    source: string
    isTest: boolean
    log: (m: string) => void
  },
): Promise<'written' | 'skipped'> {
  const skip = (why: string): 'skipped' => {
    args.log(`[press] abuse: no condemnation article (${why})`)
    return 'skipped'
  }
  if (args.pressLevel !== 'full') return skip('press level is not "full"')
  const st = abuseStoreOf(args.store)
  if (st === null) return skip('no store for it')
  const key = `${String(args.playerId)}:${args.night}`
  const l = ledgerOf(deps)
  if (l.written.has(key)) return skip('one a night per member')
  try {
    if (!extrasBudgetLeft(await st.monthNewsSpendUsd(deps.now()), config.monthlyLimitUsd)) {
      return skip('the extras budget is spent')
    }
    // Claimed before the write: one at a time, and a second tier-3 message cannot start another.
    l.written.add(key)
    const written = await writeCondemnation(
      deps.call,
      {
        facts: args.facts.facts,
        forbiddenNames: args.facts.forbiddenNames,
        writer: condemnationWriter(args.target),
        target: args.target,
        player: args.player,
        source: args.source,
      },
      pressRecorder(st),
    )
    if (!written.ok) {
      l.written.delete(key)
      return skip(`write failed: ${written.reason.slice(0, 200)}`)
    }
    const piece = written.piece
    const writer = condemnationWriter(args.target)
    const now = deps.now()
    const id = await st.insertNewsItem({
      kind: 'article',
      reporter: writer,
      night: args.night,
      // One per member and night: the slug is unique, so a second insert (after a restart) fails.
      slug: articleSlug(`conduct-${args.night}-p${String(args.playerId)}`, ''),
      headline: piece.headline,
      dek: piece.dek,
      body: condemnationBody(piece),
      summary: piece.dek,
      mentions: [{ name: args.player, playerId: args.playerId }],
      facts: args.facts.facts,
      rulesVersion: NEWS_RULES_VERSION,
      isTest: args.isTest,
      sendAfter: args.isTest ? null : now,
    })
    args.log(
      `[press] abuse: condemnation article written by ${REPORTERS[writer].name} (item ${String(id)})`,
    )
    return 'written'
  } catch (err: unknown) {
    // A unique-slug clash means one already exists for this member and night: keep the claim.
    // Any other failure frees the night for a later try.
    if (!/unique|duplicate/i.test(reason(err))) l.written.delete(key)
    return skip(`store failed: ${reason(err).slice(0, 200)}`)
  }
}
