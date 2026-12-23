// `/gm cook`'s wiring for the press service (press-main.ts). The story editor's db module is
// imported lazily here, inside a try: a failed import or build never stops `press`. Then the router
// starts without `cook`, and `/gm cook` answers that it is not set up.
// Only type imports at the top, so loading this file loads nothing else.
import type { PressConfig } from '../../press/config.ts'
import type { CookDeps } from '../../press/cook.ts'
import type { PressDeps } from '../../press/pass.ts'

type CookModule = { pressCookDeps: typeof import('./db-store.ts').pressCookDeps }

/** The cook deps, or undefined (one log line) when the wiring fails. Never throws. */
export async function loadPressCook(
  deps: Pick<PressDeps, 'call' | 'fetchFacts' | 'log' | 'now'>,
  config: PressConfig,
  env: Record<string, string | undefined>,
  log: (m: string) => void,
  load: () => Promise<CookModule> = () => import('./db-store.ts'),
): Promise<CookDeps | undefined> {
  try {
    const { pressCookDeps } = await load()
    return pressCookDeps(deps, config, env)
  } catch (err: unknown) {
    const why = err instanceof Error ? err.message : String(err)
    log(`[press] /gm cook is not set up: the story editor wiring failed (${why.slice(0, 200)})`)
    return undefined
  }
}
