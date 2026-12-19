# Bank AI Guardrail Helm Chart

| Field | Value |
|---|---|
| Chart | `bank-ai-guardrail` 1.4.0 (app 1.4.0) |
| Type | Application (Deployments, Services, ConfigMaps, Secret, PVCs, Ingress, setup Job) |
| Status | Release-candidate reference stack — apply [`../../docs/SECURITY.md`](../../docs/SECURITY.md) hardening before production |

Resource names use `{{ include "bank.fullname" . }}` + `-<component>` (e.g. release `bank` without `fullnameOverride` → `bank-bank-ai-guardrail-backend`, `bank-bank-ai-guardrail-frontend`, `bank-bank-ai-guardrail-rag-service`, `bank-bank-ai-guardrail-bank-agent`, `bank-bank-ai-guardrail-ai-gateway`, `bank-bank-ai-guardrail-mcp-server`, `bank-bank-ai-guardrail-staff-api`, `bank-bank-ai-guardrail-setup`; secret `bank-bank-ai-guardrail-secrets`). Set `fullnameOverride: bank` for short names `bank-backend`, etc.

## Prerequisites

- Kubernetes 1.27+, Helm 3.14+, a default StorageClass if `persistence.enabled=true`, and reachable Ollama (`public.ollamaBaseUrl`) with chat + `bge-m3` models.
- Images pushed to a registry (see `images.*`); chart default images are `bank-ai-guardrail/*:latest` placeholders.

## Install / Upgrade

```bash
helm upgrade --install bank charts/bank-ai-guardrail \
  --namespace bank-ai-guardrail --create-namespace \
  --set images.backend.repository=registry.example.com/bank/backend --set images.backend.tag=1.4.0 \
  --set images.frontend.repository=registry.example.com/bank/frontend --set images.frontend.tag=1.4.0 \
  --set images.mcpServer.repository=registry.example.com/bank/mcp-server --set images.mcpServer.tag=1.4.0 \
  --set public.ollamaBaseUrl=http://ollama.example.internal:11434 \
  --set public.scheme=https --set public.host=bank.example.com \
  --set frontendProxy.basicAuth=ops:change-me
# optional: --set secrets.existingSecret=bank-secrets  (keys must match templates/secret.yaml)
```

`helm lint charts/bank-ai-guardrail` and `helm template bank charts/bank-ai-guardrail` verify rendering. Check `kubectl -n bank-ai-guardrail get pods,jobs`.

## Key Values

| Area | Values |
|---|---|
| Images | `images.backend/frontend/mcpServer.{repository,tag}`, `imagePullSecrets`, `imagePullPolicy` |
| Public/LLM | `public.*` (`scheme`, `host`, `ollamaBaseUrl`, `ollamaModel`, `pocModelTimeoutMs`, Langfuse/ES/Kibana URLs), `gateway.models`, `gateway.chatbotModelPrefix`, `gateway.ragModelPrefix`, `gateway.mcpGatewayTimeoutMs`, `gateway.modelsProbeCacheMs`, `gateway.pocGatewayCacheMs` |
| Frontend proxy | `frontendProxy.maxUploadBytes`, `proxyTimeoutMs`, `hsts`, `basicAuth` (HTTP Basic for `/console` + `/poc`), `rateLimitPerMinute` (per-IP edge limit) |
| Secrets | `secrets.*` (empty → generated and retained via `lookup`), `secrets.existingSecret`, `secrets.lakeraApiKey/lakeraProjectId/lakeraApiBase`, `secrets.guardrailIgnoredDetectors`, `secrets.litellmUi*/langfuseUser*/...` |
| Guardrails | `guardrail.{mode,failMode,timeoutMs,systemPrompt,requireActive,allowedHosts,allowHttpBaseUrl,platformUrl}` (bootstrap until `/console` saves config; Platform API key falls back to the Guard key), `gateway.guardrails` (LiteLLM policy) |
| RAG | `rag.{maxUploadBytes,maxChars,maxDocsPerConversation,minScore,embedBatch,embedTimeoutMs,ingestAllowPii,seedKnowledge}` |
| Persistence | `persistence.{enabled,storageClass,guardrailSize,conversationSize,ragSize}` → PVCs `*-guardrail`, `*-conversations`, `*-agent-conversations`, `*-rag` |
| Ingress | `ingress.*` (main app), `adminIngress.*` (LiteLLM/Langfuse/Kibana/Staff) — restrict admin hosts |
| Setup | `setup.{enabled,waitTimeoutMs,backoffLimit,activeDeadlineSeconds,resources}` |

## Setup Job and Rollout

With `setup.enabled=true`, a post-install/post-upgrade hook (`setup-job.yaml`) runs `node setup.js`: creates/updates LiteLLM virtual keys (`bank-backend`, `bank-agent`), verifies Langfuse, configures Elasticsearch index template/Kibana Data View, patches the Secret and rolls `backend`, `rag-service`, `bank-agent`. RBAC (`setup-rbac.yaml`) grants get/patch/update on exactly those three Deployments, the release Secret and the setup ServiceAccount. Set `setup.enabled=false` to manage keys/observability manually.

Pods mount `guardrail` PVC (shared config/events), backend `conversations`, agent `agent-conversations`, RAG `rag`; `persistence.enabled=false` uses `emptyDir` (ephemeral). Single replica per component is the default; file-backed conversations/RAG and in-memory sessions are not shared across replicas.

## Operations, Upgrade and Rollback

- Post-install: check `/healthz`, configure Lakera at `https://<host>/console/` (protected by `frontendProxy.basicAuth` if set), verify `/api/guardrail/status` active, run a chat + upload.
- Upgrade: change image tags/chart version, `helm upgrade`, watch setup Job; rollback with `helm rollback bank <revision> -n bank-ai-guardrail`.
- Admin hosts: restrict `adminIngress.hosts` to internal networks/VPN; do not expose LiteLLM/Langfuse/Kibana/Staff publicly.
- Monitoring/backup/secret rotation/troubleshooting: [`../../docs/OPERATIONS.md`](../../docs/OPERATIONS.md). Deployment details: [`../../docs/DEPLOYMENT.md`](../../docs/DEPLOYMENT.md).

## Verification

```bash
helm lint charts/bank-ai-guardrail
helm template bank charts/bank-ai-guardrail >/dev/null
# optional: helm template bank charts/bank-ai-guardrail | kubectl apply --dry-run=server -f -
```
