import type { PressBoxActor } from '@eanhl/db/queries'

/**
 * The "memory to writers" master switch of the Press Box (bot memory, step 1), written so a test
 * can drive it (the server action in `memory-actions.ts` passes the real admin check and the real
 * query). The rule that matters, as in the other Press Box actions: `requireAdmin` runs first,
 * before anything else, and the change goes through one query that writes its audit line in the
 * same transaction. The switch is OFF by default; only the admin turns it on.
 */
export interface MemorySwitchDeps {
  /** The admin check: throws (a redirect) when the caller is not the admin. */
  requireAdmin(): Promise<PressBoxActor>
  now(): Date
  setMemoryToWritersWithAudit(args: { on: boolean; actor: PressBoxActor; now: Date }): Promise<void>
}

export type MemorySwitchNotice =
  | { ok: true; code: 'mem_on' | 'mem_off' }
  | { ok: false; code: 'bad_input' }

export async function setMemoryBox(
  form: FormData,
  deps: MemorySwitchDeps,
): Promise<MemorySwitchNotice> {
  const actor = await deps.requireAdmin()
  const raw = form.get('on')
  if (raw !== '1' && raw !== '0') return { ok: false, code: 'bad_input' }
  const on = raw === '1'
  await deps.setMemoryToWritersWithAudit({ on, actor, now: deps.now() })
  return { ok: true, code: on ? 'mem_on' : 'mem_off' }
}

/** What the memory page says for each notice (fixed text only: nothing from the request is echoed). */
export const MEMORY_NOTICE_TEXT: Readonly<Record<string, string>> = {
  mem_on:
    'Memory to writers is ON. From the next post, article, scrum, interview or reply, the reporters get the cards and storylines on this page.',
  mem_off: 'Memory to writers is OFF. Every writer prompt is exactly as it was before memory.',
  bad_input: 'Nothing changed: the form was not complete.',
}

export function memoryNoticeFromQuery(value: string | undefined): string | null {
  return value !== undefined && Object.prototype.hasOwnProperty.call(MEMORY_NOTICE_TEXT, value)
    ? value
    : null
}
