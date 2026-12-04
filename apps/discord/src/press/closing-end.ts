/**
 * The model-written last line of a scrum or an interview is asked to say the talk is over; this
 * makes it certain (operator 2026-12-03: "approve endings + fixed sentence"). The fixed pool lines
 * already say it, so only a model-written line gets the sentence.
 */
export const SCRUM_END_SENTENCE = 'That is all from me.'
export const INTERVIEW_END_SENTENCE = 'That is the end of the interview.'

/** Words that already say plainly the talk is over: no second sentence is added. */
const ALREADY_FINAL =
  /\b(that is all|that's all|that is it for|that's it for|that is the interview|end of the interview|that is a wrap|that's a wrap|we are done|we're done|i am done|i'm done|done asking|the talk is over|this talk is over|that wraps it)\b/i

/** The model's last line plus one fixed sentence (a full stop is added when the line has none). */
export function withFixedEnd(line: string, kind: 'scrum' | 'interview'): string {
  const end = kind === 'scrum' ? SCRUM_END_SENTENCE : INTERVIEW_END_SENTENCE
  const text = line.trim()
  if (text === '') return end
  if (text.endsWith(end) || ALREADY_FINAL.test(text)) return text
  return /[.!?…"')\]]$/.test(text) ? `${text} ${end}` : `${text}. ${end}`
}
