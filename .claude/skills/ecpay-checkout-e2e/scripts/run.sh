#!/usr/bin/env bash
# Runs the ECPay checkout E2E end to end: Playwright deps -> local server -> test -> cleanup.
# Usage: bash .claude/skills/ecpay-checkout-e2e/scripts/run.sh
# Env (optional): PORT (3001), HEADLESS=1, ADMIN_EMAIL, ADMIN_PASSWORD, E2E_DEPS_DIR
set -euo pipefail

SKILL_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PROJECT="$(cd "$SKILL_DIR/../../.." && pwd)"
PORT="${PORT:-3001}"
export TARGET_URL="http://localhost:${PORT}"
STAMP="$(date +%Y%m%d-%H%M%S)"
export OUT_DIR="$PROJECT/e2e-screenshots/$STAMP"
DEPS="${E2E_DEPS_DIR:-${TMPDIR:-/tmp}/ecpay-e2e-deps}"

cd "$PROJECT"

# 1. Playwright (npm package only; the browser is your installed Google Chrome)
if [ ! -d "$DEPS/node_modules/playwright" ]; then
  echo "Installing Playwright into $DEPS (first run only)..."
  mkdir -p "$DEPS"
  (cd "$DEPS" && npm init -y >/dev/null && npm install playwright --silent)
fi

# 2. Local server: reuse one that is already listening, otherwise start our own
SERVER_PID=""
CREATED_ENV=0
CREATED_DB=0
cleanup() {
  [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null || true
  if [ -n "$SERVER_PID" ]; then
    sleep 1
    [ "$CREATED_ENV" = 1 ] && rm -f "$PROJECT/.env"
    [ "$CREATED_DB" = 1 ] && rm -f "$PROJECT"/database.sqlite*
  fi
}
trap cleanup EXIT

# Never drive a real card flow against production credentials (checked before reusing a running server too).
if [ -f .env ] && grep -Eq '^ECPAY_ENV=production' .env; then
  echo "ABORT: ECPAY_ENV=production in .env. This skill only runs against ECPay staging." >&2
  exit 2
fi

if curl -s -o /dev/null "$TARGET_URL/"; then
  echo "Reusing the server already running on :$PORT (its database will get one extra paid order)."
else
  if [ ! -f .env ]; then cp .env.example .env; CREATED_ENV=1; fi
  [ -f database.sqlite ] || CREATED_DB=1
  # BASE_URL must match PORT: ECPay sends the browser back to it after payment.
  PORT="$PORT" BASE_URL="$TARGET_URL" node server.js > "${TMPDIR:-/tmp}/ecpay-e2e-server.log" 2>&1 &
  SERVER_PID=$!
  for _ in $(seq 1 40); do
    curl -s -o /dev/null "$TARGET_URL/" && break
    sleep 0.5
  done
  curl -s -o /dev/null "$TARGET_URL/" || { echo "Server did not start:"; cat "${TMPDIR:-/tmp}/ecpay-e2e-server.log"; exit 3; }
fi

# 3. Run the test
set +e
NODE_PATH="$DEPS/node_modules" node "$SKILL_DIR/scripts/checkout.e2e.js"
CODE=$?
set -e
echo "Screenshots: $OUT_DIR"
exit $CODE
