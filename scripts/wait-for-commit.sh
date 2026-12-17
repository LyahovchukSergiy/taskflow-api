#!/usr/bin/env bash
# Waits until GET /health on the live API reports EXPECTED_COMMIT.
#
# Render switches traffic to a new deploy only after its own health check
# passes, so "/health shows our commit" means "our build is live".
# A free instance may be asleep: the first request wakes it (~1 min).
#
# Usage: API_URL=https://… EXPECTED_COMMIT=<sha> scripts/wait-for-commit.sh
set -euo pipefail

: "${API_URL:?API_URL is not set}"
: "${EXPECTED_COMMIT:?EXPECTED_COMMIT is not set}"
TIMEOUT_SECONDS="${TIMEOUT_SECONDS:-900}"
INTERVAL_SECONDS="${INTERVAL_SECONDS:-15}"

deadline=$((SECONDS + TIMEOUT_SECONDS))
live=''

while [ "$SECONDS" -lt "$deadline" ]; do
  # -f: no body on HTTP errors; || true: a sleeping or restarting instance is not a failure yet.
  body="$(curl -sf --max-time 60 "$API_URL/health" || true)"
  live="$(printf '%s' "$body" | jq -r '.commit // empty' 2>/dev/null || true)"

  # Prefix match: works whether Render reports the full SHA or a short one (7+ chars).
  if [ "${#live}" -ge 7 ] && [ "${EXPECTED_COMMIT#"$live"}" != "$EXPECTED_COMMIT" ]; then
    echo "Live: $live (after ${SECONDS}s)"
    exit 0
  fi

  echo "Waiting: live commit is '${live:-unknown}', expected $EXPECTED_COMMIT (${SECONDS}s)"
  sleep "$INTERVAL_SECONDS"
done

echo "::error::After ${TIMEOUT_SECONDS}s the live commit is '${live:-unknown}', not $EXPECTED_COMMIT. Check Render > Events for a failed build or health check."
exit 1
