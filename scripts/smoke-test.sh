#!/usr/bin/env bash
# Post-deploy smoke test against the live API.
#
# Proves, in a few requests, that the new version serves traffic, the JWT guard
# is on, and the database is reachable: register / login, a protected endpoint,
# and one task created and deleted again. A dedicated smoke user is used; it is
# registered on the first run.
#
# Every request carries X-Request-Id "smoke-<run>-<step>", so a failed step can
# be found in Render > Logs by that id. Response bodies are never printed:
# the login response contains a token.
#
# Usage: API_URL=https://… SMOKE_USER_EMAIL=… SMOKE_USER_PASSWORD=… scripts/smoke-test.sh
set -euo pipefail

: "${API_URL:?API_URL is not set}"
: "${SMOKE_USER_EMAIL:?SMOKE_USER_EMAIL is not set}"
: "${SMOKE_USER_PASSWORD:?SMOKE_USER_PASSWORD is not set}"
RUN="${GITHUB_RUN_ID:-local}"

body_file="$(mktemp)"
trap 'rm -f "$body_file"' EXIT
step=0
status=''

# call METHOD PATH [JSON_BODY] [TOKEN]: sets $status, keeps the body in $body_file.
call() {
  local method="$1" path="$2" data="${3:-}" token="${4:-}"
  step=$((step + 1))
  request_id="smoke-${RUN}-${step}"
  local args=(-sS --max-time 60 -o "$body_file" -w '%{http_code}' -X "$method" -H "X-Request-Id: $request_id")
  if [ -n "$data" ]; then
    args+=(-H 'Content-Type: application/json' --data "$data")
  fi
  if [ -n "$token" ]; then
    args+=(-H "Authorization: Bearer $token")
  fi
  status="$(curl "${args[@]}" "$API_URL$path")"
  echo "$method $path -> $status (X-Request-Id: $request_id)"
}

# expect STATUS...: fails the run unless $status is one of the arguments.
expect() {
  local allowed
  for allowed in "$@"; do
    [ "$status" = "$allowed" ] && return 0
  done
  echo "::error::Expected HTTP $*, got $status. Search Render > Logs for $request_id"
  exit 1
}

credentials="$(jq -cn --arg email "$SMOKE_USER_EMAIL" --arg password "$SMOKE_USER_PASSWORD" \
  '{email: $email, password: $password}')"

call GET /health
expect 200

# The guard is on: a protected route without a token is rejected.
call GET /tasks
expect 401

call POST /auth/login "$credentials"
expect 200 401
if [ "$status" = 401 ]; then
  # First run against this database: create the smoke user, then log in.
  call POST /auth/register "$credentials"
  expect 201
  call POST /auth/login "$credentials"
  expect 200
fi
token="$(jq -r '.accessToken' "$body_file")"
# Defence in depth: the token is never printed, but if it ever were, Actions would mask it.
# Only inside Actions: in a plain terminal this line would print the token itself.
if [ "${GITHUB_ACTIONS:-}" = true ]; then
  echo "::add-mask::$token"
fi

call GET /auth/me '' "$token"
expect 200

call POST /tasks "$(jq -cn --arg title "smoke test run $RUN" '{title: $title}')" "$token"
expect 201
task_id="$(jq -r '.id' "$body_file")"

call GET "/tasks/$task_id" '' "$token"
expect 200

call DELETE "/tasks/$task_id" '' "$token"
expect 204

echo "Smoke test passed: $step requests"
