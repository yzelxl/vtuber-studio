#!/usr/bin/env bash
set -euo pipefail
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR/app"

if ! command -v node >/dev/null 2>&1; then
  echo "[!] Node.js не найден. Установи Node.js 18+ с https://nodejs.org/"
  exit 1
fi

if [ ! -d "node_modules/ws" ]; then
  echo "Устанавливаю зависимость ws..."
  npm install --omit=dev --no-audit --no-fund
fi

exec node server.mjs "$@"
