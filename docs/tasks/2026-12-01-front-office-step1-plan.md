# Task: Front office step 1: the design and the plan (no code)

- **State:** Proposed
- **Lane:** Docs (design and plan for Discord + Database + Web)
- **Risk:** low (documents only); the build that follows is high
- **Slug:** front-office-plan (branch `work/front-office-plan`, worktree `.claude/worktrees/front-office-plan`)
- **Operator approval:** 2026-11-29 cast (Ray, Dot, Bunk, Hal, Sully); 2026-12-01 mechanics approved in the
  ChatGPT sessions (character bible v2, "Front-office mechanics — APPROVED")
- **Operator gate before merge:** yes (the operator reads the design before any build task is written)
- **Needs a deploy:** no

## Goal and visible result

A design (`docs/superpowers/specs/`) and a step-by-step plan (`docs/superpowers/plans/`) for the first
playable slice of the front office: a player asks for a new deal, Ray negotiates in a thread, Dot checks
the numbers, the player accepts exact terms, the operator approves on the admin page, and only then does
the deal go live and get announced. The operator reads it and says go or change.

## Inputs

- `docs/planning/2026-11-29-front-office-characters.md` (the proposal and its 6 open questions).
- `docs/specs/character-bible-v2.md`: the cast header first, then "Front-office mechanics — APPROVED"
  and the sections for Ray, Dot, Bunk, Brennan and Sully. The mechanics answer open questions 1-5:
  - **Who may open talks:** one formal negotiation per player per club season.
  - **Binding:** player acceptance of exact terms and the operator's approval. Changed terms need the
    player's acceptance again.
  - **Bunk's weight:** inside the range only. He never changes the fair value.
  - **Money:** about $10 a month of the $100 limit.
- Contracts v2 as built (`docs/tasks/2026-11-29-web-contracts-v2.md`): the size rule, the bands, the
  $104M cap, club seasons. Read the code. The bible's economy numbers are "subject to live verification".

## Cut to our cast (the bible text is bigger)

Leave out of step 1: Eddie Simmonds, the reserve coaches, coaching changes and tenure records, Brennan's
standing "expectations", Sully's unprompted defence of clients, and the budget ledger with reservations.
Bunk is the only coach. Sully works only for a player who asks for him, and gets no better terms.

## Rules the design must add (from the ChatGPT pack review, 2026-12-01)

The design and plan must carry each of these. Ids (R..) point to `docs/planning/2026-12-01-chatgpt-pack-review.md`.

- **Frozen valuation (R73).** The valuation is fixed when the talk opens. Re-check it only for a real new
  sample, a found error, or the operator. The planning doc (`docs/planning/2026-11-29-front-office-characters.md`,
  section 4) says the opposite ("playing well during talks raises value"). The plan must decide. The
  review advises frozen: simpler, fairer, and nobody games it by playing well on purpose. Fix that
  planning line when the plan decides.
- **Idempotent execution (R75).** A deal executes once. At execution, re-check the cap and the deal
  state. A double approval (two clicks, two tabs) is blocked. No extra feature: one page of rules and a test.
- **An opening joke costs nothing (R76).** Fair asks continue; repeated wild asks end the talk. A first
  joke does not drain patience.
- **Private negotiation state stays private (R85).** Notes, the valuation snapshot and the operator's
  override reason must not reach any other writer's prompt before the deal is announced. The thread is
  public, so most of the talk is public. The same rule as press levels and name scrubbing must cover
  the open negotiation state.
- **Who writes up a signed deal.** Wade Barlow, who already has `contractNews` on his sheet (the cut
  Eddie Simmonds had this job). Say so in the design.
- **Anonymous comparables.** Ray's comparables never name a teammate by default (the planning doc has
  "I'm not paying you like Erb"). A teammate's deal is named only when the player asks.
- **The "$10 of the $100" needs an enforcement.** Nothing in code keeps a per-feature share today (only
  the 80% stop on extras). The design says how: a spend counter on the negotiation, or a plain call limit
  per negotiation (a number of rounds times the cost of a round).
- **Dot's "dollars per point" line must not be used.** The example "His dollars per point: $5.5K.
  Yours: $38K." breaks rule 41 (no mocking a low salary) and the bible's rule against points-per-dollar
  rankings. Dot compares only cap numbers and term.
- **No real person's name** in any front office line (the planning doc had one; see its fix).

## Front office step 2 (not in step 1; write the list into the plan)

- **Press reacts to the front office (R70):** Gord to Bunk, Gord to Sully, Gord criticises a decision.
  Needs the front office live and watched first. Press levels apply.
- **Brennan's dated expectations (R82):** a public standing position that others can quote later.
  Cheap after the build (a pinned take).
- Sully defending clients unprompted (R79) stays out until step 1 is live and watched.

## Open operator questions (ask before the design is written)

Two decisions on file clash with this task's text. Ask the operator for one line each.

1. **Approval.** `docs/decisions.md` (2026-11-29): "deal goes through at once, if everyone agrees".
   This plan, the bible and the 2026-12-01 mechanics say the operator approves on the admin page first.
   Which one holds? (The plan assumes operator approval.)
2. **The agent.** `docs/decisions.md` (2026-11-29): "the agent (reps all players)". This plan says Sully
   works only for a player who asks for him. Which one holds? (The plan assumes: only on request.)

## Operator decisions (2026-12-01)

- **Where:** a public thread in #chel. Guards (recommended by the review chat; the design may refine them): only the player whose deal it is (and
  Sully, when that player hired him) moves the talks; the bots ignore other teammates' messages in the
  thread; nobody else's deal is named unless the player asks; a player who does not want to argue in
  public picks "Talk to my agent" (Sully argues, the player only says yes or no at the end).
- **Swearing:** the front office is clean (no swearing for any of the five).
- **Names:** only the cast names; the bible's new first names are dropped.

## Paths

- **May edit:** a new design file in `docs/superpowers/specs/`, a new plan file in
  `docs/superpowers/plans/`, this task file.
- **Must not touch:** everything else (no code, no schema).

## Checks

- **Checks:** prettier on the new files.
- **Evidence:** the design names the real tables and functions it builds on (contracts, the press bots,
  the admin page), with paths.

## Done when (written before the work starts)

- **Done when:** the design covers the negotiation steps, who may do what (in code, not in the prompt),
  the money and round limits, how a stop works, and the tests; the plan splits the build into tasks small
  enough for one task agent each.
- **Also done when:** the design states frozen versus re-checked valuation (R73), idempotent execution
  with a double-approval block (R75), the private-state rule (R85), the owner of the signed-deal
  write-up (Barlow), anonymous comparables, how the $10 share is enforced, and lists "front office
  step 2"; the two open operator questions are answered or marked open in the design.
- **Not done if:** a generated message can bind a deal, the range can be passed, or a cut character
  appears in step 1; any front office line names a real person, mocks or ranks a salary, or names a
  teammate's deal unasked.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-12-01: task written from the ChatGPT handoff review (non-Lead chat). Not on the board yet. Board
  note 2026-11-30: "then memory step 2 or the front office".
- 2026-12-01 Lead3: added from the ChatGPT pack review: "Rules the design must add", "Front office step 2",
  "Open operator questions".
  Resume: the Lead puts it on the board after memory step 2 is deployed.

## Report (task agent fills when state = Verify)

- **What changed (visible effect):**
- **How it was checked (commands, numbers):**
- **Tried, no gain:**
- **Not done:**
- **Git state:** branch, last commit, rebased on `main` at <hash>, checks pass/fail

## Verifier result (Verifier fills)

- **Ran:**
- **Got:**
- **Compared with claim:**
- **Verdict:**
- 2026-12-02 17:36 Lead3: operator answers. (1) Deals: automatic when everyone agrees; the operator can intervene (override) if necessary: replaces the "operator approves each deal" assumption. (2) Sully represents every player. (3) New scope: through the season the front office talks to each player (or tries to) to set expectations and goals; meeting them buys good will, which helps at the table. (4) A player who does not negotiate is signed at a default; Lead advice (a) the front office's standing offer, accepted by Sully for him at the deadline, not (b) the lowest value his stats support; operator to confirm (decisions.md FO1). (5) Extensive testing of the negotiation system, with Codex as the tester: the plan must include a test design (simulated negotiations, nothing posted, player personas incl. silent, lowballer, hard-nosed, troll, injection) that an independent Codex tester runs.
- 2026-12-02 task agent (front-office-plan): design `docs/superpowers/specs/2026-12-02-front-office-step1-design.md` and plan `docs/superpowers/plans/2026-12-02-front-office-step1.md` written (17 build tasks F1-F17, 7 waves, live 2026-12-23 with 10 days of slack to 2027-01-02). Built on the operator answers of 12-02: automatic deals with Freeze/Abort/Undo/override, Sully for every player, FO1 decided (standing offer, Sully signs at the deadline), season goals with good will, Codex testing outline approved. Open for the operator: FO2 (new deal counts this season, default), FO3 (own deal), FO4 (up to $25 test spend). Found: 4 real deals end with Season 2 (not 1); `contractNews` is on every sheet, not Barlow's; 4 signings at once collapse into one line; rule 41 needs a small change; the built site already shows dollars per point (`cap.ts` bestValue, sheet `perPoint`). Planning doc fixes are in plan task F16 (outside this task's paths). Docs only; no live read beyond three read-only SELECTs.
  Resume: the operator reads the design and answers FO2 to FO4; the Lead then writes the umbrella build task and starts wave A (F1 + F16).
