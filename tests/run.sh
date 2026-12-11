#!/bin/bash
# Runs every browser test, each against a fresh local database.
# Stops at the first file that fails.
set -eu
cd "$(dirname "$0")/.."
for t in e2e findings_test demo_test; do
  echo "== tests/$t.py"
  tests/reset.sh > /dev/null
  python3 "tests/$t.py"
done
pkill -f "wrangler dev" || true
echo "All tests passed."
