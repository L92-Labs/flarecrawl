#!/usr/bin/env bash
# Live smoke against deployed API + playground proxy.
#   FLARECRAWL_E2E=1 FLARECRAWL_API_KEY=fc-… ./scripts/e2e-live.sh
set -euo pipefail
: "${FLARECRAWL_E2E:?set FLARECRAWL_E2E=1}"
: "${FLARECRAWL_API_KEY:?missing FLARECRAWL_API_KEY}"
API="${FLARECRAWL_API_URL:-http://127.0.0.1:8787}"
WEB="${FLARECRAWL_WEB_URL:-http://localhost:3000}"

echo "== API root =="
curl -fsS "$API/" | head -c 200; echo

echo "== API scrape =="
curl -fsS -X POST "$API/v2/scrape" \
  -H "Authorization: Bearer $FLARECRAWL_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","formats":["markdown"]}' \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("success"); print("ok", len(d["data"]["markdown"]))'

echo "== Web landing =="
code=$(curl -sS -o /dev/null -w "%{http_code}" "$WEB/")
test "$code" = "200"

echo "== Web playground proxy =="
curl -fsS -X POST "$WEB/api/scrape" \
  -H "Content-Type: application/json" \
  -d '{"url":"https://example.com","formats":["markdown"]}' \
  | python3 -c 'import json,sys; d=json.load(sys.stdin); assert d.get("success"); print("ok", len(d["data"]["markdown"]))'

echo "all live checks passed"
