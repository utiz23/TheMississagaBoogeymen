# Handoff

Short current-state index. Target 100–150 lines; hard ceiling 200 lines /
12KB (`.claude/skills/handoff-update/SKILL.md`). Detail lives in the linked
documents, not here.

- **Launch plan** (the active checklist):
  [`docs/planning/operational-v1-roadmap.md`](docs/planning/operational-v1-roadmap.md)
- Work diary: [`docs/journal/2026-12.md`](docs/journal/2026-12.md) (earlier: [`2026-11.md`](docs/journal/2026-11.md), [`2026-10.md`](docs/journal/2026-10.md))
- Previous handoffs, archived unchanged: full Proton/E3 backup state in
  [`handoff-history-2026-10-05.md`](docs/archive/handoff-history-2026-10-05.md);
  the full 10-05 launch checkpoint in
  [`handoff-history-2026-10-09.md`](docs/archive/handoff-history-2026-10-09.md)
  (archive links resolve from the repo root — see
  [`docs/archive/README.md`](docs/archive/README.md)).

## How We Work

**Workflow v2 since 2026-11-09** (adapted from the sister repo): one Lead chat, one task file and one
`work/<slug>` branch per piece of work, lanes, only the Lead merges, deploys and live writes are
always the operator's OK. Guide [`workflow-v2.md`](docs/operations/workflow-v2.md); board
[`docs/board.md`](docs/board.md); **operator's live page [`docs/decisions.md`](docs/decisions.md)**;
commit/push rules in `CLAUDE.md`.

**Press bots LIVE in the game channel** (since 2026-11-13; 9 reporter bots, `PRESS_MODE=live`, news cap
$100, `PRESS_TYPED_ANSWERS=1`, `PRESS_WIRE_REPLIES=1`, coach `PRESS_COACH_USER_IDS`). Live (migrations
0072–0078): typed answers, one thread per player, 3-reporter panels, `/gm ask|note|interview|testscrum`,
interviews + Q&A articles, Discord replies, hard lines, relationships (open war ↔ glazing; Father Rink
never feuds), bench voices from the call, free test scrums. Also live 11-14 (0079–0087): **E1** live
events (Tailscale) + worker watchdog; **Press Box** L1–L4 (`/admin/press-box`); player background
B1–B2 (switch OFF); **Club Finals** CF1–CF3 (off the home page 11-21; CF4 dropped); `/gm ask` brief by default;
**goals by period** for NHL 27 (engine export WX1 → `import-engine-periods`, 22 games). Tasks: board.

## Current Objective / Status

**The site is live at https://boogeymen.app** (2026-10-05 ~15:15 MDT) for
teammates, by link — unlisted (`noindex` everywhere), no analytics.
Served from Hotel-Echo through the `hotel-echo-web` Cloudflare
tunnel. **The launch plan is closed** (all 8 items ✅ 2026-10-09; four green
unattended backup nights 10-06 → 10-09). Next: post-launch polish.
**All OCR work is in the sister repo** `eanhl-live-engine` (operator, 10-21).

**Member logins are live** (2026-10-09, `7b76804`): Discord-only, invite-only sign-in; the operator (Silky, player 2) is the one admin and invites teammates on `/admin/accounts`. **Live for members:** Card Locker EQUIP (own card; admin any), Discord picture in the nav, and **EDIT PROFILE** on the player page (`7aa6599`: member edits name, jersey, nationality, bio; admin also position, archetype, club role, on any player). **Admin tools are live** (`/admin`, [plan](docs/superpowers/plans/2026-10-09-admin-tools.md)): accounts, roster pins, sign-everyone-out, titles (view only), mythic cards, and the trophy case editor — **trophies/banners now live in the database** (migration 0066), not `club-awards.ts`.

**Discord poster: live to the real channel** (2026-10-24, `c41b915`): game posts + one message per card unlock (migration 0069). New-card pings live (migration 0070; IDs on `/admin` → Discord pings). Deploy `web` before `discord`; roll back both together (`:rollback-he-2026-10-24-pre-unlocks`). Off = `docker compose stop discord`. [Journal](docs/journal/2026-10.md).

**Awards trophy case is live** (10-08): trophies/banners on `/admin/awards`; ranks ALL SKATERS totals.

**Member-only player pages are live** (2026-10-09, `fafeefb`; rollback `:rollback-he-2026-10-09-pre-members`): only team members, present and past have a `/roster/[id]` page; guests 404 and show as plain text elsewhere (`PlayerLink` + `MemberLinks`), and the home carousel shows members only.

**Player cards are live** (2026-10-08): season cards (one per NHL title, from NHL 27), badges, the EDIT locker, Build Locker v2 and the Career Action Map. Spec: [`2026-10-07-player-cards-badges-design.md`](docs/superpowers/specs/2026-10-07-player-cards-badges-design.md), amended by [season cards](docs/superpowers/specs/2026-10-08-season-cards-design.md).

## Latest Verified Checkpoint

**Night card LIVE 12-19** (`844957d6`; migration 0095; `DISCORD_NIGHT_CARD=1`): Sped Bot posts one image after a game night;
`/recap` on demand. Night over = 150 min after a game that ended before 19:00, else 60 (`nightQuietMs`; the recap article uses
it too). Off = remove the variable, recreate `discord` + `press`. **Call check in `log` mode** (0096; `NIGHT_CALL_CHECK`;
[task](docs/tasks/2026-12-19-discord-night-call-check.md)): copy its log lines to the task before each `discord` deploy.
Rollback (discord, press, news) `:rollback-he-2026-12-19-pre-call-check`.

**Security pass 12-17 ([review](docs/planning/2026-12-17-security-review.md)):** all services log in as `eanhl_app`
(migration 0094; `APP_DB_PASSWORD` in HE `.env`). On HE, `--profile X` on the CLI REPLACES `COMPOSE_PROFILES`: name
every profile. **Before that:** web 12-14 (club insights in a LEFT RAIL on /games (folded bar
below 1680 px), Partners sheet on player pages, reporter portraits, Game Score page removed). **frontoffice:** send-down warning LIVE (Bunk, #chel, pings; first one
12-14 to Joey, operator deleted it), media scenes **LIVE** 12-18 (`/media` on Ray; rollback
`:rollback-he-2026-12-14-pre-media`); who's-ready ping LIVE since 12-11. **worker:** opponent clubs/info backoff (H1).
**news + press:** June retired 12-11. **HE host 12-14:** check-up done ([plan](docs/planning/2026-12-14-hotel-echo-checkup.md)):
router pin PERMANENT (`bgm-router-pin.service`), updates + reboot, Docker log limit, old images pruned (keep newest 2
per service, rule in the docker-redeploy skill). **Shelved 12-12:** live goal timeline (waits for the engine).

**Earlier (detail in journals 2026-10/11/12):** 12-03 frontoffice service (0093), memory step 2 (0092, claims OFF); 11-29 contracts v2 (0089/0090), bot memory step 1 (0091); 11-14 press bots,
News Desk, Press Box, E1; 10-26 club-only badges; 10-09 member logins + admin tools (0065/0066); 10-08 player cards,
AI goalies, positions, Awards (0060–0064); 10-06 NHL 26 club quarantine; 10-05 launch ([archive](docs/archive/handoff-history-2026-10-09.md)).

- Backup Codex P2 item 1 (blank `HC_PING_URL` silences alerts) open; live has it set. Parked local branches: `park/*`.

## Essential Operational Constraints

- **Production is Hotel-Echo** since 2026-10-05 14:25 (`ssh hotel-echo`,
  Tailscale `100.98.29.119`, repo `~/eanhl-team-website`): web, worker, db
  and nightly backup (web at `6745609`, worker at `3616aab`), web and worker as the non-root
  `node` user (container logs capped at
  3 × 10 MB; worker heartbeat pinging the "eanhl collector" Healthchecks
  check via `HC_WORKER_PING_URL` in its `.env`). Its live DB holds 277 matches (449-match union minus the 172 quarantined). Older rollback images (`:rollback-he-2026-10-05-*`, `:rollback-he-2026-09-04`) and the old Hotel-Echo DB `eanhl_he_old` are kept; the main-PC fallback below.
- **Main PC = stopped fallback.** Its web, worker and backup
  are stopped and its `COMPOSE_PROFILES=backup` line is commented out; its db
  still runs, frozen at 435 matches. **Do not `docker compose up -d` there**
  — it would restart a second collector. Restart it only as a deliberate
  fallback (copy back any games Hotel-Echo collected meanwhile).
- Hotel-Echo's ports are loopback-only; the public path is the tunnel. To
  bypass Cloudflare from the main PC:
  `ssh -N -L 127.0.0.1:3100:127.0.0.1:3000 hotel-echo` → `http://localhost:3100`.
- Domain `boogeymen.app` is on Cloudflare; `webmaster@boogeymen.app` works
  both ways.
- **The Cloudflare tunnel is ON** on Hotel-Echo (`COMPOSE_PROFILES=backup,public`;
  tunnel `hotel-echo-web`; routes `boogeymen.app` and `www` → `http://web:3000`
  only, catch-all 404). Token in `secrets/cloudflared-tunnel-token`, `600`,
  owned by uid `65532` (the image's user — see `DEPLOY.md`). **Take the site
  offline:** `docker compose stop cloudflared` on Hotel-Echo. The main PC has no tunnel.
- **Member logins** (Discord, invite-only): Discord apps "Boogeymen" (prod,
  creds in Hotel-Echo `.env`) and "Boogeymen Dev" (local `.env`,
  `localhost:3000` only). Settings, first-admin command, checks and the
  sign-everyone-out lever (`DELETE FROM sessions`): `DEPLOY.md` §7.
- NHL 27 ingestion has been live since 2026-09-05. Since migration 0057
  three settings are separate: collection (`is_active`: **NHL 27 only** —
  NHL 26 was switched off 2026-10-06; its pages remain), site default
  (`is_default`: NHL 27) and order (`release_order`). **Never re-enable NHL
  26 collection:** club 19224 now belongs to another club.
- **Club identity guard** (migration 0058): the worker refuses any match where
  the club under our ID isn't named `game_titles.ea_club_name` ('The
  Boogeymen' for nhl26/nhl27). Refusals land as `error` rows and turn the
  heartbeat red, which is intended. If the team renames its club, update
  `ea_club_name`, then `reprocess`. Refused-on-purpose payloads live verbatim in
  `quarantined_raw_match_payloads` (0059), outside monitoring and reprocess.
  The club record, member stats and season rank are not guarded yet (plan
  step 3, optional).
- Backups are enabled by `COMPOSE_PROFILES=backup` in `.env`. Setup, alerts
  and restore steps: [`ops/nightly-backup/README.md`](ops/nightly-backup/README.md).
  The B2 key is Backblaze's stock "Write Only" key, which can still delete
  inside the bucket — accepted by the operator.
- Live DB: container `eanhl-team-website-db-1`, host port 5433. Migrations
  0046+ are hand-written SQL applied with `psql`, not `drizzle-kit migrate`.
- `pnpm lint` is red repo-wide (pre-existing config drift); typecheck, tests
  and prettier are the gates.
- `git push` runs the ~20-minute verification suite only when the push
  touches video-stats code (rule: [`ops/README.md`](ops/README.md)). For
  video-stats work in files without "ocr" in the path, push with
  `EANHL_PRE_PUSH_FULL=1`. The main PC has no Docker (10-21), so that suite
  cannot run; OCR changes belong in the sister repo.
- **Proton/E3 cloud backup is parked** (HE session logged out + revoked 10-05; nothing scheduled). State: the archived handoff and the [credential memo](docs/planning/proton-drive-hotel-echo-credential-design.md).
- Main-PC secrets were rotated 2026-09-03; the dead old value remains in git
  history.

## Immediate Blockers

- **Security pass:** O1 DONE (B2 restore test PASSED 12-17, read-only key,
  `ops/nightly-backup/b2-restore-test.sh`; bucket default retention 30 days COMPLIANCE). O2 DONE (Cloudflare
  `/api/v1/*` 50 per 10 s, 10 s block; no page fetches the feed). O3 DONE (Tailscale key expiry off for hotel-echo;
  KeyExpiry null).

## Next 1-3 Actions

Lead: **Lead5** since 12-21 23:30; the next Lead updates the `docs/board.md` first line. Open questions: `docs/decisions.md`.

1. **Media scenes LIVE since 12-18.** Off = `FO_MEDIA_MODE=off` + recreate `frontoffice`.
2. **LIVE 12-23:** `web` (Overall section, phone lineup fix, /overall page) and the story editor in `log` (0099;
   `news`/`press`/`frontoffice`; reads #chel, posts nothing). After one game night the operator reads its list on
   `/admin/press-box/memory` and decides `on`. Operator to-do: Server Members Intent for Barlow. Credit cycle resets
   about the 16th; about $70 left to 01-16 (no spare).
3. **LIVE 12-24:** cast v2 voices (`press`/`news`, rules 2026-12-24.1) and the overtime fix (`web`, game page + home
   card). Angle rule (no repeated points) HELD on `work/press-angle-rule`: only 5 of 12 runs passed review; next is
   the rewrite-one-post task (needs a budget). Credit about $55 left to 01-16. No paid call without the operator's OK.
   Unbuilt Overall parts: Stats ranking (E), card A1/K3 (short design with the operator).
4. **Lead next:** Card A + game-day questions (real-model run, then deploy OK).
