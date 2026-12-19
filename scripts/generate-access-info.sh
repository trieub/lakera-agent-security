#!/usr/bin/env bash
# Sinh ACCESS.md từ .env hiện tại bằng Node trong setup container (không cần node/curl trên host).
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT="${1:-$ROOT_DIR/ACCESS.md}"
cd "$ROOT_DIR"
if [ ! -f .env ]; then
  echo "Chưa có .env — chạy ./scripts/bootstrap.sh trước." >&2
  exit 1
fi
if docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=(docker-compose)
else
  echo "Cần Docker Compose." >&2
  exit 1
fi
"${COMPOSE[@]}" --profile tools build setup >/dev/null
mkdir -p "$(dirname "$OUT")"
TMP="$(mktemp "${OUT}.XXXXXX")"
trap 'rm -f "$TMP"' EXIT
"${COMPOSE[@]}" --profile tools run --rm --no-deps -T setup node access.js --stdout > "$TMP"
chmod 600 "$TMP"
mv "$TMP" "$OUT"
trap - EXIT
chmod 600 "$OUT"
echo "Đã ghi thông tin truy cập vào: $OUT"
