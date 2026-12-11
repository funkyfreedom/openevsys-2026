#!/bin/bash
# Starts the app locally with an empty database (http://127.0.0.1:8787).
# Stops any running local copy first, so run it before each test file.
set -u
pkill -f "wrangler dev" ; pkill -f workerd; sleep 1
cd "$(dirname "$0")/.." && rm -rf .wrangler/state
export WRANGLER_SEND_METRICS=false
# tables are created by the app on first start
(nohup npx wrangler dev --local --port 8787 --ip 127.0.0.1 > /tmp/dev.log 2>&1 &)
for i in $(seq 1 30); do curl -s -o /dev/null http://127.0.0.1:8787/login && break; sleep 1; done
echo ready
