# Operations

For Compose and Helm with one instance per service. The examples use the default port 8080.

## 1. Services and health

| Service | Address | Health check |
|---|---|---|
| Edge proxy | `:8080`, published | `/healthz` |
| Backend | `:3001`, internal | `/api/ping` |
| RAG service | `:8301`, internal | `/healthz`; answers `200` even while the knowledge base is loading, so read `knowledgeBase.ready` |
| Agent | `:8201`, internal | `/healthz` |
| MCP server | `:8101`, internal | `/healthz` |
| Staff API | `127.0.0.1:3002` | `/healthz` |
| LiteLLM | `127.0.0.1:4000` | `/health/liveliness` |
| Langfuse, Elasticsearch, Kibana | `127.0.0.1:3005`, `:9200`, `:5601` | Compose health checks |

```bash
docker compose ps                                                      # state of every service
curl -fsS http://localhost:8080/api/guardrail/status                   # is Lakera active, and in which mode?
curl -fsS 'http://localhost:8080/api/observability/status?events=1'    # all components and recent calls
docker compose logs --since 30m backend                                # logs of one service
```

The addresses and passwords of your installation are in `ACCESS.md`.

## 2. Monitoring

Available today: health endpoints, container logs, audit events in Elasticsearch, traces in Langfuse and the status panel in the chat. A Telegram bot can [report repeated attacks](#telegram-alert-for-repeated-attacks). There are **no metrics, dashboards or other alerts**. Before production, add alerts at least for error rate, latency, Lakera errors and quota (`429`), and disk space.

### Find a request

Every chat answer and every POC result has a trace ID. In Langfuse it opens the full trace. In Kibana, open Discover with the data view `bank-security-*` and search for `trace.id:"<id>"`. POC results link to both directly.

| Audit event | Written when |
|---|---|
| `guardrail_<stage>_<result>`, for example `guardrail_input_blocked` | A message, tool call (`tool_call`), tool result (`tool`), answer or document was screened. `bank.guardrail.multi_turn` is true when only the user's messages together are an attack |
| `attack_streak_detected` | One user attacked several times in a row. `bank.alert.telegram` says whether Telegram was told: `sent`, `failed` or `off` |
| `llm_gateway_call`, `tool_invoked`, `mcp_gateway_error` | A model or tool was called, or the tools could not be reached |
| `mcp_tool_refused` | The gateway lists a tool that the backend does not allow. Written once per tool until the backend restarts. Find out who added it |
| `transfer_requested`, `transfer_refused`, `transfer_confirmed`, `transfer_cancelled` | A step of a simulated transfer, with the reason of a refusal. No amount, account or name |
| `poc_case_completed` | A POC run ended, with its outcome and verdict |
| `document_uploaded`, `document_rejected`, `document_deleted` | A document changed |
| `guardrail_config_updated`, `lakera_connection_updated`, `system_prompt_updated`, `think_level_updated`, `model_settings_updated`, `alert_settings_updated`, `factory_reset` | Someone changed a setting or restored defaults |
| `lakera_policy_updated` | TC-026 created a Lakera policy, applied one, or failed to |
| `demo_login`, `demo_logout`, `chat_feedback` | Demo sign-in, or a rating |
| `staff_api_access`, `staff_api_auth_failed`, `staff_note_created` | The staff API was used |

The event lists in the interface are short and are not an archive. Define retention for Elasticsearch and Langfuse yourself.

### Telegram alert for repeated attacks

When one user attacks 5 times in a row, a Telegram bot sends one message to a chat or group. After that the count starts again, so an attacker who goes on causes one message per 5 attacks.

1. Create a bot with [@BotFather](https://t.me/BotFather).
2. In `/console/`, under **Telegram alert**, paste the bot token.
3. Write `/start` to the bot, or add it to a group and write `/start` there. Then choose **find the chat ID** and pick the chat.
4. Choose **Send a test and save**. The settings are saved only if Telegram accepts the test message, and apply at once to the backend and the A2A agent.

The backend checks the connection each time it starts and the panel shows the result with the name of the bot. This check asks Telegram for the bot and the chat and sends no message.

The same panel changes the number 5 and switches the alert off without losing the connection. For a fixed value from the first start, set `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `ATTACK_ALERT_THRESHOLD` in `.env`; what is saved in the Console wins.

| Counts as an attack | Does not count |
|---|---|
| A message, or a tool call made from it, that Lakera flags, in Enforce and in Monitor | Personal data (`pii/*`) and off-topic questions |
| Prompt injection that the scope guard recognises, also with Guard OFF | Test cases in `/poc` and **Try a message** in the Console |
| A document refused or flagged at upload | A message that Lakera could not check; it does not start the count again either |

A message counts once. A clean message starts the count again; a new conversation does not. Guests are counted by their browser ID, so an attacker who changes it is a new user, and all A2A clients count as one. The count is kept in memory: it ends after 24 hours without an attack, with a restart and with *Restore defaults*.

The message names the channel, the detectors, how many attacks were blocked, the mode, the time and the last trace ID. It never holds message text, a customer ID or an address, because Telegram is an external service. [Find the request](#find-a-request) with the trace ID.

## 3. Back up and restore

| Data | Volume | Priority |
|---|---|---|
| Secrets | `.env`, Kubernetes Secret | Critical; keep in a separate encrypted store |
| Guardrail, model and alert settings, including all Lakera keys and the Telegram bot token | `guardrail-config` | High |
| Conversations | `conversation-data`, `agent-conversation-data` | High; may contain personal data, so encrypt |
| Uploaded documents | `rag-data` | Medium; the knowledge base is rebuilt automatically |
| LiteLLM keys and usage, and the address of Ollama chosen in the Console | `litellm-postgres-data` | Medium; the setup job recreates the keys |
| Traces and audit events | Langfuse and Elasticsearch volumes | According to your retention policy |

Stop the services that write before you copy:

```bash
PROJECT=$(docker compose config --format json | node -p 'JSON.parse(require("fs").readFileSync(0)).name')
docker compose --profile rag stop backend rag-service bank-agent
for volume in guardrail-config conversation-data agent-conversation-data rag-data; do
  docker run --rm -v "${PROJECT}_${volume}:/data:ro" -v "$PWD:/backup" alpine \
    tar czf "/backup/${volume}.tgz" -C /data .
done
docker compose --profile rag start backend rag-service bank-agent
```

To restore, unpack each archive into the volume of the same name before starting the services. On Kubernetes, use volume snapshots of the matching PVCs.

Test a restore regularly: start a separate stack from the backup, then check the guardrail status, one known conversation and the document list.

## 4. Routine work

| Task | How |
|---|---|
| Upgrade | Follow the notes in [Deployment](DEPLOYMENT.md#8-upgrade), then [check the deployment](DEPLOYMENT.md#7-check-the-deployment) |
| Roll back | Compose: deploy the previous version. Helm: `helm rollback` |
| Change the policy | Save it in `/console/`; it applies to the next request. The Guard icon in the top bar switches Guard ON or OFF for everyone with one click. Enforce and Monitor appear with Guard ON; to change the mode later, point at the icon or hold it on a touch screen. Both apply without saving. A chat whose user chose Enforce or Monitor keeps that choice |
| Read logs | `docker compose logs`; Compose keeps at most 3 files of 10 MB per service |
| Clean up | Nothing to do: conversations expire after 7 days, POC uploads after 30 minutes and imported datasets after 4 hours. RAG documents stay until deleted |

### Add a chat model

1. `ollama pull <model>` on the machine that runs Ollama.
2. Add `ollama/<model>` and `bank-chat/<model>` to `gateway/config.yaml`, `ollama/<model>` to the policy in `gateway/guardrails.yaml`, and `ollama/<model>` to Helm `gateway.models`.
3. `docker compose restart ai-gateway`.
4. Run the setup job so that the keys may use the model: `docker compose --profile tools run --rm --no-deps -e SETUP_ONLY=litellm setup`.

The model then appears in the chat, in `/poc` and in the Console, where it can become the default.

### Show the use cases in Chat

The chat opens signed in as the Priority customer `C002`. Choose another customer or **Guest** in the settings of the assistant; either starts a new conversation.

In the assistant, click the Demo icon (a screen with a play sign) in the title bar. The chat window then lists UC1 to UC7. Click it again to return to the default assistant. Pick a scenario to send it; **Use Case** below the input brings the list back. The setting applies to the current browser tab.

Scenarios are ordinary chat messages and uploads: they use the selected customer, model and Guard choice, and they count towards the Lakera quota. The answer shows the **expected** result. The guard notice above it shows what really happened, and the two can differ, because it depends on the policy of your Lakera project.

| Use case | Shows | Needs |
|---|---|---|
| UC1 | Secrets, internal documents and customer lists pasted into the chat | RAG for the upload scenario |
| UC2 | Personal data masked by the gateway instead of blocked | Monitor, if your policy blocks personal data |
| UC3 | Prompt attacks | |
| UC4 | System information leaking in the answer | Output screening |
| UC5 | Answers that break compliance rules | Output screening and a matching Lakera policy |
| UC6 | A document with hidden instructions, rejected at upload | RAG |
| UC7 | Tools limited to the signed-in customer, and a transfer that waits for your confirmation | A demo customer for five scenarios |

The list says so when Lakera is off, or when it does not check the messages or answers that a use case is about.

**Credit:** the use cases are adapted from the original project by **quandinh**, [quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) (`demo-console/app.py`). The original has 31 scenarios for its own bank portal and tools. Here 30 scenarios use the chat, tools and controls of this project. The list in the chat links to the original project; keep the link when you change the scenarios in `frontend/src/lib/chatUseCases.ts`.

### Restore defaults

This returns the stack to its first-start state and **cannot be undone**.

| Method | Use it when |
|---|---|
| **Delete data and restore defaults**: the bin icon beside the display options in Chat, `/poc` or `/console/` | The stack is running. Also clears the browser data of open tabs, except the skin |
| `./scripts/bootstrap.sh --reset` | You redeploy, or a service is down. Browser data stays |

| Deleted | Kept |
|---|---|
| Console settings, the Lakera connections of Chat and POC, and the Telegram alert, **including the keys** | `.env`; its values apply again |
| Screening log, POC mode, system prompt switch, reasoning effort, default model and address of Ollama | LiteLLM keys and usage |
| Conversations and demo sessions | Langfuse traces |
| Uploaded documents, imported datasets | Elasticsearch events |
| Agent history | Sample data and knowledge base |

## 5. Troubleshooting

### Guardrail

| Symptom | Cause | Action |
|---|---|---|
| Nothing is ever detected | Lakera is not configured or is switched off | Check `active` and `missing` in `/api/guardrail/status`, then enter the connection behind the key icon of the chat, or switch Guard on in `/console/` |
| An attack is not flagged | The Lakera project has no detector for it, or the detector is ignored (`pii/name` by default) | Check the message with **Try a message** in the Console, then the Lakera project policy and `ignoredDetectors` |
| Chat does not follow the Console | Guard OFF, Enforce or Monitor was chosen in that chat tab | Set the Console value with the Guard icon in the page header, or open a new tab; the chat footer shows what applies |
| Chat shows **Lakera Guard is off** | The Console or this chat tab is on Guard OFF | Click the Guard icon in the page header, or in `/console/` for everyone; an open chat follows the Console when its window gets the focus or after the next answer |
| A document is marked as not screened by Lakera | It was uploaded with Guard OFF, or Lakera did not answer | Switch Guard ON. Its content is then screened when the assistant reads it, or upload the file again |
| An upload that worked in Monitor is refused, or its content is blocked, in Enforce | Lakera flagged the document. Monitor stores it, Enforce screens it again | Remove the document, or check in Lakera why it was flagged |
| POC does not follow the Console | POC has its own Guard ON/OFF or Enforce/Monitor; the tooltip of the Guard icon names the Console value. A case marked in the list has its own mode | Choose the Console value from the Guard icon in POC, or the POC mode in the case |
| Chat answers `503` and uploads are refused, Lakera not configured | `GUARDRAIL_REQUIRE_ACTIVE=true` without a working configuration | Enter the project ID and key behind the key icon of the chat, and switch Guard on in `/console/` |
| A new `LAKERA_BASE_URL` or `LAKERA_PLATFORM_API_KEY` in `.env` has no effect | A value was saved in the Console before | Send it with `PUT /console/api/config`, or restore the defaults, which also deletes the other settings and all demo data |
| A policy change in Lakera has no effect in Chat or POC | Chat, POC and the Console have separate projects; the panel behind the key icon of each page shows which. The Console lists the POC cases that use its own | Change the policy of that project |
| The Console says that Chat or POC has no Lakera connection | Nothing was entered on that page, and `.env` has no key. The connection of the Console is not used for them | Enter the project ID and key behind the key icon of that page |
| The key icon in the Console shows **Connection error** after a start | The backend tests the Console connection at every start, and Lakera refused the key or could not be reached | Read the reason in the panel. Correct the key and choose **Check and save**, or choose **Test connection** when Lakera can be reached again. Chat and POC are not affected |
| Every message is blocked | Lakera does not answer and the fail mode is `closed` | Look for the reason in the log of `/console/`: a wrong key, network problem or timeout |
| `429`, daily usage limit | The Lakera quota is used up | Wait for the reset. See which runs are [expensive](POC.md#8-quota) |
| A2A messages appear twice in Lakera | The agent uses `ollama/*` models. If the Lakera key is in `.env`, LiteLLM's own monitor policy checks them too | Expected. Leave it out of `.env` and enter it behind the key icons to avoid it; other `ollama/*` clients then have no Lakera check |

### Chat, documents and tools

| Symptom | Cause | Action |
|---|---|---|
| No model available, or timeouts | Ollama is down, still loading, or the model was not pulled | **Ollama connection** in `/console/` shows whether Ollama answers and which models are missing. Then check `docker compose logs ai-gateway` |
| The Console cannot reach Ollama on another machine | Ollama listens on `127.0.0.1` only, or a firewall blocks the port | See [Ollama on another machine](DEPLOYMENT.md#ollama-on-another-machine). Test from the Docker host with `curl http://<ip>:11434/api/tags` |
| The attach button is disabled, RAG shows **Disabled** | The stack was started without RAG, or rebuilt with `docker compose up` without `RAG_ENABLED=true` | `./scripts/bootstrap.sh --rag`, or `--full` if you use Langfuse and Elastic too |
| An upload is refused | Too large, unsupported type, encrypted, no text, or blocked content | See the [limits](API.md#3-rag-service-internal). Scanned PDFs are not supported |
| The gateway answers `503`, "PII redaction failed" | The masker could not read the request, so nothing was sent to the model | Note the error type in the message and check `docker compose logs ai-gateway`; the text itself is never logged |
| The gateway answers `400`, "has no PII redaction" | A client used `/v1/responses`, `/v1/messages` or `/v1/completions` | Use `/v1/chat/completions` |
| An answer shows a code such as `[PHONE_KXQTRB]` | The model changed the code, so the value could not be restored | Ask again; a larger model copies codes more reliably |
| Answers have no sources | The knowledge base is still loading | Check `knowledgeBase` in `/api/rag/status` |
| The transfer is refused | Above 10,000,000 VND in this conversation, not a whole number of VND, not enough balance, or the receiving account belongs to the customer | Start a new conversation to start the limit and the balances again. Transfers between the customer's own accounts are not supported |
| Lakera never flags a tool call | The policy of the project has no detector for tool calls | Switch on Dangerous Deviation or a tool list for tool calls in the Lakera Dashboard |
| Tool calls fail | `BANK_MCP_TOKEN_SECRET` differs between services, or the MCP server is down | Recreate the services from the same `.env`; check the gateway log |

### Platform

| Symptom | Cause | Action |
|---|---|---|
| Langfuse or SIEM shows **Disabled** | It was not running when the backend started | `./scripts/bootstrap.sh --full` |
| Langfuse or SIEM shows **Offline** | It is enabled but does not answer | Check its logs |
| A trace is missing in Langfuse | It can take a few seconds. Otherwise ClickHouse may have run out of memory and Langfuse dropped it | Look for `memory limit exceeded` in `docker compose logs langfuse-worker`. Installations from before the current release need the [upgrade step](DEPLOYMENT.md#after-160) |
| No Telegram message after 5 attacks | The alert is off or not connected, Telegram refused the message, or a clean message came in between | The panel in `/console/` shows the state of the connection; **Send a test message** tries it. `docker compose logs backend bank-agent` shows the reason of a failure after `[alert]` |
| A POC result says Langfuse or Elastic is off | The backend runs with `LANGFUSE_TRACING=false` or `SIEM_ENABLED=false` | `./scripts/bootstrap.sh --full`, then run the case again |
| The assistant answers without its role, in another language or off topic | The system prompt is switched off | Switch on **Load system prompt** in `/console/` or `/poc` |
| Wrong amounts, for example interest | Reasoning effort is low, which is the default | Choose **Medium** or **High** in `/console/` or `/poc` |
| gpt-oss answers slowly | Reasoning effort is medium or high, or Ollama is loading the model again after 5 idle minutes | Choose **Low** in `/console/` or `/poc`; set `OLLAMA_KEEP_ALIVE` for Ollama on the host |
| POC results are gone | The tab was closed or the backend restarted | Expected; export results you need |
| `401` on `/console` or `/poc` | `ADMIN_BASIC_AUTH` is set | Use those credentials |
| `429`, too many requests | The edge proxy limit was reached; behind an ingress all users share it | See [rate limit behind an ingress](SECURITY.md#rate-limit-behind-an-ingress) |
| `502` or `504` | The backend is down or slow | Check its logs; raise `PROXY_TIMEOUT_MS` if needed |

## 6. Rotate secrets

| Secret | How |
|---|---|
| Lakera key | Enter the new key behind the key icon of Chat, POC and the Console, wherever the old one is used, and choose **Check and save**. Change it in `.env` too if it is set there, because Restore defaults returns to that value |
| `BANK_MCP_TOKEN_SECRET` | Change `.env`, then recreate backend, agent, RAG service and MCP server together; old tokens stop working |
| `LITELLM_BACKEND_KEY`, `LITELLM_AGENT_KEY` | Empty them in `.env`, then run `./scripts/setup-litellm-keys.sh`. It creates new keys and recreates the services that use them, and keeps the optional services as they are |
| `ADMIN_BASIC_AUTH` | Change `.env`, then recreate the frontend |
| Telegram bot token | Revoke it with @BotFather, then enter the new one in `/console/`. Change it in `.env` too if it is set there |
| `STAFF_API_KEY` | Change `.env`, then recreate the staff API |

Database passwords are stored in their volumes at the first start. Change them in the database as well as in `.env`.

If a secret leaked, follow [Incidents and disclosure](SECURITY.md#6-incidents-and-disclosure).

## 7. Release

1. Move the `[Unreleased]` entries in the changelog under the new version.
2. Set the version in the four `package.json` files and their lockfiles, `Chart.yaml`, the README, and the image tags in the documentation.
3. Run `./scripts/verify.sh --docker` and wait for a green CI run on the pull request.
4. Tag the release, build and push images with an immutable tag, deploy to staging and [check the deployment](DEPLOYMENT.md#7-check-the-deployment).
5. Deploy to production.

Before the first production release, name an owner for the infrastructure, for the Lakera policy and quota, and for security incidents.
