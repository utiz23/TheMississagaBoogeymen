import test from 'node:test'
import assert from 'node:assert/strict'
import { config } from '../../press/test-fakes.ts'
import { loadPressCook } from './press-cook.ts'

const press = {
  call: () => Promise.reject(new Error('no model call')),
  fetchFacts: () => Promise.reject(new Error('no fact sheet')),
  log: () => undefined,
  now: () => new Date('2026-12-22T04:00:00Z'),
}

void test('press cook wiring: a failed import or build logs one line and gives no cook', async () => {
  const logs: string[] = []
  const log = (m: string): void => {
    logs.push(m)
  }
  // the import of db-store.ts fails
  const noImport = await loadPressCook(press, config('live'), {}, log, () =>
    Promise.reject(new Error('Cannot find module @eanhl/db/queries')),
  )
  assert.equal(noImport, undefined)
  assert.equal(logs.length, 1)
  assert.match(logs[0]!, /^\[press\] \/gm cook is not set up/)
  assert.match(logs[0]!, /Cannot find module/)

  // pressCookDeps throws
  logs.length = 0
  const noBuild = await loadPressCook(press, config('live'), {}, log, () =>
    Promise.resolve({
      pressCookDeps: () => {
        throw new Error('bad wiring')
      },
    }),
  )
  assert.equal(noBuild, undefined)
  assert.equal(logs.length, 1)
  assert.match(logs[0]!, /bad wiring/)
})

void test('press cook wiring: the real module gives the cook deps, nothing logged', async () => {
  const logs: string[] = []
  const cook = await loadPressCook(press, config('live'), { STORY_EDITOR: 'log' }, (m) =>
    logs.push(m),
  )
  assert.equal(cook?.mode, 'log')
  assert.deepEqual(logs, [])
})
