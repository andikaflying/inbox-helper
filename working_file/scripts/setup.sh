#!/usr/bin/env bash
# Installs backend (Python venv) and frontend (npm) dependencies.
set -euo pipefail
cd "$(dirname "$0")/.."

# Pick a Python 3.10+; newest preview releases may lack prebuilt packages, so prefer 3.14..3.10.
PY="${PYTHON:-}"
if [ -z "$PY" ]; then
  for v in python3.14 python3.13 python3.12 python3.11 python3.10 python3; do
    if command -v "$v" >/dev/null 2>&1; then PY="$v"; break; fi
  done
fi
echo "Using $PY ($($PY --version))"

"$PY" -m venv backend/.venv
backend/.venv/bin/pip install --quiet --upgrade pip
backend/.venv/bin/pip install --quiet -r backend/requirements.txt
npm install --silent
npm --prefix frontend install --silent
echo "Setup complete. Start the app with: npm run dev"
