# Deployment

This document explains how to install, configure, verify, and upgrade Bank AI
Guardrail. Use Docker Compose for a demo or a single host. For Kubernetes, use
the [Helm chart](../charts/bank-ai-guardrail/README.md). Both run the same
images.

Before you use the stack in production, complete the
[production hardening checklist](SECURITY.md#production-hardening-checklist).

## Before you begin

Make sure that you have the following:

- Docker Engine 25 or later with Compose v2.20 or later. For Kubernetes, you
  need Kubernetes 1.27 or later and Helm 3.14 or later.
- Ollama on the Docker host, or on
  [another machine](#run-ollama-on-another-machine). By default, the stack
  connects to `http://host.docker.internal:11434`.
- At least one chat model: `gpt-oss:20b` (default), `qwen3.8:27b`, or
  `qwen3.5:9b`. The smallest is `qwen3.5:9b` with 7.6 GB. The model selector
  lists all three, so pull each model that you want to use.
- The embedding model `bge-m3`, if you use RAG.
- A Lakera Guard API key and project ID. In the Lakera project, enable the
  detectors that you need.

For development and tests, you also need Node.js 22.18 or later.

## Deploy with Docker Compose

To start the core stack, run the bootstrap script:

```bash
./scripts/bootstrap.sh
```

The script does the following:

1. Creates `.env` with random secrets, if the file doesn't exist.
2. Builds and starts the services.
3. Creates the LiteLLM keys.
4. Writes the addresses and passwords to `ACCESS.md`.

The script accepts the following options:

| Option | Effect |
|---|---|
| `--minimal`, `--fast` | Starts the core stack only. This is the default. Stops a running RAG service but keeps its data |
| `--rag` | Starts the core stack and RAG |
| `--full` | Starts the core stack, RAG, Langfuse, Elasticsearch, and Kibana |
| `--reset` | Also deletes saved settings, conversations, and uploads. See [Restore the defaults](OPERATIONS.md#restore-the-defaults) |
| `--init-env-only` | Creates or completes `.env` and starts nothing |

You can run the script again at any time. It keeps `.env`, your data, and the
reasoning effort. It clears the screening log, the POC mode, and the POC
results, and it turns the system prompt on.

If Langfuse and Elasticsearch are already running, the script keeps them
connected even without `--full`. To start without building the images, set
`BOOTSTRAP_SKIP_BUILD=1`.

### Run Compose commands directly

Optional services are Compose profiles. Each profile has a setting that must
match:

| Profile | Services | Setting | Default in Compose |
|---|---|---|---|
| `rag` | RAG service | `RAG_ENABLED` | `false` |
| `observability` | Langfuse and its databases | `LANGFUSE_TRACING` | `true` |
| `siem` | Elasticsearch and Kibana | `SIEM_ENABLED` | `true` |
| `tools` | Setup job | None | None |

> **Caution:** If you run `docker compose up` without `RAG_ENABLED=true`,
> Compose turns RAG off.

The following example starts the core stack and RAG, without Langfuse and
Elasticsearch:

```bash
export RAG_ENABLED=true LANGFUSE_TRACING=false SIEM_ENABLED=false
docker compose --profile rag up -d --build --wait
```

On the first start only, create the LiteLLM keys and then load them:

```bash
docker compose --profile tools run --rm --no-deps -e SETUP_ONLY=litellm,access setup
docker compose --profile rag up -d --wait
```

Compose mounts `gateway/` into the container. After you change a file there,
restart the gateway:

```bash
docker compose restart ai-gateway
```

## Deploy on Kubernetes

The chart always deploys the full stack, including RAG, Langfuse, and
Elasticsearch. For the installation command, the values, and the upgrade steps,
see [Helm chart](../charts/bank-ai-guardrail/README.md).

## Configure the stack

`.env.example` lists the settings and their defaults. The following sections
describe the settings that you're most likely to change.

### Which value applies

The Console takes precedence over `.env`:

- The Lakera and `GUARDRAIL_*` settings are starting values. They apply until
  you save the settings in the Console.
- `OLLAMA_BASE_URL`, `OLLAMA_MODEL`, `OLLAMA_THINK`, and the Telegram settings
  are also starting values.
- `GUARDRAIL_REQUIRE_ACTIVE` is the exception. It always comes from the
  environment.

If you set nothing, the guardrail starts in Monitor and gpt-oss uses the low
reasoning effort.

### Address and access

| Setting | Default | Description |
|---|---|---|
| `APP_PORT` | `8080` | Port of the application |
| `APP_BIND` | `127.0.0.1` | Network interface. `0.0.0.0` publishes the application on every interface |
| `PUBLIC_SCHEME`, `PUBLIC_HOST` | `http`, `localhost` | Public address, used in links |
| `ADMIN_BASIC_AUTH` | None | `USER:PASSWORD` that protects `/console` and `/poc` |
| `LANGFUSE_PUBLIC_URL`, `KIBANA_PUBLIC_URL` | Built from the public address and the ports | Links in POC results |

### Models

| Setting | Description |
|---|---|
| `OLLAMA_BASE_URL` | Address of Ollama |
| `OLLAMA_ALLOWED_HOSTS` | Host names and public addresses that the Console accepts for Ollama |
| `OLLAMA_MODEL` | Default model |
| `AGENT_MODEL` | Model of the A2A agent |
| `OLLAMA_THINK` | Reasoning effort. For gpt-oss, use `low`, `medium`, or `high`. For other models, use `true` or `false` |
| `POC_MODEL_TIMEOUT_MS` | Timeout of a model call in the POC workbench. The default is 90 seconds |

### Lakera connections

Chat, the POC workbench, and the Console have separate Lakera connections.
Nothing replaces a missing connection: without its own project ID and key, a
page has no Lakera screening.

| Setting | Description |
|---|---|
| `LAKERA_API_KEY`, `LAKERA_PROJECT_ID` | Starting values for the Console, and for Chat and the POC workbench if their own settings are empty |
| `LAKERA_CHAT_API_KEY`, `LAKERA_CHAT_PROJECT_ID` | Starting values for Chat |
| `LAKERA_POC_API_KEY`, `LAKERA_POC_PROJECT_ID` | Starting values for the POC workbench |
| `LAKERA_BASE_URL` | Lakera region for the backend, RAG service, and agent |
| `LAKERA_API_BASE` | Lakera region for LiteLLM |
| `LAKERA_ALLOWED_HOSTS` | Host of a self-hosted Lakera. The production images refuse other addresses |
| `LAKERA_ALLOW_HTTP_BASE_URL` | Set to `true` if a self-hosted Lakera has no TLS |
| `LAKERA_PLATFORM_API_KEY` | Optional. Enables the policy panel of TC-026 and Lakera's own latency figures. Needs a key of your Lakera Enterprise account. A key of another account works for Guard but gets `401` here |

Keep the following in mind:

- To use another region, set both `LAKERA_BASE_URL` and `LAKERA_API_BASE`.
- The stack doesn't check the starting values of Chat and the POC workbench with
  Lakera. To check a connection, click the key icon on the page, and then click
  **Check and save**.
- The connection of the Console serves only the POC cases that you select in the
  Console.

### Guardrail

| Setting | Description |
|---|---|
| `GUARDRAIL_MODE` | `monitor` (default) or `enforce` |
| `GUARDRAIL_FAIL_MODE` | `open` (default) or `closed`. Decides what happens when Lakera doesn't answer |
| `GUARDRAIL_REQUIRE_ACTIVE` | If `true`, chat answers `503` and uploads are refused while Lakera isn't configured or is turned off |
| `GUARDRAIL_IGNORED_DETECTORS` | Detectors that are recorded but never block |
| `RAG_INGEST_ALLOW_PII` | If `true` (default), personal data in a document is recorded and doesn't block the upload |

### Telegram alert

| Setting | Description |
|---|---|
| `TELEGRAM_BOT_TOKEN` | Token of the bot |
| `TELEGRAM_CHAT_ID` | Chat or group that receives the alert |
| `ATTACK_ALERT_THRESHOLD` | Number of attacks in a row. The default is 5 |

For the setup steps, see
[Set up the Telegram alert](OPERATIONS.md#set-up-the-telegram-alert).

### Limits and images

| Setting | Default | Description |
|---|---|---|
| `RATE_LIMIT_PER_MINUTE` | `600` | Requests per minute and IP address. `0` turns the limit off |
| `RAG_MAX_UPLOAD_BYTES` | 5 MB | Size of a document |
| `FRONTEND_MAX_UPLOAD_BYTES` | 8 MB | Size of any request through the edge proxy |
| `CONVERSATION_TTL_MS` | 7 days | Lifetime of a conversation |
| `NODE_IMAGE` | `node:22-alpine` | Base image, for a private registry or mirror |

### Advanced limits

The Node.js services read the following variables directly. Compose and Helm
don't pass them on, so add them to the environment of the service if you need
them.

Backend and agent:

| Variable | Default |
|---|---|
| `AI_GATEWAY_STREAM_IDLE_TIMEOUT_MS` | 60000 |
| `AI_GATEWAY_MAX_STREAM_BYTES` | 2 MB |
| `AI_GATEWAY_MAX_OUTPUT_CHARS` | 100000 |
| `AI_GATEWAY_MAX_TOOL_CALLS` | 8 |
| `RAG_UPLOAD_TIMEOUT_MS` | 180000 |
| `RAG_DELETE_TIMEOUT_MS` | 10000 |
| `AGENT_MAX_BODY_BYTES` | 8 MB |
| `TELEGRAM_API_URL` | `https://api.telegram.org` |

POC workbench and Lakera Platform:

| Variable | Default |
|---|---|
| `POC_IMPORT_MAX_BYTES` | 4 MB |
| `POC_ORG_MAX_DATASETS` | 5 |
| `POC_ORG_MAX_SAMPLES` | 2000 |
| `POC_ORG_MAX_PROMPT_CHARS` | 20000 |
| `POC_ORG_TTL_MS` | 4 hours |
| `POC_UPLOAD_MAX_TOTAL_BYTES` | 32 MB |
| `LAKERA_PLATFORM_ALLOWED_HOSTS` | None |
| `LAKERA_PLATFORM_TIMEOUT_MS` | 8000 |
| `LAKERA_PLATFORM_LOGS_TIMEOUT_MS` | 4000 |
| `LAKERA_PLATFORM_LOGS_RETRY_MS` | 350 |

## Run Ollama on another machine

1. On the machine that runs Ollama, set `OLLAMA_HOST=0.0.0.0` for the Ollama
   service, and then restart the service.
2. In the firewall of that machine, allow TCP port 11434 from the Docker host
   only.

   > **Warning:** Ollama has no login. If you open the port to other machines,
   > anyone on them can use your models.

3. On the same machine, pull the models:

   ```bash
   ollama pull gpt-oss:20b
   ollama pull bge-m3      # Only if you use RAG
   ```

4. In the Console, go to **Ollama connection** and select
   **Another machine in the network**.
5. Enter the IP address and the port, for example `192.168.1.50:11434`, and then
   click **Check and apply**.

The change applies immediately, without a restart. To use a fixed address from
the first start, set `OLLAMA_BASE_URL` in `.env` instead.

The following rules apply:

- The Console accepts private IP addresses. To use a host name or a public
  address, add it to `OLLAMA_ALLOWED_HOSTS` and use `https`. A plain connection
  carries the conversations unencrypted.
- The gateway sends `OLLAMA_API_KEY` to `OLLAMA_BASE_URL` only. If your server
  needs a key, set its address there.
- Use the same embedding model on both machines. Otherwise, upload the documents
  again.

## Build and publish images

Compose builds one backend image and shares it between the backend, RAG service,
agent, staff API, and setup job. To build and publish the three application
images, run the following commands:

```bash
./scripts/build-images.sh registry.example.com/bank 1.6.0
for name in backend frontend mcp-server; do
  docker push "registry.example.com/bank/$name:1.6.0"
done
```

All three images use the same base image, `NODE_IMAGE`. The infrastructure
images come from third-party registries, and some aren't pinned. Before
production, pin their digests and mirror them.

### Install without internet access

1. On a connected host, build, download, and save the images:

   ```bash
   ALL="--profile rag --profile observability --profile siem --profile tools"
   docker compose $ALL build
   docker compose $ALL pull --ignore-buildable
   docker save -o bank-images.tar $(docker compose $ALL config --images | sort -u)
   ```

2. Copy the archive and the repository to the target host. Keep the folder name,
   because Compose uses it in the image names.
3. On the target host, load the images and start the stack. Don't use
   `bootstrap.sh` for the start, because it always builds the setup image:

   ```bash
   docker load -i bank-images.tar
   ./scripts/bootstrap.sh --init-env-only
   export RAG_ENABLED=true
   PROFILES="--profile rag --profile observability --profile siem"
   docker compose $PROFILES up -d --no-build --wait
   docker compose --profile tools run --rm --no-deps setup
   docker compose $PROFILES up -d --no-build --wait     # Loads the new keys
   ```

## Configure TLS and a reverse proxy

- Terminate TLS at the ingress, and forward `X-Forwarded-Proto: https`.
- To turn on HTTP Strict Transport Security (HSTS), set `ENABLE_HSTS=true` in
  Compose or `frontendProxy.hsts: true` in Helm.
- Allow request bodies of 8 MB and timeouts of 300 seconds. Don't buffer
  responses, because chat and uploads are streamed.
- Set the rate limit at the ingress. The built-in limit
  [sees only the address of the ingress](SECURITY.md#rate-limit-behind-an-ingress).
- Don't publish LiteLLM, Langfuse, Elasticsearch, Kibana, or the staff API.

## Verify the deployment

1. Check that all services are healthy. Use `docker compose ps` for Compose or
   `kubectl get pods` for Kubernetes.
2. Check that `/healthz` and `/api/ping` answer `200`.
3. Check that `/api/guardrail/status` shows `active: true`.
4. In the chat, ask a banking question and check that you get an answer.
5. If you use RAG, check that `/api/rag/status` shows
   `knowledgeBase.ready: true`. Then upload a file, ask about it, and check that
   the answer cites a source.
6. If you use the Telegram alert, check that **Telegram alert** in the Console
   shows **Connected**.
7. If you set `ADMIN_BASIC_AUTH`, check that `/console` and `/poc` ask for
   credentials.

## Upgrade

1. [Back up the volumes](OPERATIONS.md#back-up-and-restore).
2. Read the notes for each version after yours in the following sections.
3. Deploy all application images of the release together.
4. [Verify the deployment](#verify-the-deployment).

### Upgrade from 1.6.0 to the unreleased version

Do the following:

- **Rebuild the stack.** Run `./scripts/bootstrap.sh` with your usual option. If
  you don't use the script, run `docker compose up -d ai-gateway backend` one
  time. A restart alone doesn't pass the new settings to the gateway.
- **Enter the Lakera key for Chat and the POC workbench.** A key that you saved
  only in the Console no longer screens them. Set `LAKERA_API_KEY` and
  `LAKERA_PROJECT_ID` in `.env`, or enter the connection on each page. A key in
  `.env` keeps working.
- **Check the guardrail mode.** The default is `monitor` instead of `enforce`.
  To keep blocking, set `GUARDRAIL_MODE=enforce`. A mode that you saved in the
  Console or set in `.env` or Helm doesn't change.
- **Check `APP_BIND`.** An earlier `bootstrap.sh` might have added
  `APP_BIND=0.0.0.0` to `.env`, which publishes the site on every network
  interface. To keep the site local, set `127.0.0.1`.
- **Move other LiteLLM clients to `/v1/chat/completions`.** LiteLLM refuses
  `/v1/responses`, `/v1/messages`, and `/v1/completions`.
- **Restart ClickHouse one time.** Its diagnostic logs could make Langfuse drop
  traces, and the new configuration turns them off. Run
  `docker compose --profile observability restart langfuse-clickhouse`, or
  restart the pod on Kubernetes. You can drop the old `system.*_log` tables.

The following changes need no action:

- The default reasoning effort is `low` instead of `medium`. The levels of
  `OLLAMA_THINK` apply only to gpt-oss.
- `LAKERA_PLATFORM_API_KEY` in `.env` takes effect in Compose. A key that you
  saved in the Console still takes precedence. The Console no longer shows this
  key or the region.
- The stack no longer reads `LAKERA_PLATFORM_PROJECT_ID`. The Platform API uses
  the project that screens TC-025.
- In Enforce, documents that Lakera flagged in Monitor are screened again. An
  answer that uses such a document might be refused.
- All POC cases run as customer `C002`, and the sample data has changed. Don't
  compare results with earlier exports.
- The images `PROJECT-rag-service`, `PROJECT-bank-agent`, `PROJECT-staff-api`,
  and `PROJECT-setup` are unused, where `PROJECT` is your Compose project name.
  You can remove them.

### Upgrade from 1.5.0 to 1.6.0

- Compose starts without RAG by default. If you need document upload, the
  knowledge base, or TC-004, use `--rag` or `--full`. Existing documents stay.
- Documents from earlier versions have no screening summary, so the chat shows
  no Lakera warning for them. To get one, upload them again.
- The Helm values didn't change.

### Upgrade from 1.4.0 to 1.5.0

- Internal headers and token scopes changed. Services of different versions
  reject each other's tokens.
- Key aliases, model groups, and MCP server names changed. Run the setup job
  again.
- Existing Langfuse volumes keep their original project and keys. Reset the
  volumes, or keep the old values in `.env`.
- The RAG service seeds the knowledge base again on the first start. A custom
  `RAG_KNOWLEDGE_DIR` must contain its files at the top level.
- Traces are named `Bank Assistant Chat`, and the POC user is `bank-poc`. Update
  your saved filters in Langfuse, Lakera, and Kibana.
- Browsers return to the default skin one time.

## What's next

- [Operate the stack](OPERATIONS.md)
- [Harden the stack for production](SECURITY.md#production-hardening-checklist)
