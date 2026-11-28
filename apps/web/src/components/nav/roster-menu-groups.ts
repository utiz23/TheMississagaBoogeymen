import type { RosterMenuMember } from '@eanhl/db/queries'

export interface RosterMenuGroups {
  /** On the current roster ("This season"). */
  current: RosterMenuMember[]
  /** Every other team member with a player page ("Past members"). */
  past: RosterMenuMember[]
}

/**
 * Splits the Roster menu's members into the two groups. Order inside a group
 * is the order the query gave (gamertag A–Z); nobody is dropped or repeated.
 */
export function groupRosterMenu(members: RosterMenuMember[]): RosterMenuGroups {
  const current: RosterMenuMember[] = []
  const past: RosterMenuMember[] = []
  for (const member of members) (member.isCurrent ? current : past).push(member)
  return { current, past }
}
