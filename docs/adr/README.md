# Architecture decisions

Each record explains one decision that is expensive to reverse: the problem, the choice, what it costs, and the options that were rejected. The current state of the system is described in [Architecture](../ARCHITECTURE.md).

| ADR | Decision | Status |
|---|---|---|
| [0001](0001-litellm-unified-gateway.md) | LiteLLM is the single gateway for models, tools and agents | Accepted |
| [0002](0002-dedicated-rag-service.md) | RAG runs as its own service with a file-based vector store | Accepted; optional in Compose since 0014 |
| [0003](0003-layered-guardrails.md) | Guardrails are layered: Lakera, scope guard, document scanner | Accepted; amended by 0017, 0018, 0019, 0022 and 0023 |
| [0004](0004-guest-capability-isolation.md) | A random guest ID isolates anonymous conversations | Accepted |
| [0005](0005-shared-pipeline-a2a-agent.md) | The A2A agent reuses the chat pipeline | Accepted |
| [0006](0006-file-based-demo-storage.md) | State is stored in files | Accepted for demo scale |
| [0007](0007-dual-packaging-compose-helm.md) | Compose and Helm share images and setup logic | Accepted; extended by 0014 |
| [0008](0008-node-frontend-edge-proxy.md) | A Node.js edge proxy replaces nginx | Accepted |
| [0009](0009-console-embedded-under-console-path.md) | The Console is served by the backend under `/console` | Accepted |
| [0010](0010-poc-dashboard-guardrails-on-off.md) | The POC workbench compares Guard ON and OFF | Accepted; amended by 0011, 0013, 0016, 0019 and 0021 |
| [0011](0011-poc-session-ux-and-lean-delivery.md) | POC results last for one session and show only what ran | Accepted |
| [0012](0012-guardrail-demo-defaults-and-console-key-overwrite.md) | Demo defaults favour an uninterrupted demo; Chat has its own mode | Accepted; amended by 0019, extended by 0021 |
| [0013](0013-shared-backend-neutral-data.md) | One backend and one neutral data set serve every skin | Accepted; addendum on the website cards |
| [0014](0014-optional-rag-in-compose.md) | RAG is optional in Compose | Accepted |
| [0015](0015-pii-redaction-at-the-gateway.md) | LiteLLM masks personal data for the model and the logs | Accepted |
| [0016](0016-shared-poc-context-and-system-prompt-switch.md) | POC uses the chat context, and the system prompt can be switched off | Accepted; addendum on reasoning effort |
| [0017](0017-screen-the-whole-conversation.md) | Chat, the agent and POC screen each message in its conversation | Accepted; amended by 0023 |
| [0018](0018-scope-guard-blocks-known-patterns-only.md) | The scope guard blocks only attacks and topics it recognises | Accepted; amended by 0022 |
| [0019](0019-console-sets-the-system-default.md) | The Console sets the guardrail default, POC and Chat may differ | Accepted; extended by 0021 |
| [0020](0020-ollama-address-at-the-gateway.md) | LiteLLM keeps the address of Ollama, and the Console changes it | Accepted |
| [0021](0021-lakera-project-per-surface.md) | Chat, POC and the Console each have their own Lakera project and key | Accepted |
| [0022](0022-scanners-look-for-commands-to-the-assistant.md) | The deterministic scanners look for commands to the assistant, not for contract wording | Accepted |
| [0023](0023-control-tool-calls-and-transfers.md) | Tool calls are checked before they run, and the customer confirms a transfer | Accepted; addendum on own accounts and refused calls |

## Add a decision

1. Create `docs/adr/0024-short-name.md` with the sections Context, Decision, Consequences and Alternatives.
2. Add it to the table above.
3. Update the documents that describe the affected behaviour.

Do not change the substance of an accepted decision. Add a dated addendum for an extension, or write a new record that supersedes it.
