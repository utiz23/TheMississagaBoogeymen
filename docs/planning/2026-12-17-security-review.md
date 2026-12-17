# Security review — Hotel-Echo and the website (2026-12-17)

Status: ALL DONE 2026-12-17 (S1–S7 deployed; O1–O3 done by the operator). Approved 2026-12-17 (operator: "all of these are approved"). Deploys and live
writes still need the operator's OK at the time. Tasks: `docs/tasks/2026-12-17-sec-*.md`.

Scope: the Hotel-Echo host, the public site through the Cloudflare tunnel,
web authorization (admin pages, Server Actions, API routes, internal
routes, login), libraries and secrets. Read-only. No changes were made.

## Verdict

No high findings. We found no way in for an outsider and no way for a
member to do admin actions. The weak points are old library versions,
one shared token on the internal routes, and backups that the server key
can delete.

## What is good (checked)

- SSH: keys only, no root login, no passwords. SSH is open only on
  Tailscale (ufw). 0 failed SSH logins in 7 days.
- Docker: all ports bind to 127.0.0.1. No container has the Docker socket.
  App containers run as `node`; cloudflared as user 65532.
- Secrets: `.env` is mode 600. DB password 32 characters; internal tokens
  64; auth secret 44. Git history has no secrets. 20 old `.env` copies were
  moved to a 700 folder on 12-14.
- Public probes: `/.env`, `/.git/config`, `/api/admin` → 404. `/admin` →
  login. The live-events POST through the tunnel → 404. An internal route
  without a token → 404.
- Headers: HSTS, X-Frame-Options DENY, nosniff, CSP `frame-ancestors
'none'`, Referrer-Policy and Permissions-Policy are all present.
- Authorization: all 12 Server Action files check admin or member first.
  Every admin page calls `requireAdmin`. Discord GM-only checks are correct.
- OCR diagnostics panels are off on live (`OCR_DIAGNOSTICS` unset).
- News desk spend limit is $100/month on live.
- Bots reach the web through `http://web:3000` (inside Docker), not
  through the tunnel.

## Findings

| #   | Level  | Finding                                                                                                                                                                                                                                 | Fix    |
| --- | ------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ |
| F1  | High   | `next` 15.5.28. The December security release is 15.5.31 (denial-of-service fixes). (Codex)                                                                                                                                             | S1     |
| F2  | Medium | `better-auth` 1.6.33 has critical advisories, fixed in ≥ 1.7.7. They affect plugins we do not use (magic link, oauth-proxy), so we think they do not apply. Pinned `~1.6.33` in `apps/web/package.json` and `apps/worker/package.json`. | S1     |
| F3  | Medium | `ws` 8.22.0 (through discord.js) has a denial-of-service bug, fixed in ≥ 8.23.0.                                                                                                                                                        | S1     |
| F4  | Medium | `/internal/*` routes are reachable through the public tunnel. One shared token (`DISCORD_INTERNAL_TOKEN`, minimum length 16 in code, no rate limit) protects them. The live token is 64 characters, so guessing is not practical.       | S2     |
| F5  | Medium | The B2 key on the server can delete backups. If someone gets into the server, they can delete the off-site copies too.                                                                                                                  | O1     |
| F6  | Low    | Login library paths we do not use are open: `/update-session`, `/delete-user/callback`, `/reset-password/:token`.                                                                                                                       | S3     |
| F7  | Low    | No test makes sure that every admin page calls `requireAdmin`. A new page could forget it.                                                                                                                                              | S3     |
| F8  | Low    | Tailscale serve exposes the whole app on port 3100 to every tailnet device. The live-events rate limit runs before the token check, so any tailnet device can use up the limit.                                                         | S4, O3 |
| F9  | Low    | Backup dumps are mode 644 in a 775 folder (`~/eanhl-backups`). Only one user can log in, so the risk is small.                                                                                                                          | S5     |
| F10 | Low    | `X11Forwarding yes` in SSH config. Not used.                                                                                                                                                                                            | S5     |
| F11 | Low    | `.gitignore` does not list `*.pem`, `*.key`, `.env.production`.                                                                                                                                                                         | S5     |
| F12 | Low    | The untracked folder `apps/web/src/app/preview/` would become a public page if we deploy from a dirty tree.                                                                                                                             | S5     |
| F13 | Low    | No rate limit on `/api/v1` or `/games`.                                                                                                                                                                                                 | O2     |
| F14 | Low    | The CSP has no `script-src`.                                                                                                                                                                                                            | Later  |
| F15 | Low    | `zod` < 4.6.6 (through the Anthropic SDK). Low advisory.                                                                                                                                                                                | S1     |
| F16 | Info   | The backup container runs as root. `backup.sh` lines 30–32 put the health-check ping URL on the command line. Base images are not pinned. Sessions last 30 days. The web container uses the DB owner role.                              | Later  |
| F17 | Info   | `utiz` has sudo without a password. Recommend keep: the server has no password login, and maintenance needs it.                                                                                                                         | None   |

## Fix plan

Code tasks (workflow v2, one branch each, Lead merges, deploy needs OK):

- **S1 Library updates.** `next` 15.5.31; overrides for `ws` ≥ 8.23.0 and
  `zod` ≥ 4.6.6; `better-auth` 1.7.x. Test: Discord login, admin page,
  member page, bots post. Deploy web, worker, discord, news, press,
  frontoffice. Highest value.
- **S2 Close `/internal/*` to the tunnel.** Return 404 when Cloudflare
  headers are present (reuse `cameThroughPublicTunnel` from
  `apps/web/src/lib/live-events/handler.ts`). Raise the token minimum to 32.
- **S3 Login paths and admin test.** Add the 3 paths to
  `DISABLED_AUTH_PATHS` (`apps/web/src/lib/auth-config.ts`). Add a test that
  fails when an admin page does not call `requireAdmin`.
- **S4 Live-events limit after the token check.**
- **S5 Small hardening.** `.gitignore` patterns; decide what to do with
  `apps/web/src/app/preview/`. Host: backups folder 700 and files 600
  (change `backup.sh` umask), `X11Forwarding no`.

Operator tasks (need your accounts):

- **O1 B2 keys.** Make a new server key with write but no delete. Make a
  separate read-only key for restore tests (this also unblocks H5).
- **O2 Cloudflare rate-limit rule** for `/api/v1/*` (free plan allows one).
- **O3 Tailscale.** All 5 tailnet devices are the operator's, so an access rule adds little. Instead:
  turn off key expiry for hotel-echo (its key expires 2027-03-02; after that SSH and live events stop).

Later: CSP `script-src` in report-only mode; pin base images; backup
container as non-root.

## Added after the Codex review (same day)

Codex reviewed the same scope. Its findings that this review did not have:

| #   | Level  | Finding                                                                                                                 | Fix                     |
| --- | ------ | ----------------------------------------------------------------------------------------------------------------------- | ----------------------- |
| F18 | High   | All 6 services and the backup job log in as `eanhl`, a Postgres SUPERUSER. One leaked password = full database control. | S6                      |
| F19 | Medium | Postgres and the backup restore tools run 16.15; 16.16 has security fixes.                                              | S7                      |
| F20 | Medium | `backup.sh` passes the B2 upload token in curl arguments (any local process can read them).                             | S5 (backup script task) |

Done on HE 2026-12-17: backup folders 700 and files 600; `X11Forwarding no`
(`/etc/ssh/sshd_config.d/10-bgm-hardening.conf`); a new SSH login checked.

Not a risk after all: the untracked `apps/web/src/app/preview/` folder. HE deploys with `git pull`,
so an untracked local file never reaches the live site.

O1 changed: B2 web keys of type "Write Only" include delete, and a key without delete can still
"hide" files, which a lifecycle rule then deletes. So the fix is Object Lock on the bucket (governance,
30 days). The server key then cannot delete or overwrite a locked copy. Cost: about 30 dumps of 30 MB.
