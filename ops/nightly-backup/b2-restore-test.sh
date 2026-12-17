#!/usr/bin/env bash
# Read-only B2 restore test (H5). Prints no secrets.
# Run on Hotel-Echo: ssh hotel-echo 'bash -s' < ops/nightly-backup/b2-restore-test.sh
# Needs ~/.config/eanhl/b2-restore.env (read-only key, 600). Downloads the newest
# copy, checks SHA-1, restores into a throwaway postgres:16.16-alpine (no ports),
# compares the match count with live, then removes everything. First pass 2026-12-17.
set -euo pipefail
set -a; . ~/.config/eanhl/b2-restore.env; set +a
work=$(mktemp -d ~/b2-restore-test.XXXXXX); chmod 700 "$work"
cleanup() { docker rm -f -v eanhl-restoretest-b2 >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT
auth=$(curl -fsS -m 30 -K - https://api.backblazeb2.com/b2api/v2/b2_authorize_account <<<"user = \"$B2_RESTORE_KEY_ID:$B2_RESTORE_APP_KEY\"")
tok=$(jq -r .authorizationToken <<<"$auth"); api=$(jq -r .apiUrl <<<"$auth"); dl=$(jq -r .downloadUrl <<<"$auth")
acct=$(jq -r .accountId <<<"$auth"); bucket=$(jq -r .allowed.bucketName <<<"$auth"); bid=$(jq -r .allowed.bucketId <<<"$auth")
echo "== bucket lock setting"
curl -fsS -m 30 -K - "$api/b2api/v2/b2_list_buckets" -d "{\"accountId\":\"$acct\",\"bucketId\":\"$bid\"}" <<<"header = \"Authorization: $tok\"" \
  | jq -c '.buckets[0].fileLockConfiguration'
echo "== newest backup in B2"
files=$(curl -fsS -m 30 -K - "$api/b2api/v2/b2_list_file_names" -d "{\"bucketId\":\"$bid\",\"prefix\":\"eanhl/2026/\",\"maxFileCount\":1000}" <<<"header = \"Authorization: $tok\"")
echo "files under eanhl/2026/: $(jq '.files|length' <<<"$files")"
name=$(jq -r '.files|sort_by(.fileName)|last|.fileName' <<<"$files"); sha=$(jq -r '.files|sort_by(.fileName)|last|.contentSha1' <<<"$files")
echo "newest: $name ($(jq -r '.files|sort_by(.fileName)|last|.contentLength' <<<"$files") bytes)"
curl -fsS -m 300 -o "$work/b2.dump" -K - "$dl/file/$bucket/$name" <<<"header = \"Authorization: $tok\""
got=$(sha1sum "$work/b2.dump" | cut -d' ' -f1); [ "$got" = "$sha" ] && echo "sha1 matches B2" || { echo "SHA1 MISMATCH"; exit 1; }
echo "== restore into a throwaway Postgres (no ports)"
docker run -d --rm --name eanhl-restoretest-b2 -e POSTGRES_USER=eanhl -e POSTGRES_PASSWORD=throwaway -e POSTGRES_DB=eanhl postgres:16.16-alpine >/dev/null
for i in $(seq 1 30); do docker exec eanhl-restoretest-b2 pg_isready -U eanhl -q 2>/dev/null && break; sleep 2; done
sleep 2
docker exec eanhl-restoretest-b2 psql -U eanhl -d eanhl -qc 'CREATE ROLE eanhl_app NOLOGIN'
docker exec -i eanhl-restoretest-b2 pg_restore -U eanhl -d eanhl --no-owner --exit-on-error < "$work/b2.dump"
docker exec eanhl-restoretest-b2 psql -U eanhl -d eanhl -Atc "select 'restored matches', count(*), max(played_at) from matches"
docker exec eanhl-restoretest-b2 psql -U eanhl -d eanhl -Atc "select 'restored tables', count(*) from pg_tables where schemaname='public'"
echo "== live for comparison"
docker exec eanhl-team-website-db-1 psql -U eanhl -d eanhl -Atc "select 'live matches', count(*), max(played_at) from matches"
