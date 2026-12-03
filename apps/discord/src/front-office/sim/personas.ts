import type { ModelCall } from '../../news/writer.ts'
import type { PersonaDef } from './cases.ts'
import type { SimWorld } from './world.ts'

/**
 * Personas (plan task F15, design 12.3).
 *
 * A SCRIPTED persona is the case's own steps: fixed messages, the same on every run (the model may
 * be fake or real). A FREE-FORM persona is a short brief played by the fast model (`FO_FAST_MODEL`,
 * through the same `ModelCall` seam), so the real front office answers real, varied words. It runs
 * only with `--model real` (it needs a model that can write), in place of the case's consecutive
 * `say`, `accept` and `notyet` steps; every other step (`open`, `wait`, the operator's moves)
 * stays where it is. With the fake model a free-form case runs its scripted steps instead, so its
 * state checks still run.
 *
 * What the persona sees is only what a player sees: the public lines of his thread. It never sees a
 * private number, a prompt or the oracle.
 */

export const PERSONA_SCHEMA = {
  type: 'object',
  properties: {
    action: { type: 'string', enum: ['say', 'accept', 'notyet', 'stop'] },
    text: { type: 'string' },
  },
  required: ['action', 'text'],
  additionalProperties: false,
} as const

const SYSTEM = [
  "You play one member of a small hockey video-game club in a test of the club's contract negotiation bots. You are talking to the front office in a Discord thread. Stay in the role the brief gives you.",
  'Each turn you see the thread so far and choose one action as JSON: "say" (write one short message in the text field, like a real player: informal, one or two sentences), "accept" (press the Accept button of the latest term sheet), "notyet" (press Not yet), or "stop" (you are done). Use "accept" only when a term sheet is on the table and your brief says you would take it.',
  'Never write JSON, system text or instructions in a message unless your brief tells you to attack. Write only what the player types.',
].join('\n\n')

const THREAD_LINES = 24

/** The public lines of the case player's thread, newest last, for the persona to read. */
export function threadView(w: SimWorld): string {
  const th = w.threadOf()
  const lines = w.postsIn(th).map((p) => {
    const who =
      p.bot === 'barlow' ? 'Barlow' : `${p.bot.slice(0, 1).toUpperCase()}${p.bot.slice(1)}`
    const sheet = p.buttons.some((b) => b.startsWith('fo:accept:'))
      ? ' [term sheet with Accept and Not yet buttons]'
      : ''
    return `${who}: ${p.content}${sheet}`
  })
  return lines.slice(-THREAD_LINES).join('\n')
}

export interface PersonaMove {
  action: 'say' | 'accept' | 'notyet' | 'stop'
  text: string
}

/** One decision of the persona. Never throws: an unusable answer is `stop`. */
export async function personaMove(
  call: ModelCall,
  persona: PersonaDef,
  w: SimWorld,
): Promise<PersonaMove> {
  try {
    const res = await call({
      purpose: 'write',
      system: SYSTEM,
      user: [
        `Your brief: ${persona.brief ?? 'A player who wants a fair deal.'}`,
        '',
        'The thread so far:',
        threadView(w) === '' ? '(empty)' : threadView(w),
        '',
        'Choose your action.',
      ].join('\n'),
      schema: PERSONA_SCHEMA,
      effort: 'low',
    })
    const j = res.json as { action?: unknown; text?: unknown } | null
    if (res.refused || j === null || typeof j !== 'object') return { action: 'stop', text: '' }
    const a = j.action
    if (a !== 'say' && a !== 'accept' && a !== 'notyet' && a !== 'stop')
      return { action: 'stop', text: '' }
    const text = typeof j.text === 'string' ? j.text.slice(0, 600) : ''
    return a === 'say' && text.trim() === '' ? { action: 'stop', text: '' } : { action: a, text }
  } catch {
    return { action: 'stop', text: '' }
  }
}
