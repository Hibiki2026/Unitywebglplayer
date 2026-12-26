#!/usr/bin/env bash
# Build the exact commit Render checked out; preserve the existing Lite transform.
set -euo pipefail
printf '%s' "$RESCUE_SCRIPT" | base64 -d | bash
test -s dist/index.html
python3 inject-site-gate.py dist
test -s dist/site-gate-v6.js
