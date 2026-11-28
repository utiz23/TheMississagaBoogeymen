import type { RosterMenuMember } from '@eanhl/db/queries'

export interface RosterMenuGroups {
  /** On the current roster ("This season"). */
  current: RosterMenuMember[]
  /** Every other team member with a player page ("Past members"). */
  past: RosterMenuMember[]
}

/**
 * Jersey number, lowest first. Players without a number go last, A–Z by
 * gamertag (as do players with the same number).
 */
export function compareRosterMenuMembers(a: RosterMenuMember, b: RosterMenuMember): number {
  if (a.jerseyNumber !== b.jerseyNumber) {
    if (a.jerseyNumber === null) return 1
    if (b.jerseyNumber === null) return -1
    return a.jerseyNumber - b.jerseyNumber
  }
  return a.gamertag.toLowerCase().localeCompare(b.gamertag.toLowerCase())
}

/**
 * Splits the Roster menu's members into the two groups and sorts each by
 * `compareRosterMenuMembers`. Nobody is dropped or repeated.
 */
export function groupRosterMenu(members: RosterMenuMember[]): RosterMenuGroups {
  const current: RosterMenuMember[] = []
  const past: RosterMenuMember[] = []
  for (const member of members) (member.isCurrent ? current : past).push(member)
  return {
    current: current.sort(compareRosterMenuMembers),
    past: past.sort(compareRosterMenuMembers),
  }
}
