# Helm chart

Deploys the full stack to Kubernetes: application, LiteLLM, RAG, Langfuse, Elasticsearch and Kibana. Chart and application version: 1.6.0. Complete the [hardening checklist](../../docs/SECURITY.md#5-production-hardening-checklist) before production.

## Prerequisites

- Kubernetes 1.27+ and Helm 3.14+
- A default StorageClass, or `persistence.storageClass`
- Ollama reachable from the pods, with a chat model and `bge-m3`
- The three application images in a registry ([build them](../../docs/DEPLOYMENT.md#4-images)); the default image names are placeholders

## Install or upgrade

```bash
helm upgrade --install bank charts/bank-ai-guardrail \
  --namespace bank-ai-guardrail --create-namespace \
  --set images.backend.repository=registry.example.com/bank/backend --set images.backend.tag=1.6.0 \
  --set images.frontend.repository=registry.example.com/bank/frontend --set images.frontend.tag=1.6.0 \
  --set images.mcpServer.repository=registry.example.com/bank/mcp-server --set images.mcpServer.tag=1.6.0 \
  --set public.ollamaBaseUrl=http://ollama.example.internal:11434 \
  --set public.scheme=https --set public.host=bank.example.com \
  --set-string frontendProxy.basicAuth='ops:change-me' \
  --set-string secrets.litellmUiPassword='change-me' \
  --set-string secrets.langfuseUserPassword='change-me'
```

Then follow [Check the deployment](../../docs/DEPLOYMENT.md#7-check-the-deployment). `helm status bank` prints the port-forward commands again. For production, put secrets in a values file or an existing Secret rather than on the command line.

Resources are named `<release>-bank-ai-guardrail-<component>`. Set `fullnameOverride: bank` for the short form `bank-<component>`.

## Values

`values.yaml` documents every value. The most important ones:

| Area | Values |
|---|---|
| Images | `images.<component>.repository`, `.tag`, `imagePullPolicy`, `imagePullSecrets` |
| Public addresses | `public.scheme`, `public.host`, `public.litellmUrl`; `public.langfuseUrl` and `public.kibanaUrl` are also the links in POC results |
| Models | `public.ollamaBaseUrl`, `public.ollamaModel`, `gateway.models`; `public.ollamaThink` is the starting reasoning effort of gpt-oss |
| Edge proxy | `frontendProxy.basicAuth`, `.hsts`, `.maxUploadBytes`, `.proxyTimeoutMs`, `.rateLimitPerMinute` (0 switches it off) |
| Lakera | `secrets.lakeraApiKey`, `.lakeraProjectId`, `.lakeraChatApiKey`, `.lakeraChatProjectId`, `.lakeraPocApiKey`, `.lakeraPocProjectId`, `.lakeraPlatformApiKey`, `.lakeraApiBase` |
| Guardrail defaults | `guardrail.mode`, `.failMode`, `.requireActive`, `.timeoutMs`; used until settings are saved in `/console/`, except `.requireActive`, which always applies |
| Telegram alert | `secrets.telegramBotToken`, `secrets.telegramChatId`, `guardrail.attackAlertThreshold`; starting values until something is saved in `/console/` |
| LiteLLM Lakera policy | `gateway.guardrails.enabled`, `.mode`, `.onFlagged`; covers the public `ollama/*` models only |
| RAG | `rag.maxUploadBytes`, `.maxChars`, `.maxDocsPerConversation`, `.ingestAllowPii`, `.seedKnowledge` |
| Storage | `persistence.enabled`, `.storageClass`, and one size per volume |
| Ingress | `ingress.*` for the application, `adminIngress.*` for LiteLLM, Langfuse, Kibana and the staff API |
| Setup job | `setup.enabled`, `.waitTimeoutMs`, `.activeDeadlineSeconds` |

### Secrets

Empty secret values are generated at the first install and kept on upgrade. To manage them yourself, set `secrets.existingSecret` to a Secret with the keys listed in `templates/secret.yaml`.

Two passwords are not generated: `secrets.litellmUiPassword` and `secrets.langfuseUserPassword` default to `Admin@1234`. Change them.

### Storage

With `persistence.enabled=false`, all data is lost when a pod restarts. The guardrail volume is shared by several pods with access mode `ReadWriteOnce`, so on a cluster with several nodes these pods must run on the same node.

## Setup job

After each install and upgrade, a hook job creates the LiteLLM keys, checks Langfuse, configures Elasticsearch and Kibana, updates the Secret, and restarts the backend, RAG service and agent. Its role is limited to that Secret and those three Deployments. With `setup.enabled=false` you do these steps yourself.

## Limits

Each component runs as one replica. Conversations, the RAG index, sessions and rate limits are not shared, so do not raise the replica count.

## Roll back and verify

```bash
helm rollback bank <revision> -n bank-ai-guardrail
helm lint charts/bank-ai-guardrail
helm template bank charts/bank-ai-guardrail > /dev/null
```

There are no `helm test` hooks. Day-to-day tasks are described in [Operations](../../docs/OPERATIONS.md).
