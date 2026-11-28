/**
 * The Roster menu's two groups (roster-menu-groups.ts).
 *
 * Run: node --test apps/web/src/components/nav/roster-menu-groups.test.ts
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import type { RosterMenuMember } from '@eanhl/db/queries'
import { groupRosterMenu } from './roster-menu-groups.ts'

const m = (
  id: number,
  gamertag: string,
  isCurrent: boolean,
  jerseyNumber: number | null = null,
): RosterMenuMember => ({ id, gamertag, jerseyNumber, isCurrent })

void test('current members and past members are split; count is kept', () => {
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
    [13, 12], // no jersey numbers: A-Z by gamertag
  )
  assert.equal(current.length + past.length, members.length)
})

void test('an empty list gives two empty groups', () => {
  assert.deepEqual(groupRosterMenu([]), { current: [], past: [] })
})

void test('each group is sorted by jersey number; no number goes last, A-Z', () => {
  const { current, past } = groupRosterMenu([
    m(1, 'Zed', true),
    m(2, 'Henry', true, 92),
    m(3, 'Camrazz', true),
    m(4, 'Silky', true, 7),
    m(5, 'Joey', true, 71),
    m(6, 'Dup', true, 7),
    m(7, 'Pratt2016', false),
    m(8, 'Old Nine', false, 9),
    m(9, 'Old Three', false, 3),
  ])
  assert.deepEqual(
    current.map((x) => x.gamertag),
    ['Dup', 'Silky', 'Joey', 'Henry', 'Camrazz', 'Zed'],
  )
  assert.deepEqual(
    past.map((x) => x.gamertag),
    ['Old Three', 'Old Nine', 'Pratt2016'],
  )
})
