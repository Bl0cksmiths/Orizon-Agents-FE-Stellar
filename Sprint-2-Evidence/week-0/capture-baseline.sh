#!/usr/bin/env bash
# Sprint 2 "before" snapshot. GETs only; no secrets; no outside operator ids; never modifies agents.
# Dry-run on 17 Dec 2026: agents 1275; sow_metrics took 25 min, exit 4 (RPC busy on the ledger read);
# block + Markdown held no outside wallet, raw.json held 1,252 (hence the private folder).
set -euo pipefail
API="${ORIZON_API:-https://orizon-agents-be-stellar.onrender.com}"
SITE="${ORIZON_SITE:-https://orizons.xyz}"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
: "${BE_DIR:?set BE_DIR to a backend checkout}" "${SC_DIR:?set SC_DIR to a contracts checkout}"
BE_PYTHON="${BE_PYTHON:-$BE_DIR/.venv/bin/python}"   # the backend's own environment
[ -x "$BE_PYTHON" ] || { echo "set BE_PYTHON to the backend's python (no $BE_PYTHON)" >&2; exit 2; }
OUT="$ROOT/Sprint-2-Evidence/week-0/$(date -u +%Y-%m-%dT%H%MZ)"; mkdir -p "$OUT"
get() { curl -fsS --max-time 90 -H 'Accept: application/json' "$1" -o "$OUT/$2"; echo "$(date -u +%FT%TZ) $1 -> $2"; }
get "$API/health" health.json
get "$API/readiness" readiness.json
get "$API/api/stellar/network" network.json
python3 -c 'import json,sys; sys.exit(0 if json.load(open(sys.argv[1]))["network"]=="testnet" else 3)' "$OUT/network.json"
get "$API/api/metrics/overview" overview.json
# Adoption: aggregate objects kept; id lists reduced to their length.
curl -fsS --max-time 120 "$API/api/ecosystem/adoption" | python3 -c '
import json, sys
d = json.load(sys.stdin)
keep = {k: d[k] for k in ("network","generated_at","window_days","targets","totals","met","coverage","degraded","complete") if k in d}
keep["counts"] = {k: len(d.get(k) or []) for k in ("operators","excluded","unreadable_agents")}
print(json.dumps(keep, indent=2))' > "$OUT/adoption-counts.json"
# Agent COUNT through the cursor; ids are never written to disk.
n=0; cur=""
while :; do
  hdr="$(mktemp)"
  c=$(curl -fsS --max-time 90 -D "$hdr" "$API/api/agents?fields=id&limit=1000${cur:+&cursor=$cur}" | python3 -c 'import json,sys; print(len(json.load(sys.stdin)))')
  n=$((n + c)); cur=$(tr -d '\r' < "$hdr" | awk 'tolower($1)=="x-next-cursor:"{print $2}'); rm -f "$hdr"
  [ -z "$cur" ] && break
done
echo "agents $n" > "$OUT/counts.txt"
get "$SITE/" home.html
# Each value is read first, so a failed git call stops the script instead of
# leaving a blank line in the freeze record.
reg=$(sha256sum "$ROOT/lib/team-wallets.json" | cut -d' ' -f1)
fe=$(git -C "$ROOT" rev-parse --short origin/main)
be=$(git -C "$BE_DIR" rev-parse --short origin/main)
sc=$(git -C "$SC_DIR" rev-parse --short origin/main)
printf 'team_wallets.sha256 %s\nFE main %s\nBE main %s\nSC main %s\n' "$reg" "$fe" "$be" "$sc" > "$OUT/freeze.txt"
# SOW metrics (~25-60 min: it reads every agent on-chain). Exit 4 = some metric not
# measured, usually the public RPC answering "preflight queue full": retry, then record.
# raw.json holds outside operators' wallets and ids, so it stays in a private folder
# outside the repo; only the consent-safe block and Markdown are committed.
PRIV="${ORIZON_PRIVATE_DIR:-$HOME/.orizon-evidence-private}/$(basename "$OUT")"; mkdir -p "$PRIV" "$OUT/sow-metrics"
rc=4; try=0
while [ "$rc" -eq 4 ] && [ "$try" -lt 3 ]; do
  try=$((try + 1)); rc=0
  ( cd "$BE_DIR" && "$BE_PYTHON" -m scripts.sow_metrics --out-dir "$PRIV" ) || rc=$?
  [ "$rc" -eq 4 ] && [ "$try" -lt 3 ] && sleep 120
done
[ "$rc" -eq 0 ] || [ "$rc" -eq 4 ] || { echo "sow_metrics failed (exit $rc)" >&2; exit "$rc"; }
cp "$PRIV/sow-metrics.block.json" "$PRIV/sow-metrics.md" "$OUT/sow-metrics/"
echo "sow_metrics exit $rc after $try run(s); 4 means some metrics are 'not measured' (see the Markdown)" > "$OUT/sow-metrics/exit.txt"
# Id-leak gate: the only G-addresses allowed in the baseline are team wallets.
# On a hit the whole capture moves out of the repo, so it cannot be committed by mistake.
python3 - "$OUT" "$ROOT/lib/team-wallets.json" <<'PY' || { mv "$OUT" "$PRIV.quarantined"; echo "capture moved to $PRIV.quarantined" >&2; exit 1; }
import json, os, re, sys
team = {w["address"] for w in json.load(open(sys.argv[2]))["wallets"]}
bad = []
for d, _, fs in os.walk(sys.argv[1]):
    for f in fs:
        t = open(os.path.join(d, f), errors="ignore").read()
        n = len(set(re.findall(r"\bG[A-Z2-7]{55}\b", t)) - team)
        if n: bad.append(f"{f}: {n}")
if bad: sys.exit("outside wallet addresses found: " + ", ".join(bad))
PY
( cd "$OUT" && find . -type f ! -name SHA256SUMS -print0 | sort -z | xargs -0 sha256sum > SHA256SUMS )
