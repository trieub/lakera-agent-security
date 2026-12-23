#!/bin/sh
# Entrypoint LiteLLM: tạo config runtime từ config.yaml (+ guardrails.yaml nếu có Lakera credentials)
# để deployment không cần Lakera vẫn chạy bình thường.
set -eu

CONFIG_DIR="${GATEWAY_CONFIG_DIR:-/app/config}"
OUT="${GATEWAY_CONFIG_OUT:-/tmp/litellm-config.yaml}"
PORT="${LITELLM_PORT:-4000}"
WORKERS="${LITELLM_NUM_WORKERS:-1}"

if [ "${RAG_ENABLED:-true}" = "false" ]; then
  # Bootstrap minimal: rag-service không chạy → bỏ MCP server `rag` để LiteLLM không chờ/kết nối tới nó.
  sed '/# >>> rag-mcp/,/# <<< rag-mcp/d' "$CONFIG_DIR/config.yaml" > "$OUT"
  echo "[gateway] RAG_ENABLED=false — bỏ MCP server rag (chạy bootstrap --rag hoặc --full để bật RAG + bge-m3)"
else
  cp "$CONFIG_DIR/config.yaml" "$OUT"
fi
# LiteLLM tìm module của callback cạnh file config. Thiếu file thì dừng tại đây: không chạy gateway khi chưa có bộ che.
cp "$CONFIG_DIR/pii_redaction.py" "$(dirname "$OUT")/"
cp "$CONFIG_DIR/ollama_target.py" "$(dirname "$OUT")/"
if [ "${LANGFUSE_TRACING:-true}" = "false" ]; then
  # Langfuse không chạy → bỏ callback, nếu không LiteLLM thử gửi trace và báo lỗi sau mỗi lượt gọi model.
  sed -i '/^ *\(success\|failure\)_callback: \["langfuse"\]/d' "$OUT"
  echo "[gateway] LANGFUSE_TRACING=false — không gửi trace sang Langfuse"
fi
if [ -n "${LAKERA_API_KEY:-}" ] && [ -n "${LAKERA_PROJECT_ID:-}" ]; then
  printf '\n' >> "$OUT"
  cat "$CONFIG_DIR/guardrails.yaml" >> "$OUT"
  echo "[gateway] LiteLLM guardrails enabled: bank-lakera-guard (pre_call + post_call, monitor; policy ollama/*, chatbot bank-chat/* do backend kiểm duyệt)"
else
  echo "[gateway] LAKERA_API_KEY/LAKERA_PROJECT_ID trống — bỏ qua LiteLLM guardrail (backend/Console vẫn cấu hình riêng)"
fi

exec /app/docker-entrypoint.sh --config "$OUT" --port "$PORT" --num_workers "$WORKERS"
