# Helm chart

This chart deploys the full stack to Kubernetes: the application, LiteLLM, RAG,
Langfuse, Elasticsearch, and Kibana. The chart and application version is 1.6.0.

Before you use the chart in production, complete the
[production hardening checklist](../../docs/SECURITY.md#production-hardening-checklist).

## Before you begin

Make sure that you have the following:

- Kubernetes 1.27 or later and Helm 3.14 or later.
- A default StorageClass, or a value for `persistence.storageClass`.
- Ollama with a chat model and `bge-m3`, reachable from the pods.
- The three application images in a registry. The default image names are
  placeholders. To build the images, see
  [Build and publish images](../../docs/DEPLOYMENT.md#build-and-publish-images).

## Install or upgrade the chart

1. Run the following command:

   ```bash
   helm upgrade --install bank charts/bank-ai-guardrail \
     --namespace bank-ai-guardrail --create-namespace \
     --set images.backend.repository=REGISTRY/backend --set images.backend.tag=1.6.0 \
     --set images.frontend.repository=REGISTRY/frontend --set images.frontend.tag=1.6.0 \
     --set images.mcpServer.repository=REGISTRY/mcp-server --set images.mcpServer.tag=1.6.0 \
     --set public.ollamaBaseUrl=OLLAMA_URL \
     --set public.scheme=https --set public.host=PUBLIC_HOST \
     --set-string frontendProxy.basicAuth='USER:PASSWORD' \
     --set-string secrets.litellmUiPassword='LITELLM_PASSWORD' \
     --set-string secrets.langfuseUserPassword='LANGFUSE_PASSWORD'
   ```

   Replace the following:

   - `REGISTRY`: the registry and path of your images, for example
     `registry.example.com/bank`.
   - `OLLAMA_URL`: the address of Ollama, for example
     `http://ollama.example.internal:11434`.
   - `PUBLIC_HOST`: the host name of the application.
   - `USER:PASSWORD`: the credentials for `/console` and `/poc`.
   - `LITELLM_PASSWORD` and `LANGFUSE_PASSWORD`: the administrator passwords.

2. [Verify the deployment](../../docs/DEPLOYMENT.md#verify-the-deployment).

For production, store secrets in a values file or an existing Secret instead of
on the command line. To print the port-forward commands again, run
`helm status bank -n bank-ai-guardrail`.

Resources are named `RELEASE-bank-ai-guardrail-COMPONENT`. To get the short form
`bank-COMPONENT`, set `fullnameOverride: bank`.

## Configure the chart

`values.yaml` documents every value. The following table lists the most
important ones:

| Area | Values |
|---|---|
| Images | `images.COMPONENT.repository`, `images.COMPONENT.tag`, `imagePullPolicy`, `imagePullSecrets` |
| Public addresses | `public.scheme`, `public.host`, `public.litellmUrl`, `public.langfuseUrl`, `public.kibanaUrl` |
| Models | `public.ollamaBaseUrl`, `public.ollamaModel`, `public.ollamaThink`, `gateway.models` |
| Edge proxy | `frontendProxy.basicAuth`, `.hsts`, `.maxUploadBytes`, `.proxyTimeoutMs`, `.rateLimitPerMinute` |
| Lakera | `secrets.lakeraApiKey`, `.lakeraProjectId`, `.lakeraChatApiKey`, `.lakeraChatProjectId`, `.lakeraPocApiKey`, `.lakeraPocProjectId`, `.lakeraPlatformApiKey`, `.lakeraApiBase` |
| Guardrail | `guardrail.mode`, `.failMode`, `.requireActive`, `.timeoutMs` |
| Telegram alert | `secrets.telegramBotToken`, `secrets.telegramChatId`, `guardrail.attackAlertThreshold` |
| Lakera policy of LiteLLM | `gateway.guardrails.enabled`, `.mode`, `.onFlagged` |
| RAG | `rag.maxUploadBytes`, `.maxChars`, `.maxDocsPerConversation`, `.ingestAllowPii`, `.seedKnowledge` |
| Storage | `persistence.enabled`, `.storageClass`, and one size for each volume |
| Ingress | `ingress.*` for the application, and `adminIngress.*` for LiteLLM, Langfuse, Kibana, and the staff API |
| Setup job | `setup.enabled`, `.waitTimeoutMs`, `.activeDeadlineSeconds` |

Keep the following in mind:

- The guardrail, Lakera, model, and Telegram values are starting values.
  Settings that you save in the application take precedence. The exception is
  `guardrail.requireActive`, which always applies.
- `public.langfuseUrl` and `public.kibanaUrl` are also the links in POC results.
- The Lakera policy of LiteLLM covers only the public `ollama/*` models.
- A `frontendProxy.rateLimitPerMinute` of `0` turns the rate limit off.

### Secrets

The chart generates empty secret values at the first installation and keeps them
on upgrade. To manage the secrets yourself, set `secrets.existingSecret` to a
Secret with the keys that `templates/secret.yaml` lists.

> **Warning:** The chart doesn't generate `secrets.litellmUiPassword` and
> `secrets.langfuseUserPassword`. Both default to `Admin@1234`. Change them
> before the first installation.

### Storage

If you set `persistence.enabled=false`, a pod loses its data when it restarts.

Several pods share the guardrail volume with the access mode `ReadWriteOnce`. In
a cluster with several nodes, run these pods on the same node.

## Setup job

After each installation and upgrade, a hook job does the following:

1. Creates the LiteLLM keys.
2. Checks Langfuse.
3. Configures Elasticsearch and Kibana.
4. Updates the Secret.
5. Restarts the backend, the RAG service, and the agent.

The role of the job covers only that Secret and those three Deployments. If you
set `setup.enabled=false`, do these steps yourself.

## Limitations

Each component runs as one replica. Replicas can't share conversations, the RAG
index, sessions, or rate limits, so don't increase the replica count.

## Roll back a release

```bash
helm rollback bank REVISION -n bank-ai-guardrail
```

Replace `REVISION` with a revision number from
`helm history bank -n bank-ai-guardrail`.

## Check the chart

The chart has no `helm test` hooks. To check it before you install it, run the
following commands:

```bash
helm lint charts/bank-ai-guardrail
helm template bank charts/bank-ai-guardrail > /dev/null
```

## What's next

- [Operate the stack](../../docs/OPERATIONS.md)
