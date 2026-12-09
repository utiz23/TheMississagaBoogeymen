# One week of Google AI Ultra: uses for the website

Written for: the operator. Asked through the engine Lead ([LEAD6]) on 2026-12-09. Status: **advice only**. Nothing is
bought, started or connected. The engine Lead answers for the engine separately.

## What the plan is today (checked 2026-12-09)

- **Price:** monthly, not weekly. Two tiers: **Ultra 5x at US$99.99** (about CA$140, probably the "$140" you saw) and
  **Ultra 20x at US$199.99**. "One week" = pay one month, use it for a week, cancel. Check whether access lasts until the
  end of the paid month after you cancel.
- **Included (Google's help page):** **Jules** (coding agent on a GitHub repo; highest task and concurrency limits),
  **Antigravity** (Google's AI code editor), **Gemini CLI / Code Assist** (higher daily limits), **Gemini app with Deep
  Think and Deep Research**, **Flow** (video studio; 10,000 credits on 5x), image generation, **NotebookLM** (higher
  limits), 20 TB storage, YouTube Premium. Some features are limited to some countries: check them in Canada before you pay.
- Nothing is unlimited, and Google says agent capacity is not guaranteed.

## The honest answer

For code, you already have Claude Max, and Claude does the website work. Ultra adds little there, except **a second
opinion that is not Claude**. The real gain is **media**: images, short video and audio. Claude cannot make those.
If you buy it, use the week for jobs 1–3 below. They cost you the least time and give the most visible result.

## Jobs, best first

| #   | Job                                                      | Ultra tool                     | Input                                                                                                                   | Output                                                                                    | Your time        |
| --- | -------------------------------------------------------- | ------------------------------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ---------------- |
| 1   | **Reporter and front-office portraits** (15 bot avatars) | Gemini image generation / Flow | The Lead's brief per character (look, mood, style; no real people, no EA or NHL logos)                                  | 15 square PNGs, 3 options each. They unblock the waiting task `work/reporter-portraits`   | 1–2 h of picking |
| 2   | **Short video clips for #chel**                          | Flow (Veo)                     | The Lead's shot list, e.g. an 8-second "IT'S REAL" clip for Joey's return night                                         | MP4 clips under Discord's size limit. Posted only with your OK, like every post           | 1 h              |
| 3   | **Second-opinion code review** of the whole repo         | Jules (or Gemini CLI)          | The GitHub repo, read-only review prompt from the Lead (security of `/admin` and internal routes, dead code, test gaps) | A findings list. The Lead checks each finding before any fix, like a task agent's report  | 30 min setup     |
| 4   | **Fix `pnpm lint`** (red repo-wide for months)           | Jules                          | One narrow task on a `jules/lint` branch                                                                                | A pull request. The Lead reviews and merges it like any branch; nothing merges on its own | 10 min           |
| 5   | **"The week in Boogeymen" audio**                        | NotebookLM audio overview      | Public pages only: game recaps and the public data feed (`/api/v1`)                                                     | A 5–10 minute podcast-style MP3 for the team                                              | 20 min           |
| 6   | **Research**                                             | Deep Research                  | Questions the Lead writes: EA Pro Clubs API fields we lack (faceoffs, shot locations, player IDs), NHL 27 season dates  | A sourced report. The Lead files the useful parts in `research/`                          | none             |

Not worth it for the website: docs rewriting (Claude does it), a second copy of planned features (two agents on one
repo make merge trouble), Deep Think on routine work.

## What must stay off Google

- **Never:** `.env`, anything in `~/.config/eanhl/`, Discord bot tokens, the Anthropic API key, database passwords or
  URLs, SSH access to Hotel-Echo, backups.
- **Never connect the live database.** Stats for Google tools come from the public site or the public data feed only.
- **Private bot data stays private:** interview answers, memory claims, Press Box notes, press levels, Discord IDs, emails.
- **Before Jules sees the repo:** the Lead runs a secret scan of the git history and confirms nothing secret is in it.
  The repo still holds gamertags, server names and work notes: you decide if that is OK to share with Google.
- **Images and video:** no real people, no EA or NHL logos, no copies of game footage you do not own.

## How it fits workflow v2

- Google tools work like task agents: on their own branch (`jules/<slug>`), and only the Lead merges, after the normal
  checks. A Jules pull request is never merged on GitHub directly.
- Media files go into `_local/design-handoffs/` first. The Lead adds them to the site or to Discord only after your OK.
- Your time all week: about **3–5 hours**, mostly choosing images and clips.

## Sources

- [Use Google AI Ultra benefits (Google One Help)](https://support.google.com/googleone/answer/16286513?hl=en-GH)
- [Everything new in Google AI subscriptions, I/O 2026 (Google blog)](https://blog.google/products-and-platforms/products/google-one/google-ai-subscriptions/)
- [Google AI Ultra tiers and perks (Flavio Copes)](https://flaviocopes.com/google-ai-ultra/)
- [Google AI Ultra 5x vs 20x (Lilach Bullock)](https://www.lilachbullock.com/google-ai-ultra/)
