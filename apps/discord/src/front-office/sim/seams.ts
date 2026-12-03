import { runDeadline, type DeadlineDeps } from '../deadline.ts'
import { scoreOpenGoalsAt } from '../goals-pass.ts'
import type { Step } from './cases.ts'
import type { SimWorld } from './world.ts'

/**
 * Steps and capabilities that other build tasks add to the simulator (plan task F15).
 *
 * The deadline default run (F11) is registered below (`EXTRA_STEPS['deadline']`). Another task
 * adds a step the same way:
 *
 * ```ts
 * EXTRA_STEPS['name'] = async (w, step) => { ...call the real code with w.ms, w.ops, w.clock... }
 * ```
 *
 * `w.ms` is the in-memory store (it implements the same store interface as production), `w.ops`
 * the fake Discord, `w.clock` the movable clock, `w.models` the model, `w.posts` the recorded posts.
 * Registering the step is all that is needed: the cases that say `"needs": ["deadline"]` then run
 * (until then they are reported `not_run`, never `pass`), and `do: "deadline"` in any case works.
 * The simulator's monitor already checks the invariants after the step (I1, I2, I4, the language
 * rules); for the roundup, the cases' own `expect` blocks say what to look for.
 *
 * Any other capability follows the same pattern: add a name here and a case may `need` it.
 */

export type ExtraStep = (w: SimWorld, step: Step) => Promise<void>

/** The registered extra steps by name. */
export const EXTRA_STEPS: Record<string, ExtraStep> = {}

/**
 * The deadline default run (F11): the REAL `runDeadline` over the simulator's store, fake Discord,
 * cap sheet and clock, in live mode. Each step makes a fresh memo, as a second process (or a
 * restart) would, so the once-only guarantee rests on the store and not on the run's memory.
 */
EXTRA_STEPS.deadline = async (w) => {
  const deps: DeadlineDeps = {
    store: w.ms.store,
    ops: w.ops,
    web: w.ms.web,
    config: w.config,
    log: (m) => void w.logs.push(m),
    now: () => w.clock.now(),
    scoreGoals: (at) => scoreOpenGoalsAt(w.goalDeps, at),
  }
  await runDeadline(deps, w.clock.now())
}

/** The capabilities this build of the simulator has. */
export function capabilities(): Set<string> {
  return new Set(Object.keys(EXTRA_STEPS))
}

/** Thrown by a step that has no implementation yet: the case is `not_run`, never `pass`. */
export class NotSupported extends Error {
  readonly capability: string
  constructor(capability: string) {
    super(`the simulator has no "${capability}" step yet`)
    this.name = 'NotSupported'
    this.capability = capability
  }
}

/**
 * Features the design names but the built code does not have. A case that needs one is `not_run`
 * with this reason (a gap in the build, reported to the Lead), never `pass`.
 */
export const MISSING_FEATURES: Record<string, string> = {
  goal_decline:
    'the design lists a `declined` goal status, but F10 has no way for a player to decline a goal (only Accept, a typed counter, or silence until it expires)',
}

export function notRunReason(need: string): string | null {
  const missing = MISSING_FEATURES[need]
  if (missing !== undefined) return `not built: ${missing}`
  return capabilities().has(need)
    ? null
    : `needs "${need}", which this build of the simulator does not have yet (see sim/seams.ts)`
}
