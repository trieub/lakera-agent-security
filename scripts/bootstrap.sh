#!/usr/bin/env bash
# One-command deployment cho mọi môi trường Docker:
#   1. Tạo .env + secret ngẫu nhiên nếu chưa có (không ghi đè .env hiện hữu)
#   2. Build + start stack (mặc định: core nhanh, bỏ qua Langfuse/Elasticsearch/Kibana)
#   3. Chạy setup container: tạo virtual key LiteLLM + ACCESS.md (--full thêm Langfuse + SIEM)
#   4. Làm mới kết quả phiên (audit log Console, chế độ POC; giữ cấu hình Lakera)
#   5. Recreate backend/bank-agent (+ rag-service ở --full/--rag) để nhận virtual key vừa tạo và session POC mới
# Cách dùng: ./scripts/bootstrap.sh [--full|--minimal|--rag|--init-env-only] [--reset]
#   --minimal (mặc định): core stack (ai-gateway, mcp, agent, backend, frontend, staff), KHÔNG chạy RAG
#             (rag-service + embedding bge-m3): tắt tải tài liệu và tool kho kiến thức để khởi động nhanh
#   --rag: core stack + chỉ bật thêm RAG (rag-service + bge-m3), không khởi động Langfuse/SIEM
#   --full: bật thêm RAG (profile rag) + observability (Langfuse) + siem (Elasticsearch/Kibana)
#   --reset: xoá sạch cấu hình Console (gồm API key Lakera đã nhập), nhật ký, hội thoại, tài liệu RAG
#            trước khi khởi động lại; giữ .env, LiteLLM, Langfuse và Elasticsearch
# Yêu cầu host: Docker + Docker Compose (bash). Không cần python/curl/node trên host.
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

FULL_STACK=0
WITH_RAG=0
INIT_ENV_ONLY=0
RESET_DATA=0
for arg in "$@"; do
  case "$arg" in
    --full) FULL_STACK=1 ;;
    --minimal|--fast) FULL_STACK=0 ;;
    --init-env-only) INIT_ENV_ONLY=1 ;;
    --reset) RESET_DATA=1 ;;
    --rag) WITH_RAG=1 ;;
    -h|--help)
      sed -n '2,14p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "Tùy chọn không hợp lệ: $arg (dùng --full, --minimal, --rag, --init-env-only hoặc --reset)" >&2
      exit 2
      ;;
  esac
done

if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  COMPOSE=(docker compose)
elif command -v docker-compose >/dev/null 2>&1; then
  COMPOSE=(docker-compose)
else
  echo "Cần Docker Engine + Docker Compose v2 (hoặc docker-compose) trước khi chạy bootstrap." >&2
  exit 1
fi

# Minimal/core mode skips optional observability + SIEM services (Compose profiles). An integration is switched off only
# when its service is not running: after an earlier --full run both keep working and must stay connected.
# RAG (rag-service + bge-m3 embeddings) runs only with --full or --rag (core + RAG only): minimal never starts it and
# stops a copy left by an earlier run, so the startup does not wait for the RAG service or load the embedding model.
LANGFUSE_ON=1
SIEM_ON=1
RAG_ON=1
if [ "$FULL_STACK" = "1" ]; then
  export RAG_ENABLED=true
  compose() { "${COMPOSE[@]}" --profile rag --profile observability --profile siem "$@"; }
else
  RUNNING="$("${COMPOSE[@]}" --profile rag --profile observability --profile siem ps --status running --services 2>/dev/null || true)"
  case "$RUNNING" in *langfuse-web*) ;; *) LANGFUSE_ON=0 ;; esac
  case "$RUNNING" in *elasticsearch*) ;; *) SIEM_ON=0 ;; esac
  STOP_RAG=0
  CORE_ENV=(env)
  [ "$LANGFUSE_ON" = "1" ] || CORE_ENV+=(LANGFUSE_TRACING=false)
  [ "$SIEM_ON" = "1" ] || CORE_ENV+=(SIEM_ENABLED=false)
  if [ "$WITH_RAG" = "1" ]; then
    # --rag: core + RAG only (Langfuse/SIEM follow the same "keep if already running" rule as minimal).
    export RAG_ENABLED=true
    compose() { "${CORE_ENV[@]}" "${COMPOSE[@]}" --profile rag "$@"; }
  else
    RAG_ON=0
    export RAG_ENABLED=false
    case "$RUNNING" in *rag-service*) STOP_RAG=1 ;; esac
    compose() { "${CORE_ENV[@]}" "${COMPOSE[@]}" "$@"; }
  fi
fi

rand_hex() {
  local n="${1:-24}"
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex "$n"
  else
    od -An -N"$n" -tx1 /dev/urandom | tr -d ' \n'
  fi
}

ENV_FILE="$ROOT_DIR/.env"
env_get() {
  [ -f "$ENV_FILE" ] || return 0
  grep -E "^$1=" "$ENV_FILE" | tail -1 | cut -d= -f2- || true
}
env_set() {
  local key="$1" value="$2" tmp
  tmp="$(mktemp "${ENV_FILE}.XXXXXX")"
  awk -v k="$key" -v v="$value" '
    BEGIN { done = 0 }
    index($0, k "=") == 1 { print k "=" v; done = 1; next }
    { print }
    END { if (!done) print k "=" v }
  ' "$ENV_FILE" > "$tmp"
  mv "$tmp" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
}

FRESH_ENV=0
if [ ! -f "$ENV_FILE" ]; then
  cp "$ROOT_DIR/.env.example" "$ENV_FILE"
  chmod 600 "$ENV_FILE"
  FRESH_ENV=1
fi

if [ "$FRESH_ENV" = "1" ]; then
  echo "→ Tạo .env mới với secret ngẫu nhiên (giữ tài khoản admin/Admin@1234 theo yêu cầu)"
  env_set LITELLM_MASTER_KEY "sk-$(rand_hex 24)"
  env_set STAFF_API_KEY "$(rand_hex 24)"
  env_set BANK_MCP_TOKEN_SECRET "$(rand_hex 24)"
  env_set LITELLM_SALT_KEY "sk-$(rand_hex 24)"
  env_set LITELLM_POSTGRES_PASSWORD "$(rand_hex 16)"
  env_set LANGFUSE_ENCRYPTION_KEY "$(rand_hex 32)"
  env_set LANGFUSE_SALT "$(rand_hex 16)"
  env_set LANGFUSE_NEXTAUTH_SECRET "$(rand_hex 32)"
  env_set LANGFUSE_POSTGRES_PASSWORD "$(rand_hex 16)"
  env_set LANGFUSE_CLICKHOUSE_PASSWORD "$(rand_hex 16)"
  env_set LANGFUSE_REDIS_PASSWORD "$(rand_hex 16)"
  env_set LANGFUSE_MINIO_ROOT_PASSWORD "$(rand_hex 16)"
  env_set LANGFUSE_INIT_PROJECT_PUBLIC_KEY "pk-lf-$(rand_hex 12)"
  env_set LANGFUSE_INIT_PROJECT_SECRET_KEY "sk-lf-$(rand_hex 24)"
  env_set LITELLM_UI_USERNAME "admin"
  env_set LITELLM_UI_PASSWORD "Admin@1234"
  env_set LANGFUSE_INIT_USER_EMAIL "admin@bank.local"
  env_set LANGFUSE_INIT_USER_NAME "admin"
  env_set LANGFUSE_INIT_USER_PASSWORD "Admin@1234"
fi

# Bổ sung các biến mới cho .env cũ mà không ghi đè giá trị đang có.
for key in APP_BIND BIND_ADDRESS PUBLIC_SCHEME PUBLIC_HOST LITELLM_BACKEND_KEY LITELLM_AGENT_KEY; do
  if ! grep -q "^${key}=" "$ENV_FILE"; then
    case "$key" in
      APP_BIND) env_set "$key" "0.0.0.0" ;;
      BIND_ADDRESS) env_set "$key" "127.0.0.1" ;;
      PUBLIC_SCHEME) env_set "$key" "http" ;;
      PUBLIC_HOST) env_set "$key" "localhost" ;;
      *) env_set "$key" "" ;;
    esac
  fi
done

# Base application image override (default matches .env.example; allows mirrors/private registry/offline tags).
if ! grep -q "^NODE_IMAGE=" "$ENV_FILE"; then
  env_set NODE_IMAGE "node:22-alpine"
fi
if ! grep -q "^FRONTEND_MAX_UPLOAD_BYTES=" "$ENV_FILE"; then
  env_set FRONTEND_MAX_UPLOAD_BYTES "8388608"
fi

# Bổ sung cấu hình RAG mặc định cho .env cũ (compose cũng có default, đây để .env tự tài liệu hoá).
for pair in \
  "RAG_EMBEDDING_MODEL=bank-rag/bge-m3" \
  "RAG_EMBED_BATCH=16" \
  "RAG_EMBED_TIMEOUT_MS=60000" \
  "RAG_MAX_UPLOAD_BYTES=5242880" \
  "RAG_MAX_CHARS=150000" \
  "RAG_MAX_DOCS_PER_CONVERSATION=10" \
  "RAG_MIN_SCORE=0.3"; do
  key="${pair%%=*}"
  value="${pair#*=}"
  if ! grep -q "^${key}=" "$ENV_FILE"; then
    env_set "$key" "$value"
  fi
done

# Đảm bảo các secret bắt buộc không rỗng (không đụng DB password của volume đã tồn tại).
if [ -z "$(env_get LITELLM_MASTER_KEY)" ] || [ "$(env_get LITELLM_MASTER_KEY)" = "sk-" ]; then
  env_set LITELLM_MASTER_KEY "sk-$(rand_hex 24)"
fi
if [ -z "$(env_get STAFF_API_KEY)" ]; then
  env_set STAFF_API_KEY "$(rand_hex 24)"
fi
if [ -z "$(env_get BANK_MCP_TOKEN_SECRET)" ]; then
  env_set BANK_MCP_TOKEN_SECRET "$(rand_hex 24)"
fi

if [ "$INIT_ENV_ONLY" = "1" ]; then
  echo "✓ Đã khởi tạo/kiểm tra .env (không khởi động stack)."
  exit 0
fi

# Nạp giá trị từ .env vào shell để biến cũ còn sót trong terminal cha không ghi đè tên mới
# (docker compose ưu tiên biến môi trường shell hơn file .env).
while IFS= read -r line || [ -n "$line" ]; do
  case "$line" in ''|\#*) continue ;; esac
  key="${line%%=*}"
  case "$key" in *[!A-Za-z0-9_]*) continue ;; esac
  [ "$line" = "$key" ] && continue
  export "$key=${line#*=}"
done < "$ENV_FILE"
# The startup mode decides RAG, not a stale value in .env.
if [ "$RAG_ON" = "1" ]; then export RAG_ENABLED=true; else export RAG_ENABLED=false; fi

if [ "$FULL_STACK" = "1" ]; then
  echo "→ Chế độ: FULL (core + RAG bge-m3 + Langfuse observability + Elasticsearch/Kibana SIEM)"
else
  if [ "$RAG_ON" = "1" ]; then
    echo "→ Chế độ: CORE + RAG (bật rag-service + bge-m3; không khởi động thêm Langfuse/SIEM; dùng --full để bật đầy đủ)"
  else
    echo "→ Chế độ: MINIMAL/core (không chạy RAG/bge-m3, không khởi động thêm Langfuse/SIEM; --rag bật RAG, --full bật đầy đủ)"
  fi
  [ "$LANGFUSE_ON" = "0" ] || echo "  Langfuse đang chạy → giữ kết nối."
  [ "$SIEM_ON" = "0" ] || echo "  Elasticsearch đang chạy → giữ kết nối SIEM."
fi

echo "→ Kiểm tra cấu hình compose"
compose config >/dev/null

if [ "${STOP_RAG:-0}" = "1" ]; then
  echo "→ Dừng rag-service (chế độ minimal không chạy RAG; dữ liệu trên volume rag-data được giữ)"
  "${COMPOSE[@]}" --profile rag stop rag-service >/dev/null
fi

echo "→ Build và khởi động stack"
if [ "${BOOTSTRAP_SKIP_BUILD:-0}" = "1" ]; then
  compose up -d
else
  compose up -d --build
fi

echo "→ Build setup container"
compose --profile tools build setup >/dev/null

# Tạo sẵn file để container root ghi đè in-place, giữ owner/mode của user host.
touch "$ROOT_DIR/ACCESS.md"
chmod 600 "$ROOT_DIR/ACCESS.md"

if [ "$FULL_STACK" = "1" ]; then
  echo "→ Chạy setup: LiteLLM virtual keys + Langfuse verify + Elastic/Kibana SIEM + ACCESS.md"
  compose --profile tools run --rm --no-deps setup
else
  echo "→ Chạy setup: LiteLLM virtual keys + ACCESS.md (bỏ qua Langfuse/SIEM)"
  compose --profile tools run --rm --no-deps -e SETUP_ONLY=litellm,access setup
fi

if [ "$RESET_DATA" = "1" ]; then
  echo "→ Xoá toàn bộ dữ liệu và cài đặt đã lưu (giữ .env, LiteLLM, Langfuse, Elasticsearch)"
  # Dừng các service đang ghi trước khi xoá volume; lỗi ở bất kỳ bước nào sẽ dừng script thay vì báo sạch giả.
  compose stop backend bank-agent rag-service >/dev/null
  wipe() { compose run --rm --no-deps -T "$1" sh -ec 'for dir in "$@"; do find "$dir" -mindepth 1 -delete; done' wipe "${@:2}"; }
  wipe backend /app/data/guardrail /app/data/conversations
  wipe bank-agent /app/data/conversations
  wipe rag-service /app/data/rag
  echo "  Đã đưa về trạng thái ban đầu."
elif echo "→ Làm mới kết quả phiên làm việc (giữ cấu hình Lakera)" && compose run --rm --no-deps -T backend sh -c 'rm -f /app/data/guardrail/events.jsonl /app/data/guardrail/poc-mode.json /app/data/guardrail/poc-guard-mode.json /app/data/guardrail/system-prompt.json' >/dev/null 2>&1; then
  echo "  Đã xoá nhật ký kiểm duyệt và đặt lại chế độ POC."
else
  echo "  Không làm mới được kết quả phiên (bỏ qua)." >&2
fi

RECREATE=(backend bank-agent)
[ "$RAG_ON" = "1" ] && RECREATE+=(rag-service)
echo "→ Recreate ${RECREATE[*]} để nạp virtual key mới và session POC mới"
compose up -d --force-recreate --wait --wait-timeout 180 "${RECREATE[@]}" >/dev/null

SCHEME="$(env_get PUBLIC_SCHEME)"; SCHEME="${SCHEME:-http}"
HOST="$(env_get PUBLIC_HOST)"; HOST="${HOST:-localhost}"
APP_PORT="$(env_get APP_PORT)"; APP_PORT="${APP_PORT:-8080}"
GW_PORT="$(env_get AI_GATEWAY_PORT)"; GW_PORT="${GW_PORT:-4000}"
echo "✓ Hoàn tất deployment."
echo "  Ứng dụng: ${SCHEME}://${HOST}:${APP_PORT}"
echo "  Guardrail Console: ${SCHEME}://${HOST}:${APP_PORT}/console/"
echo "  POC Workbench: ${SCHEME}://${HOST}:${APP_PORT}/poc"
echo "  LiteLLM Admin: ${SCHEME}://${HOST}:${GW_PORT}/ui/ (admin/Admin@1234)"
if [ "$LANGFUSE_ON" = "1" ]; then
  LF_PORT="$(env_get LANGFUSE_PORT)"; LF_PORT="${LF_PORT:-3005}"
  echo "  Langfuse: ${SCHEME}://${HOST}:${LF_PORT}"
fi
if [ "$SIEM_ON" = "1" ]; then
  KB_PORT="$(env_get KIBANA_PORT)"; KB_PORT="${KB_PORT:-5601}"
  echo "  Kibana: ${SCHEME}://${HOST}:${KB_PORT}"
fi
if [ "$RAG_ON" = "0" ]; then
  echo "  RAG (rag-service + bge-m3) đang tắt: không tải tài liệu, không tra kho kiến thức — chạy --rag (chỉ RAG) hoặc --full để bật"
fi
if [ "$LANGFUSE_ON$SIEM_ON" != "11" ]; then
  echo "  (Langfuse/SIEM chưa chạy nên đang tắt để khởi động nhanh — chạy lại với --full nếu cần)"
fi
echo "  Thông tin truy cập đầy đủ: ${ROOT_DIR}/ACCESS.md"
