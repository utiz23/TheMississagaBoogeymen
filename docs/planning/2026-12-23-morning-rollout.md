# Morning 2026-12-23: three questions and the steps behind them

Written by Lead5 during the crunch night. Nothing here has run. Each step needs the operator's OK.
Rule: no paid model call without the operator's own OK.

## 1. The questions (short)

| ID  | What changes for the team                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Advice                                                             | Time                              | How to go back                                                                   |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------- | -------------------------------------------------------------------------------- |
| Q16 | Player pages get the new **Overall** section (6 tabs, numbers from the stored profiles). On phones, long names in a game's lineup no longer run into the numbers. Admins also see a new "Story editor" part on the Press Box memory page. It shows "0099 not applied" until Q18.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Yes                                                                | about 10 minutes, at a quiet time | old `web` image back: 1 minute                                                   |
| Q17 | A new page **/overall** explains the Overall in plain words. The "How it works" link appears under the section. You read the text first (3 wording points on the decisions page).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Keep the text; merge and deploy it in the same `web` deploy as Q16 | 5 minutes to read                 | same as Q16 (it is in the same `web` image)                                      |
| Q18 | The **story editor** starts in `log` mode. It reads #chel, saves story facts (signings, suspensions, "he says" lines, banter), notices "played while suspended" and new club members, and writes the posts it would make. It posts and DMs **nothing** in `log`. You read its list in the Press Box after one game night, then decide `on` (at most 3 automatic posts a night; bigger beats wait for your tap). **Cost:** at most $0.50 a night, about $12-15.50 a month, from the same $100 monthly limit as the news desk. Safety fixes are in (12-23, checked): the $0.50 night limit now holds per call, `press` keeps running if `/gm cook` fails to start, the editor never reads its own post as news. **No surprise:** from this `press` deploy on, wire replies can carry 1 storyline (was 0), even with the switch off. Tonight's dry runs cost about $5.30 of news-desk credit, which you had not approved. | Yes to `log` at a quiet time; decide `on` after one game night     | about 25 minutes                  | switch `STORY_EDITOR=off` + recreate 3 services (2 minutes); full rollback below |

Order: Q17 (read, then the Lead merges) → Q16 (`web`) → Q18 (it deploys `web` again only if Q16 did not run).

## 2. Checklist (exact commands; do not run without the OK)

All commands run on Hotel-Echo: `ssh hotel-echo`, then `cd ~/eanhl-team-website`.

### Before every step: no game in progress

```bash
docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -Atc "SELECT max(played_at) AT TIME ZONE 'America/Edmonton', now() AT TIME ZONE 'America/Edmonton' FROM matches"
```

Check: the last game ended more than 30 minutes ago, and nobody plays tonight right now.

### Q17: merge the "How it works" page (main PC, Lead)

```bash
cd ~/projects/eanhl-team-website
git merge --ff-only work/overall-how-it-works   # rebase it on main first if main moved
git push origin main
git worktree remove .claude/worktrees/overall-how-it-works && git branch -d work/overall-how-it-works
```

Check: `git log --oneline -3` shows the page commits. Go back: nothing is live until Q16.

### Q16: deploy `web`

```bash
git pull --ff-only
docker tag eanhl-team-website-web:latest eanhl-team-website-web:rollback-he-2026-12-23-pre-overall
docker compose build web
docker compose up -d --no-deps web
docker logs eanhl-team-website-web-1 --tail 20
```

Checks:

- `https://boogeymen.app/roster/silkyjoker85`: the Overall section sits before Club Stats; every tab opens; the drop-downs add up.
- `https://boogeymen.app/roster/fafafooey99`: one box "8 counted games. The Overall starts at 20." (his count may have grown).
- `https://boogeymen.app/games/3558` on a phone: names stop before the numbers.
- `https://boogeymen.app/overall` (if Q17 is in): the page shows; the section's "How it works" link opens it.

Go back (1 minute):

```bash
docker tag eanhl-team-website-web:rollback-he-2026-12-23-pre-overall eanhl-team-website-web:latest
docker compose up -d --no-deps web
```

### Q18: story editor in `log` mode

1. **Backup.**

   ```bash
   umask 077; f=~/eanhl-backups/manual/eanhl-pre-0099-$(date +%F).dump
   docker exec eanhl-team-website-db-1 pg_dump -U eanhl -d eanhl -Fc > "$f"; ls -la "$f"
   docker exec -i eanhl-team-website-db-1 pg_restore -l < "$f" | grep -c "TABLE DATA"
   ```

   Check: the file is about 31 MB and has 116 or more table-data entries.

2. **Code.** `git pull --ff-only` (skip if Q16 just did it).

3. **Migration 0099: practice run, then real.**

   ```bash
   { echo "BEGIN;"; sed -e "s/^BEGIN;$//" -e "s/^COMMIT;$//" packages/db/migrations/0099_story_editor.sql; echo "SELECT to_regclass('news_story_drafts'), to_regclass('news_story_editor_state');"; echo "ROLLBACK;"; } \
     | docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - | tail -5
   docker exec -i -e PGOPTIONS="-c lock_timeout=5s -c statement_timeout=30s" eanhl-team-website-db-1 psql -U eanhl -d eanhl -v ON_ERROR_STOP=1 -f - < packages/db/migrations/0099_story_editor.sql | tail -3
   docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -c "SELECT table_name, string_agg(privilege_type, ' ' ORDER BY privilege_type) FROM information_schema.role_table_grants WHERE grantee='eanhl_app' AND table_name LIKE 'news_story%' GROUP BY 1"
   ```

   Check: the practice run shows both tables and ends with `ROLLBACK`; the real run ends with `COMMIT`; `eanhl_app` has
   DELETE INSERT SELECT UPDATE on both tables.

4. **Settings in `.env`** (copy first). The bot ids are read from the tokens, and only the ids are printed:

   ```bash
   cp -p .env .env.bak-$(date +%F)-pre-story
   ids=$(set -a; . ./.env; set +a; for n in RAY BUNK HAL DOT SULLY; do v=$(eval echo "\${FO_TOKEN_$n:-}"); [ -n "$v" ] && printf '%s=%s,' "$(echo $n | tr A-Z a-z)" "$(printf '%s' "${v%%.*}" | base64 -d 2>/dev/null)"; done)
   echo "STORY_FO_BOT_IDS=${ids%,}"
   printf 'STORY_EDITOR=log\nSTORY_FO_BOT_IDS=%s\n' "${ids%,}" >> .env
   grep -E "^STORY_" .env
   ```

   Check: 5 names, each with an 18-19 digit id (a token's first part is the bot's id in base64; add `=` padding
   to the `base64 -d` input if an id comes out empty).

5. **Deploy** (`frontoffice` is not in `COMPOSE_PROFILES`, so every profile is named):

   ```bash
   P="--profile backup --profile public --profile discord --profile news --profile press --profile frontoffice"
   for s in news press frontoffice; do docker tag eanhl-team-website-$s:latest eanhl-team-website-$s:rollback-he-2026-12-23-pre-story; done
   docker compose $P build news press frontoffice
   docker compose $P up -d --no-deps news press frontoffice
   ```

   If Q16 did not run first, deploy `web` before these three (as in Q16).

6. **Checks.**

   ```bash
   sleep 60; for s in news press frontoffice; do echo "== $s"; docker logs eanhl-team-website-$s-1 --since 2m 2>&1 | grep -iE "story|error|fatal" | tail -5; docker inspect eanhl-team-website-$s-1 --format "restarts={{.RestartCount}} {{.State.Status}}"; done
   ```

   Check: `news` logs the story editor in `log`; no errors; 0 restarts. After the next memory pass (up to 30 minutes):
   `/admin/press-box/memory` shows the "Story editor" list (items, drafts marked logged). Nothing appears in #chel.

7. **After one game night:** you read the list. `on` = set `STORY_EDITOR=on` in `.env`, then
   `docker compose $P up -d --no-deps news press frontoffice` (no build). Your OK again.

**Go back, fast (2 minutes):** set `STORY_EDITOR=off` in `.env`, then `docker compose $P up -d --no-deps news press frontoffice`.

**Go back, full:**

```bash
for s in news press frontoffice; do docker tag eanhl-team-website-$s:rollback-he-2026-12-23-pre-story eanhl-team-website-$s:latest; done
cp -p .env.bak-$(date +%F)-pre-story .env      # same day as step 4, else name the file
docker compose $P up -d --no-deps news press frontoffice
```

Then, only if wanted, remove 0099's objects (see the ROLLBACK note at the top of `0099_story_editor.sql`; rows with the
new memory kinds must be expired or removed first, the operator's call).
