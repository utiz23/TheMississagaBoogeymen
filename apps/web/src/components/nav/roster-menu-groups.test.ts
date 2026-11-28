/**
 * The Roster menu's two groups (roster-menu-groups.ts).
 *
 * Run: node --test apps/web/src/components/nav/roster-menu-groups.test.ts
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { RosterMenuMember } from '@eanhl/db/queries'
import { groupRosterMenu } from './roster-menu-groups.ts'

const m = (id: number, gamertag: string, isCurrent: boolean): RosterMenuMember => ({
  id,
  gamertag,
  jerseyNumber: null,
  isCurrent,
})

void test('current members and past members are split; order and count are kept', () => {
  const members = [
    m(2, 'Silkyjoker85', true),
    m(5, 'Stick Menace', true),
    m(12, 'Pratt2016', false),
    m(13, 'joseph4577', false),
  ]
  const { current, past } = groupRosterMenu(members)
  assert.deepEqual(
    current.map((x) => x.id),
    [2, 5],
  )
  assert.deepEqual(
    past.map((x) => x.id),
    [12, 13],
  )
  assert.equal(current.length + past.length, members.length)
})

void test('an empty list gives two empty groups', () => {
  assert.deepEqual(groupRosterMenu([]), { current: [], past: [] })
})
