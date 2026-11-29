import test from 'node:test'
import assert from 'node:assert/strict'
import type {
  AbsenceInput,
  CountedGame,
  DeriveContext,
  MemoryEvent,
  MemoryEventDraft,
  MemoryStoryline,
  ReconcilePlan,
} from '@eanhl/db/news'
import { memoryPassEnabled, runMemoryPass, type MemoryStore } from './pass.ts'

const NOW = new Date('2026-11-29T18:00:00Z')
const game = (id: number, iso: string): CountedGame => ({ matchId: id, playedAt: new Date(iso) })

// Club plays every few days; Player A (id 1) stopped on 11-05, Player B (id 2) kept playing,
// Player C (id 3, "out") stopped on 11-04.
const clubGames = [
  game(1, '2026-11-01T20:00:00-07:00'),
  game(2, '2026-11-04T20:00:00-07:00'),
  game(3, '2026-11-05T20:00:00-07:00'),
  game(4, '2026-11-15T20:00:00-07:00'),
  game(5, '2026-11-25T20:00:00-07:00'),
]
const absenceInput: AbsenceInput = {
  now: NOW,
  gameTitleId: 1,
  clubGames,
  members: [
    { playerId: 1, name: 'Player A', games: [clubGames[0]!, clubGames[2]!] },
    { playerId: 2, name: 'Player B', games: clubGames },
    { playerId: 3, name: 'Player C', games: [clubGames[0]!, clubGames[1]!] },
  ],
}
const ctx: DeriveContext = {
  now: NOW,
  currentSeasonIndex: 3,
  currentSeasonEndsAt: new Date('2027-01-10T00:00:00Z'),
  approvedContractIds: new Set(),
  clubGameTimes: clubGames.map((g) => g.playedAt),
  gmPin: null,
}

class FakeStore implements MemoryStore {
  events: MemoryEvent[] = []
  storylines: MemoryStoryline[] = []
  writes = 0
  failWrites = false
  failFinals = false
  failContext = false
  levels = new Map<number, 'full' | 'easy' | 'out'>([[3, 'out']])
  private nextId = 1

  finalsSince(): Promise<Date> {
    return Promise.resolve(new Date('2026-10-01T00:00:00Z'))
  }
  loadAbsenceInput(): Promise<AbsenceInput | null> {
    return Promise.resolve(absenceInput)
  }
  loadClubFinalsInputs(): Promise<[]> {
    return this.failFinals ? Promise.reject(new Error('finals read failed')) : Promise.resolve([])
  }
  loadContractYearInputs(): Promise<[]> {
    return Promise.resolve([])
  }
  loadFeudInputs(): Promise<{ rows: []; openFeuds: [] }> {
    return Promise.resolve({ rows: [], openFeuds: [] })
  }
  loadGmNoteInputs(): Promise<[]> {
    return Promise.resolve([])
  }
  loadDeriveContext(): Promise<DeriveContext> {
    return this.failContext ? Promise.reject(new Error('context failed')) : Promise.resolve(ctx)
  }
  loadPressLevels(): Promise<Map<number, 'full' | 'easy' | 'out'>> {
    return Promise.resolve(this.levels)
  }
  private guard(): void {
    this.writes++
    if (this.failWrites) throw new Error('write in a dry run')
  }
  insertMemoryEvents(drafts: MemoryEventDraft[]): Promise<{ inserted: number; existing: number }> {
    this.guard()
    let inserted = 0
    for (const d of drafts) {
      if (this.events.some((e) => e.dedupeKey === d.dedupeKey)) continue
      this.events.push({ ...d, id: this.nextId++ })
      inserted++
    }
    return Promise.resolve({ inserted, existing: drafts.length - inserted })
  }
  listMemoryEvents(): Promise<MemoryEvent[]> {
    return Promise.resolve([...this.events])
  }
  listMemoryStorylines(): Promise<MemoryStoryline[]> {
    return Promise.resolve([...this.storylines])
  }
  applyStorylinePlan(
    plan: ReconcilePlan,
    ids: ReadonlyMap<string, number>,
  ): Promise<{ upserted: number; resolved: number }> {
    this.guard()
    let upserted = 0
    for (const d of plan.upserts) {
      const at = this.storylines.findIndex((s) => s.dedupeKey === d.dedupeKey)
      const row: MemoryStoryline = {
        ...d,
        id: at >= 0 ? this.storylines[at]!.id : this.nextId++,
        eventIds: d.eventKeys.flatMap((k) => (ids.has(k) ? [ids.get(k)!] : [])),
        resolvedAt: d.status === 'resolved' ? NOW : null,
        closedByGm: at >= 0 ? this.storylines[at]!.closedByGm : false,
        gmPriority: at >= 0 ? this.storylines[at]!.gmPriority : d.kind === 'gm' ? 2 : 0,
      }
      if (at >= 0) {
        if (this.storylines[at]!.closedByGm) continue
        this.storylines[at] = row
      } else this.storylines.push(row)
      upserted++
    }
    let resolved = 0
    for (const r of plan.resolve) {
      const s = this.storylines.find((x) => x.dedupeKey === r.dedupeKey)
      if (!s || s.closedByGm || s.status === 'resolved') continue
      s.status = 'resolved'
      s.resolvedAt = r.resolvedAt
      s.ageOutAt = r.ageOutAt
      resolved++
    }
    return Promise.resolve({ upserted, resolved })
  }
}

const deps = (store: MemoryStore, dryRun = false) => ({
  now: () => NOW,
  log: () => undefined,
  store,
  dryRun,
})

void test('memoryPassEnabled: only "1" turns the pass on', () => {
  assert.equal(memoryPassEnabled({ NEWS_MEMORY_PASS: '1' }), true)
  assert.equal(memoryPassEnabled({}), false)
  assert.equal(memoryPassEnabled({ NEWS_MEMORY_PASS: '0' }), false)
  assert.equal(memoryPassEnabled({ NEWS_MEMORY_PASS: 'true' }), false)
})

void test('first pass writes an absence event and storyline; a second pass changes nothing', async () => {
  const store = new FakeStore()
  const first = await runMemoryPass(deps(store))
  assert.ok(first.events.inserted > 0, 'first pass inserts events')
  assert.ok(first.storylines.upserted > 0, 'first pass upserts storylines')
  assert.ok(store.storylines.some((s) => s.kind === 'absence' && s.subjectPlayerIds[0] === 1))
  const second = await runMemoryPass(deps(store))
  assert.equal(second.events.inserted, 0)
  assert.equal(second.storylines.upserted, 0)
  assert.equal(second.storylines.resolved, 0)
})

void test('a press-"out" member gets no event and no storyline', async () => {
  const store = new FakeStore()
  const report = await runMemoryPass(deps(store))
  assert.ok(report.skippedOut > 0)
  assert.ok(!store.events.some((e) => e.subjectPlayerIds.includes(3)))
  assert.ok(!store.storylines.some((s) => s.subjectPlayerIds.includes(3)))
})

void test('a storyline the GM closed is never written again', async () => {
  const store = new FakeStore()
  await runMemoryPass(deps(store))
  const row = store.storylines.find((s) => s.kind === 'absence')!
  row.closedByGm = true
  const before = JSON.stringify(row)
  const report = await runMemoryPass(deps(store))
  assert.equal(report.storylines.upserted, 0)
  assert.equal(JSON.stringify(store.storylines.find((s) => s.id === row.id)), before)
})

void test('dry run writes nothing (the fake throws on any write) but reports what it would do', async () => {
  const store = new FakeStore()
  store.failWrites = true
  const report = await runMemoryPass(deps(store, true))
  assert.equal(store.writes, 0)
  assert.ok(report.events.found > 0)
  assert.ok(report.events.inserted > 0, 'would insert')
  assert.ok(report.storylines.upserted > 0, 'would upsert')
  assert.equal(store.events.length, 0)
})

void test('one failing source does not stop the others, and the report names it', async () => {
  const store = new FakeStore()
  store.failFinals = true
  const report = await runMemoryPass(deps(store))
  assert.ok(report.events.inserted > 0)
  assert.ok(report.failures.some((f) => f.includes('club finals')))
})

void test('a failed derive context skips the whole pass: nothing is written', async () => {
  const store = new FakeStore()
  store.failContext = true
  const report = await runMemoryPass(deps(store))
  assert.equal(store.writes, 0)
  assert.equal(report.events.inserted, 0)
  assert.ok(report.failures.some((f) => f.includes('context')))
})

void test('the pass never throws into the loop', async () => {
  const store = new FakeStore()
  store.insertMemoryEvents = () => Promise.reject(new Error('db down'))
  const report = await runMemoryPass(deps(store))
  assert.ok(report.failures.length > 0)
})
