import { REPORTERS } from '@eanhl/db/news'
import type { ModelCall } from '../news/writer.ts'
import {
  MEDIA_LINE_SCHEMA,
  mediaFoSystem,
  mediaReporterSystem,
  mediaRewritePrompt,
  mediaUserPrompt,
  parseMediaLine,
  type SceneSoFar,
  type SceneStep,
} from './media-prompts.ts'
import {
  answerProblems,
  answerTemplate,
  planScene,
  questionProblems,
  questionTemplate,
  sceneTitle,
  type MediaProblem,
  type SceneRefusal,
  type SceneRequest,
} from './media-scene.ts'
import type { FoCall, SpendVerdict } from './spend.ts'
import { FO_VOICES } from './voices.ts'

/**
 * The scene writer (task press-fo-media): the question, the answer, at most one follow-up and its
 * answer. Each line is one model call, the code checks of media-scene.ts, and ONE rewrite on a
 * failed check (`MEDIA_MAX_WRITES`). A line that still fails becomes the fixed line of its step
 * (a question or an answer) or is dropped (a follow-up: the scene just ends). The whole scene is
 * written BEFORE anything is posted, so a failure never leaves half a scene in the channel.
 *
 * No scene at all when: the plan refuses it (Dot, a "Leave me out" player, Hal off a big moment),
 * or the very first call cannot be made (spend stop, model down). The spend gate is asked before
 * EVERY call and every finished call is recorded (kind `announce`: the front office's monthly
 * kind with no talk id). Never throws.
 */

export const MEDIA_MAX_WRITES = 2
export const MEDIA_WRITE_ESTIMATE_USD = 0.03

export interface SceneLine {
  step: SceneStep
  role: 'reporter' | 'fo'
  /** The bot that posts it: a reporter id or a front office id. */
  bot: string
  text: string
  source: 'model' | 'template'
}

export type SceneResult =
  | { ok: true; title: string; lines: SceneLine[]; usd: number }
  | { ok: false; why: SceneRefusal | 'spend_stop' | 'model_error'; usd: number }

export interface WriteSceneArgs {
  req: SceneRequest
  call: ModelCall
  gate: (estimateUsd: number) => Promise<SpendVerdict>
  /** `foRecorder(store)`: the two usage rows of one call; returns its cost. */
  record: (call: FoCall) => Promise<number>
  /** Every club member's name: a line may name none but the scene's player. */
  rosterNames?: readonly string[]
}

type Stop = 'spend_stop' | 'model_error'
type StepOut = { text: string; source: 'model' } | { text: null; why: Stop | 'bad_lines' | 'skip' }

export async function writeScene(args: WriteSceneArgs): Promise<SceneResult> {
  const { req } = args
  const plan = planScene(req)
  if (!plan.ok) return { ok: false, why: plan.why, usd: 0 }
  const roster = args.rosterNames ?? []
  let usd = 0
  const soFar: SceneSoFar[] = []
  const reporterName = REPORTERS[req.reporter].name
  const foName = FO_VOICES[req.who].name

  async function step(s: SceneStep): Promise<StepOut> {
    const reporterStep = s === 'question' || s === 'followup'
    const system = reporterStep ? mediaReporterSystem(req) : mediaFoSystem(req)
    const user = mediaUserPrompt(s, req, soFar)
    const check = (t: string): MediaProblem[] =>
      reporterStep ? questionProblems(t, req, roster) : answerProblems(t, req, roster)
    let problems: string[] = []
    for (let attempt = 0; attempt < MEDIA_MAX_WRITES; attempt++) {
      const verdict = await args
        .gate(MEDIA_WRITE_ESTIMATE_USD)
        .catch((): SpendVerdict => ({ ok: false, reason: 'unreadable' }))
      if (!verdict.ok) return { text: null, why: 'spend_stop' }
      let res: Awaited<ReturnType<ModelCall>>
      try {
        res = await args.call({
          purpose: 'write',
          system,
          user: attempt === 0 ? user : mediaRewritePrompt(user, problems),
          schema: MEDIA_LINE_SCHEMA,
          effort: 'medium',
        })
      } catch {
        return { text: null, why: 'model_error' }
      }
      try {
        usd += await args.record({
          kind: 'announce',
          refId: null,
          purpose: 'write',
          model: res.model,
          usage: res.usage,
        })
      } catch {
        // The money is spent, but the books are wrong: stop spending on this scene.
        return { text: null, why: 'spend_stop' }
      }
      if (res.refused) return { text: null, why: 'model_error' }
      if (res.json === null) {
        problems = ['The answer was empty, cut off, or not valid JSON.']
        continue
      }
      let text: string
      try {
        text = parseMediaLine(res.json)
      } catch (e) {
        problems = [e instanceof Error ? e.message : 'The answer is not usable.']
        continue
      }
      if (s === 'followup' && text === '') return { text: null, why: 'skip' }
      const found = check(text)
      if (found.length === 0) return { text, source: 'model' }
      problems = [...new Set(found.map((p) => p.message))]
    }
    return { text: null, why: 'bad_lines' }
  }

  const lines: SceneLine[] = []
  const add = (s: SceneStep, text: string, source: SceneLine['source']): void => {
    const reporterStep = s === 'question' || s === 'followup'
    lines.push({
      step: s,
      role: reporterStep ? 'reporter' : 'fo',
      bot: reporterStep ? req.reporter : req.who,
      text,
      source,
    })
    soFar.push({ who: reporterStep ? reporterName : foName, text })
  }

  const q = await step('question')
  if (q.text === null && (q.why === 'spend_stop' || q.why === 'model_error'))
    return { ok: false, why: q.why, usd }
  add('question', q.text ?? questionTemplate(req), q.text === null ? 'template' : 'model')

  const a = await step('answer')
  add('answer', a.text ?? answerTemplate(req), a.text === null ? 'template' : 'model')

  // One follow-up, only when both lines so far are the model's (a fixed line closes the scene).
  if (q.text !== null && a.text !== null) {
    const f = await step('followup')
    if (f.text !== null) {
      add('followup', f.text, 'model')
      const a2 = await step('answer2')
      add('answer2', a2.text ?? answerTemplate(req), a2.text === null ? 'template' : 'model')
    }
  }
  return { ok: true, title: sceneTitle(req), lines, usd: Math.round(usd * 1e6) / 1e6 }
}
