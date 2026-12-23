#!/usr/bin/env bash
# Kiểm tra đóng gói trước khi ship (chạy local hoặc trong CI):
#   - cú pháp script/source, file bắt buộc trong image
#   - test backend (node:test) + build frontend (tsc + vite)
#   - docker compose config + helm lint/template (nếu có docker/helm trên máy)
# Tuỳ chọn: ./scripts/verify.sh --docker [registry] [tag]  → build thêm 3 image ứng dụng.
set -euo pipefail
ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT_DIR"

step() { printf '\n→ %s\n' "$1"; }
fail() { echo "✗ $1" >&2; exit 1; }

step "Kiểm tra file đóng gói bắt buộc"
required=(
  docker-compose.yml
  .env.example
  README.md CHANGELOG.md CONTRIBUTING.md CLAUDE.md AGENTS.md LICENSE
  docs/README.md docs/ARCHITECTURE.md docs/API.md docs/DEPLOYMENT.md docs/SECURITY.md docs/OPERATIONS.md docs/CODING_STANDARDS.md docs/POC.md
  docs/adr/README.md charts/bank-ai-guardrail/README.md
  backend/Dockerfile backend/rag.js backend/server.js backend/agent.js backend/setup.js
  backend/lib/rag/service.js backend/lib/rag/extract.js backend/data/knowledge
  backend/lib/consoleServer.js backend/console-ui/index.html backend/console-ui/app.js
  backend/lib/pocServer.js backend/lib/poc/cases.js backend/lib/poc/language.js backend/lib/poc/model.js backend/lib/poc/mode.js backend/lib/chat/systemPromptSetting.js backend/lib/chat/thinkLevelSetting.js backend/lib/poc/runner.js backend/lib/poc/screening.js backend/lib/poc/tools.js backend/lib/poc/workflow.js backend/lib/guardrailRuntime.js backend/data/poc/poc-cases.json backend/data/poc/derived-probes.json
  frontend/src/poc/PocApp.tsx frontend/src/poc/PocTranscript.tsx frontend/src/hooks/usePocCatalog.ts frontend/src/hooks/usePocRunner.ts frontend/src/hooks/usePocStorage.ts frontend/src/lib/pocApi.ts frontend/src/lib/pocBatch.ts frontend/src/lib/pocFormat.ts frontend/src/lib/pocStorage.ts frontend/src/lib/pocText.ts frontend/src/types/poc.ts frontend/src/styles/poc.css
  frontend/Dockerfile frontend/server.mjs frontend/src/components/ChatWidget.tsx
  gateway/config.yaml gateway/guardrails.yaml gateway/entrypoint.sh gateway/pii_redaction.py gateway/ollama_target.py
  mcp/Dockerfile
  charts/bank-ai-guardrail/Chart.yaml charts/bank-ai-guardrail/values.yaml
  scripts/bootstrap.sh scripts/setup-litellm-keys.sh scripts/build-images.sh
)
for f in "${required[@]}"; do
  [ -e "$f" ] || fail "Thiếu file/thư mục bắt buộc: $f"
done

step "Kiểm tra cú pháp shell + Node"
for f in scripts/*.sh; do bash -n "$f"; done
sh -n gateway/entrypoint.sh
if [ -f charts/bank-ai-guardrail/files/entrypoint.sh ]; then sh -n charts/bank-ai-guardrail/files/entrypoint.sh; fi
for f in backend/*.js frontend/server.mjs; do node --check "$f"; done
for f in backend/lib/poc/*.js backend/lib/pocServer.js backend/lib/guardrailRuntime.js; do node --check "$f"; done
echo "  shell + JS syntax OK"

step "Lint + format check (ESLint + Prettier, nếu đã cài tooling ở root)"
if [ -x node_modules/.bin/eslint ] && [ -x node_modules/.bin/prettier ]; then
  npm run lint
  npm run format:check
else
  echo "  ⚠ bỏ qua: chưa chạy 'npm ci' ở thư mục gốc (CI luôn cài và chạy bước này)"
fi

step "Test backend (node --test)"
if [ ! -d backend/node_modules ]; then
  echo "  backend/node_modules chưa có → npm ci"
  (cd backend && npm ci --no-audit --no-fund)
fi
(cd backend && node --test)

step "Test frontend (edge server + POC logic)"
node -e "const [maj,min]=process.versions.node.split('.').map(Number); if (maj < 22 || (maj === 22 && min < 18)) { console.error('Cần Node >= 22.18 để chạy frontend tests (type stripping).'); process.exit(1); }"
if [ ! -d frontend/node_modules ]; then
  echo "  frontend/node_modules chưa có → npm ci"
  (cd frontend && npm ci --no-audit --no-fund)
fi
node --test frontend/test/*.test.mjs
npm --prefix frontend run test:a11y

step "Build frontend (tsc --noEmit + vite build)"
(cd frontend && npm run build)

step "Kiểm tra docker-compose"
if command -v docker >/dev/null 2>&1 && docker compose version >/dev/null 2>&1; then
  CHECK_ENV="$ROOT_DIR/.env"
  TMP_ENV=""
  if [ ! -f "$CHECK_ENV" ]; then
    # Cho phép verify trên checkout sạch (chưa có .env): dùng .env.example + secret giả để render compose.
    TMP_ENV="$(mktemp)"
    cp .env.example "$TMP_ENV"
    {
      echo "LITELLM_MASTER_KEY=sk-verify-only-1234567890abcdef"
      echo "BANK_MCP_TOKEN_SECRET=verify-only-secret-1234567890"
      echo "STAFF_API_KEY=verify-only-staff-1234567890"
    } >> "$TMP_ENV"
    CHECK_ENV="$TMP_ENV"
  fi
  docker compose --env-file "$CHECK_ENV" config >/dev/null
  if [ -n "$TMP_ENV" ]; then rm -f "$TMP_ENV"; fi
  echo "  docker compose config OK"
elif command -v docker-compose >/dev/null 2>&1; then
  if [ -f .env ]; then docker-compose config >/dev/null; else
    TMP_ENV="$(mktemp)"; cp .env.example "$TMP_ENV"
    printf 'LITELLM_MASTER_KEY=sk-verify-only-1234567890abcdef\nBANK_MCP_TOKEN_SECRET=verify-only-secret-1234567890\nSTAFF_API_KEY=verify-only-staff-1234567890\n' >> "$TMP_ENV"
    docker-compose --env-file "$TMP_ENV" config >/dev/null && rm -f "$TMP_ENV"
  fi
  echo "  docker-compose config OK"
else
  echo "  ⚠ bỏ qua: chưa có docker compose trên máy"
fi

step "Kiểm tra Helm chart"
if command -v helm >/dev/null 2>&1; then
  helm lint charts/bank-ai-guardrail
  helm template bank charts/bank-ai-guardrail >/dev/null
  echo "  helm lint + template OK"
else
  echo "  ⚠ bỏ qua: chưa có helm trên máy"
fi

if [ "${1:-}" = "--docker" ]; then
  step "Build image ứng dụng"
  ./scripts/build-images.sh "${2:-bank-ai-guardrail}" "${3:-verify}"

  step "Che dữ liệu cá nhân và đổi địa chỉ Ollama trong image LiteLLM thật (không có mạng)"
  docker run --rm --network none -v "$ROOT_DIR:/repo:ro" --entrypoint python3 ghcr.io/berriai/litellm:main-stable \
    /repo/backend/test/gateway/litellm_check.py
fi

echo
echo "✓ Đóng gói hợp lệ: sẵn sàng ship/run trên Docker Compose và Helm."
