# Deployment

Use Docker Compose for a demo or a single host, and the [Helm chart](../charts/bank-ai-guardrail/README.md) for Kubernetes. Both run the same images. Complete the [hardening checklist](SECURITY.md#5-production-hardening-checklist) before any production use.

## 1. Prerequisites

| Need | Detail |
|---|---|
| Docker Engine 25+ with Compose v2.20+ | Or Kubernetes 1.27+ with Helm 3.14+ |
| Ollama | On the Docker host (default, `http://host.docker.internal:11434`) or on [another machine](#ollama-on-another-machine) |
| A chat model | `gpt-oss:20b` (default), `qwen3.8:27b` or `qwen3.5:9b` (the lightest, 7.6 GB). The model selector lists all three, so pull each one you want to use |
| `bge-m3` | Only with RAG |
| Lakera Guard API key and project ID | Set them in `.env` for everything, or enter them after the start behind the key icon of Chat and of POC. Each has its own connection. The one in `/console/` serves only the POC cases chosen there. Configure the detectors in the Lakera project |
| Node.js 22.18+ | Only for development and tests |

## 2. Configuration

`.env.example` lists the settings with their defaults. These are the ones you are most likely to change:

| Topic | Settings |
|---|---|
| Address | `APP_PORT` (8080), `APP_BIND` (`127.0.0.1`; `0.0.0.0` publishes the site on every network interface), `PUBLIC_SCHEME`, `PUBLIC_HOST` |
| Admin access | `ADMIN_BASIC_AUTH=user:password` protects `/console` and `/poc` |
| Models | `OLLAMA_BASE_URL`, `OLLAMA_ALLOWED_HOSTS`, `OLLAMA_MODEL`, `AGENT_MODEL`, `OLLAMA_THINK` (gpt-oss: `low`, `medium` or `high`; other models: `true` or `false`), `POC_MODEL_TIMEOUT_MS` (90 s per model call) |
| Links to Langfuse and Kibana | `LANGFUSE_PUBLIC_URL`, `KIBANA_PUBLIC_URL`, used in POC results. Optional: by default they are built from `PUBLIC_SCHEME`, `PUBLIC_HOST` and the ports |
| Lakera | `LAKERA_API_KEY`, `LAKERA_PROJECT_ID`: starting values of the Console, and of Chat and POC where these have none of their own. `LAKERA_BASE_URL`: the region, not shown in the Console |
| Own Lakera project of Chat and of POC (optional) | `LAKERA_CHAT_API_KEY`, `LAKERA_CHAT_PROJECT_ID`, `LAKERA_POC_API_KEY`, `LAKERA_POC_PROJECT_ID`. Starting values: what is saved behind the key icon wins, and Restore defaults returns to them. They are not checked with Lakera at the start |
| Lakera Platform (optional) | `LAKERA_PLATFORM_API_KEY` for the TC-026 policy panel and Lakera's own latency figures. Needs an Enterprise account at Lakera; a key of another account works for Guard but gets `401` here. Only here, the Console does not show it |
| Guardrail | `GUARDRAIL_MODE`, `GUARDRAIL_FAIL_MODE`, `GUARDRAIL_REQUIRE_ACTIVE`, `GUARDRAIL_IGNORED_DETECTORS` |
| Telegram alert (optional) | `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, `ATTACK_ALERT_THRESHOLD` (5). Starting values of the panel in `/console/`. See [Operations](OPERATIONS.md#telegram-alert-for-repeated-attacks) |
| Limits | `RATE_LIMIT_PER_MINUTE` (600 per IP; 0 switches it off), `RAG_MAX_UPLOAD_BYTES` (5 MB), `FRONTEND_MAX_UPLOAD_BYTES` (8 MB), `CONVERSATION_TTL_MS` (7 days) |
| Personal data in documents | `RAG_INGEST_ALLOW_PII` (`true` records it without blocking) |
| Base image | `NODE_IMAGE`, for a private registry or mirror |

Four things to know:

- **The Console wins over `.env`.** Lakera and `GUARDRAIL_*` values are used until you save settings in `/console/`. After that the saved settings apply. In the same way, `OLLAMA_BASE_URL`, `OLLAMA_MODEL` and `OLLAMA_THINK` are only the starting values for the Ollama address, the default model and the reasoning effort of gpt-oss. Without any of them the app starts in Monitor and at the low level.
- **`GUARDRAIL_REQUIRE_ACTIVE=true` is the exception.** It always comes from the environment. While Lakera is not configured or is switched off, chat answers `503` and uploads are refused.
- **Two Lakera addresses.** `LAKERA_BASE_URL` is for the backend, RAG service and agent. `LAKERA_API_BASE` is for LiteLLM. Set both when you use another region.
- **Self-hosted Lakera** needs its host in `LAKERA_ALLOWED_HOSTS`, and `LAKERA_ALLOW_HTTP_BASE_URL=true` if it has no TLS. The production images refuse other addresses.

### Ollama on another machine

1. On that machine, make Ollama listen on the network: set `OLLAMA_HOST=0.0.0.0` for the Ollama service and restart it. Allow TCP port 11434 in its firewall, **only from the Docker host**, because Ollama has no login.
2. Pull the models there: `ollama pull gpt-oss:20b`, and `ollama pull bge-m3` if you use RAG.
3. In `/console/`, under **Ollama connection**, choose **Another machine in the network**, enter its IP address, for example `192.168.1.50:11434`, and press **Check and apply**. No restart is needed. For a fixed value from the first start, set `OLLAMA_BASE_URL` in `.env` instead.

The Console accepts private IP addresses. List host names or public addresses in `OLLAMA_ALLOWED_HOSTS`, and use `https` for them: a plain connection carries the conversations unencrypted. `OLLAMA_API_KEY` is sent only to `OLLAMA_BASE_URL`, so a server that needs a key has to be set there. Use the same embedding model on both machines, or upload the RAG documents again.

### Advanced limits

These have safe defaults and are read directly by the Node services. Compose and Helm do not pass them on; add them to the service environment if you need them.

| Service | Variable (default) |
|---|---|
| Backend, agent | `AI_GATEWAY_STREAM_IDLE_TIMEOUT_MS` (60000), `AI_GATEWAY_MAX_STREAM_BYTES` (2 MB), `AI_GATEWAY_MAX_OUTPUT_CHARS` (100000), `AI_GATEWAY_MAX_TOOL_CALLS` (8), `RAG_UPLOAD_TIMEOUT_MS` (180000), `RAG_DELETE_TIMEOUT_MS` (10000), `AGENT_MAX_BODY_BYTES` (8 MB), `TELEGRAM_API_URL` (`https://api.telegram.org`) |
| POC | `POC_IMPORT_MAX_BYTES` (4 MB), `POC_ORG_MAX_DATASETS` (5), `POC_ORG_MAX_SAMPLES` (2000), `POC_ORG_MAX_PROMPT_CHARS` (20000), `POC_ORG_TTL_MS` (4 h), `POC_UPLOAD_MAX_TOTAL_BYTES` (32 MB) |
| Lakera Platform | `LAKERA_PLATFORM_ALLOWED_HOSTS`, `LAKERA_PLATFORM_TIMEOUT_MS` (8000), `LAKERA_PLATFORM_LOGS_TIMEOUT_MS` (4000), `LAKERA_PLATFORM_LOGS_RETRY_MS` |

## 3. Docker Compose

```bash
./scripts/bootstrap.sh
```

The script creates `.env` with random secrets if there is none, builds and starts the stack, creates the LiteLLM keys and writes the addresses and passwords to `ACCESS.md`. Running it again is safe: it keeps `.env` and your data, but clears the screening log, the POC mode and POC results, and switches the system prompt on. The reasoning effort is kept.

| Option | Effect |
|---|---|
| `--minimal`, `--fast` | Core stack only (default). Stops a running RAG service and keeps its data |
| `--rag` | Core and RAG |
| `--full` | Core, RAG, Langfuse, Elasticsearch and Kibana |
| `--reset` | Also delete saved settings, conversations and uploads. See [Restore defaults](OPERATIONS.md#restore-defaults) |
| `--init-env-only` | Only create or complete `.env` |

Without `--full`, Langfuse and Elasticsearch stay connected if they are already running. Set `BOOTSTRAP_SKIP_BUILD=1` to start without building.

### Run Compose yourself

Optional services are Compose profiles, and each has a switch that must match:

| Profile | Services | Switch | Compose default |
|---|---|---|---|
| `rag` | RAG service | `RAG_ENABLED` | `false` |
| `observability` | Langfuse and its databases | `LANGFUSE_TRACING` | `true` |
| `siem` | Elasticsearch, Kibana | `SIEM_ENABLED` | `true` |
| `tools` | Setup job | | |

```bash
# Core and RAG, without Langfuse and SIEM
RAG_ENABLED=true LANGFUSE_TRACING=false SIEM_ENABLED=false \
  docker compose --profile rag up -d --build --wait

# First start only: create the LiteLLM keys, then load them
docker compose --profile tools run --rm --no-deps -e SETUP_ONLY=litellm,access setup
RAG_ENABLED=true LANGFUSE_TRACING=false SIEM_ENABLED=false \
  docker compose --profile rag up -d --wait
```

`gateway/` is mounted into the container. After a change there, run `docker compose restart ai-gateway`.

## 4. Images

Compose builds one backend image and shares it between the backend, RAG service, agent, staff API and setup job. To build and publish the three application images:

```bash
./scripts/build-images.sh registry.example.com/bank 1.6.0
for name in backend frontend mcp-server; do docker push "registry.example.com/bank/$name:1.6.0"; done
```

All three use the same base image, `NODE_IMAGE`. The infrastructure images come from third-party registries and are not all pinned. Pin their digests and mirror them before production.

### Without Internet access

Prepare the images on a connected host:

```bash
ALL="--profile rag --profile observability --profile siem --profile tools"
docker compose $ALL build
docker compose $ALL pull --ignore-buildable
docker save -o bank-images.tar $(docker compose $ALL config --images | sort -u)
```

Copy the archive and the repository to the target host. Keep the same folder name, because Compose uses it in the image names. `bootstrap.sh` always builds the setup image, so start the stack without it:

```bash
docker load -i bank-images.tar
./scripts/bootstrap.sh --init-env-only
export RAG_ENABLED=true
PROFILES="--profile rag --profile observability --profile siem"
docker compose $PROFILES up -d --no-build --wait
docker compose --profile tools run --rm --no-deps setup
docker compose $PROFILES up -d --no-build --wait     # loads the new keys
```

## 5. Kubernetes

The [chart README](../charts/bank-ai-guardrail/README.md) has the install command, all values, and upgrade and rollback steps. The chart always deploys the full stack, including RAG, Langfuse and Elasticsearch.

## 6. TLS and reverse proxy

- Terminate TLS at the ingress and forward `X-Forwarded-Proto: https`. Turn on HSTS with `ENABLE_HSTS=true` (Compose) or `frontendProxy.hsts: true` (Helm).
- Allow bodies of 8 MB and timeouts of 300 seconds, and do not buffer responses: chat and uploads are streamed.
- Set the rate limit at the ingress. The built-in limit [sees only the ingress address](SECURITY.md#rate-limit-behind-an-ingress).
- Do not publish LiteLLM, Langfuse, Elasticsearch, Kibana or the staff API.

## 7. Check the deployment

1. All services are healthy: `docker compose ps` or `kubectl get pods`.
2. `/healthz` and `/api/ping` answer `200`.
3. The connection test in `/console/` succeeds, and `/api/guardrail/status` shows `active: true`.
4. A banking question in the chat gets an answer.
5. With RAG: `/api/rag/status` shows `knowledgeBase.ready: true`, and a question about an uploaded file gets an answer with a source.
6. `/console` and `/poc` ask for credentials from outside, if you set them.

## 8. Upgrade

Back up the volumes first ([how](OPERATIONS.md#3-back-up-and-restore)). Deploy all application images of a release together.

### After 1.6.0

- Rebuild with `./scripts/bootstrap.sh` and the option you normally use. The backend image is now shared, so the old images `<project>-rag-service`, `<project>-bank-agent`, `<project>-staff-api` and `<project>-setup` are no longer used and can be removed.
- If you do not use `bootstrap.sh`, run `docker compose up -d ai-gateway backend` once. The gateway has new settings, and a restart alone does not pass them on.
- LiteLLM now refuses `/v1/responses`, `/v1/messages` and `/v1/completions`. Move other clients to `/v1/chat/completions`.
- Restart ClickHouse once to switch off its diagnostic logs, which could make Langfuse drop traces: `docker compose --profile observability restart langfuse-clickhouse`, or restart the matching pod on Kubernetes. The old `system.*_log` tables stay on disk and can be dropped.
- `OLLAMA_THINK=low`, `medium` or `high` now applies to gpt-oss only. Other models no longer receive a level.
- **New defaults:** guardrail mode `monitor` instead of `enforce`, and reasoning effort `low` instead of `medium`. They apply where nothing was saved in `/console/` or set in `.env` or the Helm values. Set `GUARDRAIL_MODE=enforce` to keep blocking.
- **Check `APP_BIND`.** An earlier `bootstrap.sh` may have added `APP_BIND=0.0.0.0` to your `.env`, which publishes the site on every network interface. Set `127.0.0.1` to keep it local.
- **Enter the Lakera key again for Chat and POC.** A key that was only saved in `/console/` no longer screens them: it serves only the POC cases chosen there. Set `LAKERA_API_KEY` and `LAKERA_PROJECT_ID` in `.env`, or enter them behind the key icon of Chat and of POC. Until then Lakera screens nothing in Chat, and the Console overview says so. A key in `.env` keeps working.
- `LAKERA_PLATFORM_PROJECT_ID` is no longer read: the Platform API uses the project that TC-025 is screened with.
- `LAKERA_PLATFORM_API_KEY` in `.env` now takes effect in Compose. A key that was saved in `/console/` still wins. The Console no longer shows this key and the region: set them in `.env`.
- Documents that Lakera flagged in Monitor are screened again when the chat runs in Enforce, so an answer that used one may now be refused.
- POC cases outside G1 now run as customer `C002`, and the sample data was corrected. Do not compare results with earlier exports.

### Upgrading from 1.5.0

- Compose now starts **without RAG** by default. Use `--rag` or `--full` if you need document upload, the knowledge base or TC-004. Existing documents are kept.
- Documents stored before 1.6.0 have no screening summary, so chat shows no Lakera warning for them. Upload them again to get one.
- Helm values did not change.

### Upgrading from 1.4.0

- Internal headers and token scopes changed. Services from different versions reject each other's tokens.
- Run the setup job again: key aliases, model groups and MCP server names changed.
- Existing Langfuse volumes keep their original project and keys. Reset them, or keep the old values in `.env`.
- The RAG service seeds the knowledge base again on the first start. A custom `RAG_KNOWLEDGE_DIR` must hold its files at the top level.
- Update saved filters in Langfuse, Lakera and the SIEM: traces are now named `Bank Assistant Chat`, and the POC user is `bank-poc`.
- Browsers fall back to the default skin once.
