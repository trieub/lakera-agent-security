# Operations Runbook

| Field | Value |
|---|---|
| Version | 1.6.0 (release candidate; changes in [`CHANGELOG.md`](../CHANGELOG.md)) |
| Scope | Docker Compose and Helm, single instance |
| Monitoring status | Health endpoints + in-app observability only; **no Prometheus `/metrics`, alert rules or SLO dashboards yet** |

## 1. Service Inventory and Health

| Service | Health check | Notes |
|---|---|---|
| frontend edge proxy (`:8080` default) | `GET /healthz` | Static SPA + API proxy (streaming NDJSON/SSE passthrough for `/api`, `/console/api`, `/poc/api`), optional `/console` + `/poc` auth |
| backend (`:3001` internal) | `GET /api/ping` | Chat, uploads, embedded Console (`/console/`), POC API, observability |
| rag-service (`:8301` internal) | `GET /healthz` | `/healthz` returns HTTP 200 even while knowledge-base seeding retries; check logs/`/api/rag/status` |
| bank-agent (`:8201` internal) | `GET /healthz` | A2A 0.3 agent; `/.well-known/agent.json` / `agent-card.json` |
| mcp-server (`:8101` internal) | `GET /healthz` | `/mcp/public`, `/mcp/bank`; RAG exposes `/mcp` |
| staff-api (`127.0.0.1:${STAFF_PORT:-3002}`) | `GET /healthz` (no key) | All `/internal/*` routes require `X-Staff-Key`; process exits if `STAFF_API_KEY` is missing/too short |
| ai-gateway (`127.0.0.1:${AI_GATEWAY_PORT:-4000}`) | LiteLLM `/health/liveliness` | Internal control plane; only it talks to Ollama |
| langfuse (`:3005` default) / kibana (`:5601` default) / elasticsearch (`:9200` default) | service healthchecks | Optional profiles `observability` / `siem` |

Quick checks:

```bash
curl -fsS http://localhost:8080/healthz && curl -fsS http://localhost:8080/api/ping
curl -fsS http://localhost:8080/api/guardrail/status        # active/mode/failMode/screen flags/missing
curl -fsS http://localhost:8080/api/observability/status?events=1
docker compose ps            # or: kubectl -n bank-ai-guardrail get pods
docker compose logs -f backend frontend rag-service bank-agent ai-gateway
```

## 2. Monitoring Gaps and Production Requirements

Current signals: `/healthz` endpoints, backend/RAG/agent logs (stdout), SIEM events (Elasticsearch `SIEM_INDEX`), Langfuse traces, in-app Gateway/Observability panel, `docker stats`/Kubernetes metrics.

Before production add: Prometheus exporters or OpenTelemetry metrics, alerting (error rate, latency, Guard 429/quota, queue depth, disk/memory), SLOs/dashboards, centralized log retention, and backup verification alerts. Retention: Elasticsearch ILM and Langfuse retention are deployment-specific and must be configured; app ring buffers (gateway events, SIEM recent, guardrail events file) are bounded and not an audit archive.

## 3. Backup and Restore

| Data | Location | Backup priority |
|---|---|---|
| Guardrail config + events + POC mode | volume `guardrail-config` (`config.json`, `events.jsonl`, `poc-mode.json`) | High (contains masked-in-UI Lakera config/key) |
| Conversations | volume `conversation-data` JSON files (0600) | High (may hold PII — encrypt backups) |
| Agent conversations | volume `agent-conversation-data` (Compose) / PVC `*-agent-conversations` (Helm) | High |
| RAG index | volume `rag-data` | Medium (can re-seed KB; user docs only here) |
| LiteLLM database | volume `litellm-postgres-data` / PVC | Medium (virtual keys/admin state; setup job can recreate keys) |
| Langfuse / Elasticsearch data | their volumes/PVCs | Per retention policy |
| `.env` / Kubernetes Secrets | host/secret manager | Critical — separate encrypted store |

Compose example. Volumes are prefixed with the Compose project name (the checkout folder by default); stop the writers first for consistent copies:

```bash
PROJECT=$(docker compose config --format json | node -p 'JSON.parse(require("fs").readFileSync(0)).name')
docker compose stop backend rag-service bank-agent
docker run --rm -v "${PROJECT}_guardrail-config":/data -v "$PWD:/backup" alpine \
  tar czf /backup/guardrail-config.tgz -C /data .
docker run --rm -v "${PROJECT}_conversation-data":/data -v "$PWD:/backup" alpine \
  tar czf /backup/conversation-data.tgz -C /data .
# repeat for agent-conversation-data and rag-data
docker compose start backend rag-service bank-agent
```

Kubernetes: snapshot the PVCs (storage-class snapshots or backup tool such as Velero) for `*-guardrail`, `*-conversations`, `*-agent-conversations`, `*-rag`; export `kubectl get secret <release>-secrets -o yaml` to a secret manager only. Restore into matching volume names/PVCs before starting pods; keep file modes 0600/0700.

Restore test (recommended quarterly): restore into a scratch stack, verify `/api/guardrail/status`, conversation history for a known ID, and RAG document listing.

## 4. Routine Maintenance

- **Logs:** `docker compose logs --since 30m <service>` / `kubectl logs -f deploy/<component>`; Compose keeps at most 3 × 10 MB per service; avoid logging raw prompts/PII (SIEM sanitizer drops sensitive keys).
- **Volumes cleanup:** conversation files expire after `CONVERSATION_TTL_MS` (7d default) via hourly prune; POC uploads expire 30 min/32 entries/32 MB total; RAG documents persist until deleted; imported POC datasets expire after 4 h.
- **Upgrades:** pull/build pinned images; `docker compose up -d` or `helm upgrade`; run post-deploy checks in [`DEPLOYMENT.md`](DEPLOYMENT.md) §7. Rollback Helm with `helm rollback`; Compose by redeploying previous image tags.
- **Ollama:** manage model pulls/upgrades on host; check `/v1/models` via gateway and `/api/models`.
- **Add a chat model:** `ollama pull <model>`, add `ollama/<model>` and `bank-chat/<model>` to `gateway/config.yaml`, `ollama/<model>` to the policy in `gateway/guardrails.yaml`, and the Helm `gateway.models` list. Then restart `ai-gateway` and run the setup job so the virtual keys may use it. No UI change is needed.
- **Guardrail changes:** Console saves `config.json` on the shared volume; backend and agent read it again on each request. Chat's Enforce/Monitor selection is stored in the browser (`bank-demo-guard-mode`) and sent per turn, so changing Console `mode` does not change the open Chat's selection.

### Restore defaults

Two ways to return to the first-start state; neither can be undone, so back up first (§3) if the data matters.

| Method | Use it when |
|---|---|
| **Delete data and restore defaults** in the refresh menu of `/poc` or the display-options menu of `/console/` | The stack is running. Also clears the browser data of open tabs (`bank*`/`guardlab*` keys), except the selected brand and light/dark theme. |
| `./scripts/bootstrap.sh --reset` | Redeploying, or a service is down. Wipes the volumes, then restarts. Browser settings stay until cleared in the UI. |

Both delete: settings saved in the Console (**including Lakera keys entered there**; values from `.env` apply again), screening log, POC mode, conversations, demo sessions, uploaded RAG documents, A2A agent history, imported datasets, POC uploads and caches. The bundled data and knowledge base remain. Browser language and the Chat guard mode are cleared (they are not in the keep list; only brand and theme survive).

Not touched: `.env`, LiteLLM keys and usage, Langfuse traces and Elasticsearch events. The UI action is itself recorded as a `factory_reset` audit event.

## 5. Troubleshooting Matrix

| Symptom | Likely cause | Action |
|---|---|---|
| `/api/chat` returns 503 `Lakera Guard chưa được cấu hình…` | `GUARDRAIL_REQUIRE_ACTIVE=true` and guard inactive | Configure key/project at `/console/` or env, verify `/api/guardrail/status` |
| Chat works but no guard detections, status inactive | Lakera key/project missing or `enabled:false` | Configure in `/console/`; check `GUARDRAIL_MODE/FAIL_MODE` bootstrap only applies before console save |
| Chat answers normally even though Console is Enforce (or blocks despite Console Monitor) | Chat has its own Enforce/Monitor switch, independent from Console; the footer shows the applied Chat mode | Open Chat settings → Guardrails and select the required mode; or call `/api/chat` with the intended `guardMode` |
| Lakera dashboard shows a flag but Chat has no warning | Detector is in `ignoredDetectors` (default `pii/name`), Chat is in Monitor/Enforce behavior mismatch, or output screening is off | Check Console `ignoredDetectors` and `screenInput`/`screenOutput`; test the content with Console `/console/api/screen`; verify the Lakera project policy actually enables the detector |
| Generic prompt-injection text is not flagged by Lakera | Lakera project policy lacks a Prompt Attack detector (only configured detectors appear in the `/console/api/screen` breakdown) | Enable the Prompt Attack detector/policy in the Lakera project; deterministic scope guard still blocks many injection patterns in enforce mode |
| Chat blocked with Guard error/fail-closed | Lakera outage, wrong key, timeout | Check backend logs + `/console/` test connection; failMode=closed blocks by design (demo default failMode=open continues with a degraded warning) |
| POC 429 `Daily usage limit reached` | Lakera daily quota shared with chat | Wait for reset; avoid full batches; TC-027 alone = 66 calls, TC-025 full datasets = 666/79/662/8 calls (PINT public example) and streams progress; Guard OFF makes no Guard calls |
| POC Guard ON error inactive | Not configured/disabled | Configure `/console/`, refresh POC catalog; `GUARDRAIL_REQUIRE_ACTIVE` doesn't affect POC |
| POC shows results from an old run | Results are session-only and tied to the backend process `sessionId` | Refresh/reload the page or restart the backend; use **Delete data and restore defaults** to clear session evidence/settings |
| RAG service shown as **Disabled**, attach button greyed out | Minimal bootstrap (`RAG_ENABLED=false`): `rag-service` and bge-m3 are not run | `./scripts/bootstrap.sh --rag` (RAG only) or `--full` |
| Langfuse / Elastic SIEM shown as **Disabled** in the chat system status | Backend started in core mode while the services were not running (`LANGFUSE_TRACING=false`, `SIEM_ENABLED=false`) | `./scripts/bootstrap.sh --full`; if the services already run, `docker compose up -d` reconnects them. **Offline** instead means the probe failed: check the service logs |
| System status shows no recent AI Gateway calls or SIEM events | The lists are in memory; after a restart they are restored from Elasticsearch (last 24 h, this backend only, nothing before the last **Restore defaults**) | Send a chat message. If SIEM is disabled there is no stored history, so the lists start empty after each restart |
| Model errors / timeout | Ollama down/loading, gateway key, wrong model | Check `docker compose logs ai-gateway`, `/api/models`, Ollama host; POC model timeout `POC_MODEL_TIMEOUT_MS` |
| RAG upload 413/415/422 | File too large/wrong type/encrypted/empty/no text/blocked content | Limits in [`API.md`](API.md) §3; OCR not supported; PII is allowed by default, prompt injection/content moderation still block |
| RAG search returns no citations after startup | Knowledge base still seeding or RAG down | Check `docker compose logs rag-service` for `Kho kiến thức sẵn sàng` and `/api/rag/status` |
| 401 on `/console` or `/poc` | `ADMIN_BASIC_AUTH` configured | Use configured Basic credentials (or unset for local demo) |
| 502/504 from edge proxy | Backend down/slow, timeout 300s | Check backend health/logs; adjust `PROXY_TIMEOUT_MS` if needed |
| Tool calls fail | LiteLLM MCP Gateway / MCP server / token secret | Check `BANK_MCP_TOKEN_SECRET` matches across services, gateway logs, `/api/observability/status` |

## 6. Secret Rotation and Incident Response

Rotate: LiteLLM master/virtual keys (`setup.js` can regenerate virtual keys), Lakera API key (console or env + `/console/` test), `BANK_MCP_TOKEN_SECRET` (restart backend/agent/rag/mcp together — invalidates old scoped tokens), `STAFF_API_KEY`, Langfuse/ES/DB credentials, `ADMIN_BASIC_AUTH`. Never commit `.env`/`ACCESS.md`; keep 0600 and purge from shared artifacts.

For incidents follow [`SECURITY.md`](SECURITY.md#6-incidents-and-disclosure).

## 7. Release Procedure

1. Update `CHANGELOG.md`/versions (`package.json`, backend/frontend/mcp, `Chart.yaml`, chart/docs headers).
2. `npm ci` (root/backend/frontend); `./scripts/verify.sh` (add `--docker` to build images); CI must be green.
3. Tag release, build/push images with immutable tag/digest, deploy to staging, run post-deploy checklist, then production.
4. Keep `.env`/Kubernetes secrets and `.env.example` in sync; never include real keys in the repo or images.

## 8. Before production

Name an owner for infrastructure, for the Lakera policy and quota, and for security incidents. They are not defined in this repository.
