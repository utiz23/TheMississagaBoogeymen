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
- **Not done if:** a generated message can bind a deal, the range can be passed, or a cut character
  appears in step 1.

## Stop conditions

Stop and write "Blocked" in the Log when: a path outside "May edit" is needed; the "done when" rule
is unclear; an operator decision is needed; a live write, deploy or anything irreversible comes next.

## Log

Newest last. One line each: date, what was done, result. End with `Resume: <the next step>` (keep
only the latest Resume line).

- 2026-12-01: task written from the ChatGPT handoff review (non-Lead chat). Not on the board yet. Board
  note 2026-11-30: "then memory step 2 or the front office".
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
