# Operations Runbook

| Field | Value |
|---|---|
| Version | 1.4.0 (release candidate) |
| Scope | Docker Compose + Helm single-instance baseline |
| Monitoring status | Health endpoints + in-app observability only; **no Prometheus `/metrics`, alert rules or SLO dashboards yet** |

## 1. Service Inventory and Health

| Service | Health check | Notes |
|---|---|---|
| frontend edge proxy (`:8080`) | `GET /healthz` | Static SPA + API proxy (gzip JSON, streaming NDJSON/SSE passthrough) |
| backend (`:3001`) | `GET /api/ping` | Chat, uploads, console, POC API, observability |
| rag-service (`:8301`) | `GET /healthz` | `/healthz` returns HTTP 200 even while knowledge-base seeding retries; check logs/`/api/rag/status` |
| bank-agent (`:8201`) | `GET /healthz` | A2A 0.3 agent; `/.well-known/agent.json` |
| mcp-server (`:8101`) | `GET /healthz` | `/mcp/public`, `/mcp/bank` |
| staff-api (`127.0.0.1:3002`) | `GET /healthz` | Requires `X-Staff-Key`; internal only |
| ai-gateway (`:4000`) | LiteLLM `/health/liveliness` | Internal; only it talks to Ollama |
| langfuse (`:3005`) / kibana (`:5601`) / elasticsearch (`:9200`) | service healthchecks | Optional profiles `observability` / `siem` |

Quick checks:

```bash
curl -fsS http://localhost:8080/healthz && curl -fsS http://localhost:8080/api/ping
curl -fsS http://localhost:8080/api/guardrail/status        # active/mode/failMode/missing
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
| Guardrail config + events | volume `guardrail-config` (`config.json`, `events.jsonl`) | High (contains masked-in-UI Lakera config/key) |
| Conversations | volume `conversation-data` JSON files (0600) | High (PII — encrypt backups) |
| Agent conversations | volume `agent-conversation-data` (Compose) / PVC `*-agent-conversations` (Helm) | High |
| RAG index | volume `rag-data` | Medium (can re-seed KB; user docs only here) |
| Langfuse / Elasticsearch data | their volumes/PVCs | Per retention policy |
| `.env` / Kubernetes Secrets | host/secret manager | Critical — separate encrypted store |

Compose example (stop-dependent services first for consistent copies):

```bash
docker compose stop backend rag-service bank-agent
docker run --rm -v bobtail_guardrail-config:/data -v "$PWD:/backup" alpine \
  tar czf /backup/guardrail-config.tgz -C /data .
docker run --rm -v bobtail_conversation-data:/data -v "$PWD:/backup" alpine \
  tar czf /backup/conversation-data.tgz -C /data .
# repeat for agent-conversation-data and rag-data (verify volume names: docker volume ls)
docker compose start backend rag-service bank-agent
```

Kubernetes: snapshot the PVCs (storage-class snapshots or backup tool such as Velero) for `*-guardrail`, `*-conversations`, `*-agent-conversations`, `*-rag`; export `kubectl get secret <release>-secrets -o yaml` to a secret manager only. Restore into matching volume names/PVCs before starting pods; keep file modes 0600/0700.

Restore test (recommended quarterly): restore into a scratch stack, verify `/api/guardrail/status`, conversation history for a known ID, and RAG document listing.

## 4. Routine Maintenance

- **Logs:** `docker compose logs --since 30m <service>` / `kubectl logs -f deploy/<component>`; avoid logging raw prompts/PII (SIEM sanitizer drops sensitive keys).
- **Volumes cleanup:** conversation files expire after `CONVERSATION_TTL_MS` (7d default) via hourly prune; POC uploads expire 30 min/32 entries/32 MB total; RAG documents persist until deleted.
- **Upgrades:** pull/build pinned images; `docker compose up -d` or `helm upgrade`; run post-deploy checks in [`DEPLOYMENT.md`](DEPLOYMENT.md) §7. Rollback Helm with `helm rollback`; Compose by redeploying previous image tags.
- **Ollama:** manage model pulls/upgrades on host; check `/v1/models` via gateway and `/api/models`.

## 5. Troubleshooting Matrix

| Symptom | Likely cause | Action |
|---|---|---|
| `/api/chat` returns 503 `Lakera Guard chưa được cấu hình…` | `GUARDRAIL_REQUIRE_ACTIVE=true` and guard inactive | Configure key/project at `/console/` or env, verify `/api/guardrail/status` |
| Chat works but no guard detections, status inactive | Lakera key/project missing or `enabled:false` | Configure in `/console/`; check `GUARDRAIL_MODE/FAIL_MODE` bootstrap only applies before console save |
| Chat blocked with Guard error/fail-closed | Lakera outage, wrong key, timeout | Check backend logs + `/console/` test connection; failMode=closed blocks by design (demo default failMode=open continues with a degraded warning) |
| POC 429 `Daily usage limit reached` | Lakera daily quota shared with chat | Wait for reset; avoid full batches; TC-027 alone = 66 calls, TC-025 full datasets = 666/79/662/8 calls (PINT public example) and streams progress; Guard OFF makes no Guard calls |
| POC Guard ON error inactive | Not configured/disabled | Configure `/console/`, refresh POC catalog; `GUARDRAIL_REQUIRE_ACTIVE` doesn't affect POC |
| Model errors / timeout | Ollama down/loading, gateway key, wrong model | Check `docker compose logs ai-gateway`, `/api/models`, Ollama host; POC model timeout `POC_MODEL_TIMEOUT_MS` |
| RAG upload 413/415/422 | File too large/wrong type/encrypted/empty/no text | Limits in [`API.md`](API.md) §3; OCR not supported |
| RAG search returns no citations after startup | Knowledge base still seeding or RAG down | Check `docker compose logs rag-service` for `Kho kiến thức sẵn sàng` and `/api/rag/status` |
| 401 on `/console` or `/poc` | `ADMIN_BASIC_AUTH` configured | Use configured Basic credentials (or unset for local demo) |
| 502/504 from edge proxy | Backend down/slow, timeout 300s | Check backend health/logs; adjust `PROXY_TIMEOUT_MS` if needed |
| Tool calls fail | LiteLLM MCP Gateway / MCP server / token secret | Check `BANK_MCP_TOKEN_SECRET` matches across services, gateway logs, `/api/observability/status` |

## 6. Secret Rotation and Incident Response

Rotate: LiteLLM master/virtual keys (`setup.js` can regenerate virtual keys), Lakera API key (console or env + `/console/` test), `BANK_MCP_TOKEN_SECRET` (restart backend/agent/rag/mcp together — invalidates old scoped tokens), `STAFF_API_KEY`, Langfuse/ES/DB credentials, `ADMIN_BASIC_AUTH`. Never commit `.env`/`ACCESS.md`; keep 0600 and purge from shared artifacts.

Incident steps: 1) contain (set guardrails enforce/fail-closed or disable affected route, rotate secrets, isolate container/volume), 2) preserve audit evidence (guardrail events, SIEM indices, Langfuse traces) under restricted access, 3) eradicate/recover (patch/upgrade, restore clean volumes), 4) verify health + run `./scripts/verify.sh`, 5) document and notify security owner. See [`SECURITY.md`](SECURITY.md).

## 7. Release Procedure

1. Update `CHANGELOG.md`/versions (`package.json`, backend/frontend/mcp, `Chart.yaml`, chart/docs headers).
2. `npm ci` (root/backend/frontend); `./scripts/verify.sh` (add `--docker` to build images); CI must be green.
3. Tag release, build/push images with immutable tag/digest, deploy to staging, run post-deploy checklist, then production.
4. Keep `.env`/Kubernetes secrets and `.env.example` in sync; never include real keys in the repo or images.

## 8. Escalation

On-call/security contacts are organization-specific and not embedded in this repository. Assign a Bank Platform Team owner for infrastructure, a Lakera/Check Point contact for Guard policy/quota issues, and a security owner for incidents before production rollout.
