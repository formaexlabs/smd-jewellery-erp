#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
if [ ! -f .venv/bin/python ]; then python3 -m venv .venv; fi
.venv/bin/python -m pip install -r requirements.txt
if [ ! -f smd_data.sqlite3 ]; then
  read -r -s -p "Choose a new unique owner password (at least 12 characters): " SMD_ADMIN_PASSWORD
  printf '\n'
  export SMD_ADMIN_PASSWORD
fi
printf 'Open http://127.0.0.1:8000 - username: owner\n'
.venv/bin/python -m uvicorn app:app --host 127.0.0.1 --port 8000
