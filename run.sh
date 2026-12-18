#!/usr/bin/env bash
# Coin Vision (Linux/macOS): http://127.0.0.1:8000
set -e
cd "$(dirname "$0")/backend"
[ -d .venv ] || python3 -m venv .venv
source .venv/bin/activate
[ -f .venv/.installed ] || { pip install -r requirements.txt && touch .venv/.installed; }
python -m uvicorn app:app --port 8000
