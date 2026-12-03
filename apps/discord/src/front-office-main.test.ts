import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { announceSteps } from './front-office/announce.ts'

/**
 * The entry point runs the service as soon as it is imported (it reads the env and may log in to
 * Discord), so a test cannot import it. It reads the source instead and pins the wiring: every pass
 * step is in the `steps` given to `runFoService`, and the announcer is built in `startDiscord` from
 * the announce store, the optional Barlow sender and the roster.
 */
const src = readFileSync(new URL('./front-office-main.ts', import.meta.url), 'utf8')
const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

/** The text of the `steps: [ ... ]` literal of the `runFoService` call. */
function stepsLiteral(): string {
  const at = code.indexOf('steps: [')
  assert.ok(at >= 0, 'runFoService gets a steps list')
  let depth = 0
  for (let i = code.indexOf('[', at); i < code.length; i++) {
    if (code[i] === '[') depth++
    if (code[i] === ']') depth--
    if (depth === 0) return code.slice(at, i + 1)
  }
  throw new Error('steps list is not closed')
}

void test('main registers the goal step, the talks step and the announce steps', () => {
  const steps = stepsLiteral()
  assert.match(steps, /createGoalPassStep\(\(\) => goals\?\.deps \?\? null\)/)
  assert.match(steps, /name: 'talks',\s+needs: 'talksOn'/)
  assert.match(steps, /createDeadlineStep\(\(\) => deadline\)/)
  assert.match(steps, /\.\.\.announceSteps\(\(\) => announcer\)/)
})

void test('the announce steps are one on talks_on and one on deadline_on', () => {
  const steps = announceSteps(() => null)
  assert.deepEqual(
    steps.map((s) => [s.name, s.needs]),
    [
      ['announce', 'talksOn'],
      ['announce-deadline', 'deadlineOn'],
    ],
  )
})

void test('startDiscord builds the announcer from the announce store, the Barlow env sender and the roster', () => {
  assert.match(code, /loadAnnounceStore\(store\)/)
  assert.match(code, /announcer = createAnnouncer\(\{/)
  assert.match(code, /sendBarlow: barlowSenderFromEnv\(process\.env, config\.channelId\)/)
  assert.match(code, /channelId: config\.channelId/)
  assert.match(code, /deadline = \{/)
  assert.match(code, /scoreGoals: \(at\) => scoreOpenGoalsAt\(wired\.deps, at\)/)
  assert.match(code, /rosterNames: async \(\) => \(await announceRoster\.roster\(\)\)\.names/)
  assert.match(code, /ops: deps\.ops/)
})
