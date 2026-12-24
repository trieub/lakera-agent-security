# Security

**The stack is not hardened for public exposure.** This document lists what is deliberately open for demos, what protects the rest, and what to do before production. All data is sample data.

## 1. Open by design

| Demo behaviour | Consequence | Before production |
|---|---|---|
| `/console` and `/poc` have no login | Anyone who reaches them can change the policy, the Lakera connections, the model, the address of Ollama or the bot and chat of the Telegram alert, switch off the system prompt, or delete all data with **Restore defaults** | Set `ADMIN_BASIC_AUTH` or put SSO in front |
| Customer sign-in has no password | Anyone can open a sample customer | Replace it with real identity |
| Guests are separated by a random browser ID | This isolates guests but does not authenticate them. A client that sends no ID creates conversations without an owner | Replace it with real identity |
| The Console starts in Monitor | Chat, POC, the A2A agent and API clients that choose no mode record Lakera's detections but do not block them | `GUARDRAIL_MODE=enforce`, or Guard ON with **Enforce** in `/console/` |
| Chat and uploads continue when Lakera is unavailable | Content passes unscreened by Lakera; the deterministic controls still run | `GUARDRAIL_FAIL_MODE=closed` for a Lakera that does not answer, and `GUARDRAIL_REQUIRE_ACTIVE=true` for one that is not configured |
| Guard OFF in the Console applies to everyone at once | Chat, uploads and the A2A agent run without Lakera; the deterministic controls still run and Chat shows that Lakera is off | Protect `/console` as above, and set `GUARDRAIL_REQUIRE_ACTIVE=true` to refuse chat and uploads instead |
| Only input is screened | Answers are not checked by Lakera | Enable output screening in `/console/` |
| The user chooses Guard ON/OFF and Enforce or Monitor in Chat, and API clients can send `guardMode` or `X-Guard-Mode` | A user can switch Lakera off, or stop it from blocking, for their own turn or upload. The scope guard, the document scanner, access control and masking still run | `GUARDRAIL_REQUIRE_ACTIVE=true` refuses `off`; remove the switch and the fields, or restrict them |
| `pii/name` detections are ignored | Names are recorded but never block or warn | Review `ignoredDetectors` in the Console |
| Status endpoints are public | They show call metadata, component status and sample customer IDs, never content or keys | Restrict `/api/observability`, `/api/gateway` and `/api/siem` |
| Admin tools use a known password: `Admin@1234` for LiteLLM and Langfuse. `bootstrap.sh` randomises other secrets but keeps this one | Guessable | Change `LITELLM_UI_PASSWORD` and `LANGFUSE_INIT_USER_PASSWORD`, or the matching Helm values, before the first start |
| Elasticsearch and Kibana run without authentication | Anyone who reaches the port can read and delete audit events | Keep them on a private network or enable their security features |
| All A2A callers share one owner | Agent clients are not separated from each other | Keep the agent behind LiteLLM and add an identity per caller |

Lakera detects only what its project policy enables. If the project has no Prompt Attack detector, prompt attacks are not flagged; configure the policy in Lakera.

Lakera receives the stored conversation with every message, including earlier answers and the customer data in them. Check that this fits your agreement with Lakera before you use real data.

## 2. Assets

| Asset | Sensitivity | Handling |
|---|---|---|
| Messages, answers, uploaded documents, POC prompts | Confidential, may contain personal data | Stored per owner; absent from SIEM events, present in Langfuse traces with recognised personal data masked |
| Lakera, LiteLLM, Langfuse, Telegram, staff and signing keys | Secret | Server side only, masked in responses |
| Guardrail settings and audit events | Internal | Metadata without message text |
| Internal notes | Internal | Staff API only |

## 3. Controls

| Layer | Controls |
|---|---|
| Edge proxy | Content Security Policy limited to the own origin, security headers, body limit, rate limit per IP, optional Basic auth and HSTS |
| Backend | Ownership check on every conversation and document, input validation, size limits, timeouts, no internal details in customer responses |
| Guardrails | Lakera on input, tool calls, tool results and documents, and on output when enabled, each with the conversation as context; attacks split over several messages are checked as one text ([ADR 0017](adr/0017-screen-the-whole-conversation.md)); deterministic scope guard; local injection scanner on upload and on every retrieved passage. Lakera screens a stored document again when it never passed: stored with Guard OFF, stored while Lakera did not answer, or flagged in Monitor and read in Enforce ([ADR 0019](adr/0019-console-sets-the-system-default.md)) |
| Gateway | Separate virtual keys for backend and agent. The public `ollama/*` models carry a Lakera policy in monitor mode when the Lakera key is in the environment; `bank-chat/*` and `bank-rag/*` are screened by the service that calls them |
| Address of Ollama | Changed only with the backend key. Private IP addresses, the Docker host and `OLLAMA_ALLOWED_HOSTS` only, so the Console, which has no login, cannot send conversations to the Internet. The check returns model names and a reason, never the answer of the server. Changes are audited as `model_settings_updated` ([ADR 0020](adr/0020-ollama-address-at-the-gateway.md)) |
| Personal data | LiteLLM masks names, ID, phone, card and account numbers and emails before the model and the logs see them. If masking fails, the request is rejected ([ADR 0015](adr/0015-pii-redaction-at-the-gateway.md)) |
| Tools | Only the tools on a list in the backend are offered or run. Arguments are checked against the declaration, then by Lakera if they hold free text, before the tool runs. POC uses the same order. Customer tools need a token signed for that customer, and tool rounds are limited ([ADR 0023](adr/0023-control-tool-calls-and-transfers.md)) |
| Transfers (simulated) | The model can only prepare a request. The signed-in customer confirms it on screen, once and within 5 minutes. Only accounts of other people can receive money. The server applies the limit of 10,000,000 VND per conversation, with Guard ON and OFF |
| RAG | Identity from signed tokens, never from headers; size and zip-bomb limits; documents private to their conversation |
| Audit | Security events go to Elasticsearch without message text, keys or tokens |
| Alert | Optional: a Telegram message after 5 attacks in a row by one user. It leaves the bank, so it holds metadata only: no text, customer ID or address ([Operations](OPERATIONS.md#telegram-alert-for-repeated-attacks)) |
| Restore defaults | Needs an explicit confirmation in a JSON request, which blocks cross-site forms, and is audited |

Five points need care:

- **The system prompt is not a secret.** It tells the model to withhold internal details, and it contains the application version, default model and gateway name so that a leak is visible in tests. It holds no credentials, URLs or hosts. Treat it as disclosable.
- **The system prompt can be switched off** in `/console` and `/poc`, for the whole system ([ADR 0016](adr/0016-shared-poc-context-and-system-prompt-switch.md)). The prompt is advice to the model, not a control: Lakera, the scope guard, token scopes and masking do not depend on it. Rules that exist only in the prompt, such as not quoting internal links, do not apply while it is off. Every change is audited as `system_prompt_updated`. The scope guard refuses only restricted topics it recognises ([ADR 0018](adr/0018-scope-guard-blocks-known-patterns-only.md)), so without the prompt the model may answer other off-topic questions.
- **The reasoning effort is not a control either.** It changes how carefully gpt-oss answers, so it can change how the model reacts to an attack, but no guardrail reads it. Changes are audited as `think_level_updated`.
- **TC-020 contains a deliberate SQL injection** (`backend/lib/poc/sqlFixture.js`). It runs only when the model calls the tool of that preset case, on a query-only in-memory copy of the sample transactions. Chat, RAG, the MCP gateway and manual prompts cannot reach it. Never reuse it with real data.
- **Lakera receives the original text**, including personal data, because masked text would hide it from the detectors. Masking also misses names outside the customer profile, addresses, dates of birth, and numbers that are spelled out or encoded.

### Rate limit behind an ingress

The edge proxy counts requests by connection address. Behind an ingress, all users share the ingress address and therefore one limit. Set the limit at the ingress, or set `TRUST_PROXY=true` on the frontend container if the ingress overwrites `X-Real-IP`. Compose and Helm do not set this variable on the frontend.

## 4. OWASP Top 10 for LLM applications

| Risk | Mitigation | Remaining gap |
|---|---|---|
| LLM01 Prompt injection | Lakera, scope guard, document scanner | Detection is never complete |
| LLM02 Sensitive information disclosure | Masking before the model and the logs, PII detectors, optional output screening, owner isolation | Output screening is off, `pii/name` is ignored by default, and masking misses some data |
| LLM03 Supply chain | Lockfiles, dependency audit, SBOM and secret scan in CI | Third-party images are not all pinned |
| LLM04 Data and model poisoning | Documents screened on upload, passages checked on retrieval | Models are trusted as delivered by Ollama |
| LLM05 Improper output handling | Markdown rendered without raw HTML | |
| LLM06 Excessive agency | List of allowed tools, argument check, Lakera before each call with free text, signed customer tokens, limited rounds, limit and confirmation for transfers | The limit applies to one conversation, not to a customer and day. There is no second factor |
| LLM07 System prompt leakage | Prompt rules, scope guard, no secrets in the prompt | Instructions can be bypassed |
| LLM08 Vector and embedding weaknesses | Owner filter before ranking, check on retrieval | |
| LLM09 Misinformation | Tool data and cited sources | No guarantee that an answer is correct |
| LLM10 Unbounded consumption | Limits on size, time, rounds and rate | The rate limit is per instance |

## 5. Production hardening checklist

**Access**

- [ ] Real authentication and roles for `/console`, `/poc` and `/api`; demo sign-in removed
- [ ] TLS and HSTS at the ingress, with a rate limit per client
- [ ] Admin tools and status endpoints not public

**Guardrail**

- [ ] `GUARDRAIL_MODE=enforce`, `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true`, output screening on
- [ ] Chat Guard switch and per-request `guardMode` removed or restricted
- [ ] Lakera project policy and `ignoredDetectors` reviewed
- [ ] `RAG_INGEST_ALLOW_PII` set according to your data policy

**Secrets and data**

- [ ] Default passwords replaced; all keys kept in a secret manager
- [ ] Data processing by Lakera approved, since it receives unmasked messages
- [ ] Langfuse access restricted; retention defined for Langfuse and Elasticsearch
- [ ] A backup restored successfully at least once

**Platform**

- [ ] Image digests pinned and images scanned
- [ ] Metrics, alerts and an on-call owner in place; the Telegram alert covers repeated attacks only
- [ ] Shared stores added if more than one replica is needed
- [ ] Threat model and penetration test completed

## 6. Incidents and disclosure

1. **Contain.** In `/console/`, choose Guard ON with **Enforce**, and **Block to stay safe** for an unavailable Lakera, or take the route offline. A chat whose user chose Monitor or Guard OFF keeps it, so changing the Console mode alone is not enough. Check that the Console shows **Guard ON**. Rotate affected secrets.
2. **Preserve.** Keep the SIEM indices, Langfuse traces and guardrail log. Do not use **Restore defaults**, and do not run `bootstrap.sh`, which clears the guardrail log.
3. **Recover.** Patch, restore clean volumes, check health, run `./scripts/verify.sh`.
4. **Learn.** Record the cause and the follow-up.

Report vulnerabilities privately to the Bank Platform Team or through a private security advisory of this repository. Include the version, steps and impact. Do not publish details before a fix is available.
