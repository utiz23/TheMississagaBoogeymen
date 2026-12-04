import { loadAdminHubStatus } from '@eanhl/db/queries'
import { monthlyLimitUsd } from '@/lib/news/admin-display'
import {
  buildDeadline,
  buildLastGame,
  buildNeeds,
  buildSpend,
  buildSwitches,
  type DeadlineView,
  type LastGameView,
  type NeedsView,
  type SpendView,
  type StatusItem,
} from './model'

export interface HubView {
  needs: NeedsView
  switches: StatusItem[]
  spend: SpendView
  lastGame: LastGameView
  deadline: DeadlineView
}

/** Reads every panel (read only, each on its own) and shapes the hub. Never throws. */
export async function loadHubView(now: Date): Promise<HubView> {
  const s = await loadAdminHubStatus(now)
  // eslint-disable-next-line @typescript-eslint/dot-notation -- tsc needs brackets for process.env
  const limit = monthlyLimitUsd(process.env['NEWS_MONTHLY_LIMIT_USD'])
  return {
    needs: buildNeeds(s, now),
    switches: buildSwitches(s),
    spend: buildSpend(s.aiSpendUsd, limit),
    lastGame: buildLastGame(s.lastGame, now),
    deadline: buildDeadline(s.deadline, now),
  }
}
