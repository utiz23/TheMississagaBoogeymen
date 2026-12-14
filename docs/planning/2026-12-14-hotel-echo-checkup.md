# Hotel-Echo check-up and fix plan (2026-12-14)

Status: active. Owner: Lead4. Operator asked 2026-12-14: "lets start a hotel echo check up review", then
"Lets plan some HE fixes", "yea lets try to make the router solution pernament", "Your call on docker rollback",
"You can prob reboot rn".

## Findings (read-only sweep, 2026-12-14 05:00–05:35 CST)

| Area           | Result                                                                                                            |
| -------------- | ----------------------------------------------------------------------------------------------------------------- |
| Host           | Up 69 days, load 0.12, 5.4 of 7.1 GB memory free, no failed services, clock in sync, firewall on                  |
| Containers     | All 9 up, 0 restarts, all `unless-stopped`; Docker starts at boot                                                 |
| Backups        | 03:00 nightly OK: dump 29 MB, test restore 414 = 414 games, B2 upload OK                                          |
| Disk           | 72% used (148 of 219 GB): 165 rollback images + 60 GB build cache                                                 |
| Updates        | 71 waiting (Docker 29.7 → 29.10, systemd, Tailscale, kernel); reboot needed                                       |
| Router pin     | GONE: entry was REACHABLE (right MAC), not PERMANENT. The 11-20 hand pin did not last                             |
| Worker         | 288 error lines a day, all one kind: EA returns 500 for `clubs/info` of opponent club 7641; games still come in   |
| Tunnel         | 4 error lines a day: browsers that cancel a page load (normal)                                                    |
| Secrets        | 23 `.env.bak-*` files in the repo folder, all mode 600, not in git                                                |
| Logs           | Containers 42 MB; journal 467 MB; Docker has no log size limit (no `daemon.json`)                                 |
| Disk health    | Not checked: `smartctl` is not installed. Disk = one ADATA SU630 SSD (224 GB)                                     |
| Off-box copies | B2 only. The local backups are on the SAME SSD as the database. The main PC K: copy stopped 2026-10-05 (the move) |

## Done 2026-12-14 (operator OK)

1. Router pin made permanent: systemd unit `bgm-router-pin.service` (enabled; retries 30 x 2 s after
   network-online). Undo: `sudo systemctl disable --now bgm-router-pin`. If the ISP swaps the hub again, disable it
   first (the pin would point at the old MAC).
2. Docker clean-up (Lead's call): 151 rollback images deleted, the newest 2 per service kept (14 kept), build cache
   older than 7 days cleared. Disk 72% → 16% (175 GB free).
3. 71 updates installed (`/var/log/he-upgrade-2026-12-14.log`, exit 0), then reboot at 05:42. Back in 45 s on kernel
   7.0.0-48; pin PERMANENT after boot; all 9 containers up; worker pass OK; bots started; site 200 (local and public).

## Next fixes (proposed; the operator OKs each one that deletes, installs or restarts)

| #   | Fix                                                                                                                          | Why                                                    | Risk                           | Needs                          |
| --- | ---------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------ | ------------------------------ |
| H1  | Worker: after a club's `clubs/info` fails 4 times, skip that club for 24 h                                                   | 288 noise lines a day hide real errors                 | low (worker task + deploy)     | task agent; `worker` deploy OK |
| H2  | DONE 12-14: rollback rule in the `docker-redeploy` skill: after a good deploy, keep the newest 2 rollback images per service | disk filled with 165 images in 10 weeks                | none (docs)                    | Lead                           |
| H3  | Move 20 old `.env.bak-*` files to `~/eanhl-env-archive/` (mode 700); keep the newest 3                                       | fewer secret copies in the repo folder                 | low (move, no delete)          | operator OK                    |
| H4  | Install `smartmontools`; read the SSD's health and wear once; then monthly                                                   | one cheap SSD holds the database AND the local backups | low                            | operator OK (install)          |
| H5  | B2 restore drill: download the newest B2 dump and test-restore it in a scratch container on HE                               | B2 is the only off-box copy; never read back           | low (scratch only)             | operator OK                    |
| H6  | Docker log limit (`max-size 10m`, `max-file 3`) in the compose file                                                          | logs grow with no limit                                | low; needs a container restart | operator OK; quiet time        |
| H7  | Monthly check-up: this sweep + updates + reboot on a no-game morning                                                         | the pin loss and 71 updates went unseen                | none                           | operator picks the day         |

Not a fix, the operator's choice: the iPhone has been offline in Tailscale for 182 days (remove it if it is not used).

## Done later on 2026-12-14 (operator: "next HE fixes approved, you can install what you need")

- H3: 20 old `.env.bak-*` moved to `~/eanhl-env-archive/` (mode 700); the newest 3 stay in the repo folder.
- H4: `smartmontools` installed. SSD (ADATA SU630): SMART PASSED, remaining life 94%, 13,761 power-on hours,
  0 program fails. Read it again at each monthly check-up (`sudo smartctl -A /dev/sda`).
- H6: `/etc/docker/daemon.json` = json-file, max-size 10m, max-file 3; Docker restarted 06:52 and all 9 containers
  recreated (db first, healthy). All 9 show the limit. Healthchecks sent a "down" email for the ~1 min gap (expected).
- H1: task `docs/tasks/2026-12-14-worker-opponent-info-backoff.md`, agent building.
- H5: BLOCKED. The server's B2 key has writeFiles + deleteFiles but no readFiles/listFiles, so nothing can download
  a backup from the server. The operator must make a read-only key (readFiles + listFiles, bucket
  `eanhl-backups-asdf`). Also: the server key can DELETE backups; B2 lifecycle rules already expire old copies, so a
  new key with writeFiles only (no deleteFiles) would be safer. Both are operator steps in the B2 web console.
- H7: monthly check-up = the first Monday of each month, early morning (no games), by the Lead: this sweep, SMART,
  updates, reboot if needed.
