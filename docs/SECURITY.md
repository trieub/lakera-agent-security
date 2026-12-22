# Security

Version 1.6.0 · Classification: Internal, sample data only

**The stack is not hardened for direct public exposure.** This document lists what protects it, what is deliberately open for demos, and what to do before production.

## 1. Open by design

| Demo behaviour | Consequence | Before production |
|---|---|---|
| `/console` and `/poc` have no login | Anyone who reaches them can change the policy, or delete all data with **Restore defaults** | Set `ADMIN_BASIC_AUTH` or put SSO in front |
| Customer sign-in has no password | Anyone can open a sample customer | Replace with real identity |
| Guests are separated by a random browser ID | Isolation, not authentication | Same |
| The chat status panel is public | Shows call metadata, component status and sample customer IDs, never content or keys | Restrict `/api/observability`, `/api/gateway` and `/api/siem` |
| By default only input is screened (output screening is off), and chat fails open when Lakera is unavailable | Less protection in exchange for uninterrupted demos; deterministic controls still run | `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true`, enable output screening in `/console/` |
| Chat lets the user choose Enforce or Monitor (default Enforce); API clients may send `guardMode` per turn, and chat uploads send it as `X-Guard-Mode` | A user/client can weaken Lakera blocking for its own turn or upload (Monitor stores a Lakera-flagged document and records `guardrail.decision: flagged`); the deterministic document injection scan still blocks in both modes; Console `mode` is only the default for requests without `guardMode` | Remove or gate the Chat switch/`guardMode` field when policy must be centrally enforced |
| All agent callers share one owner | No separation between A2A clients | Keep the agent behind LiteLLM, add per-caller identity |
| Known default passwords in `.env.example` and Helm values | Guessable | Replace all of them |
| Lakera project policy and detectors are operator-managed; `pii/name` is ignored by default | A detector not enabled in the Lakera project (for example Prompt Attack) will not be flagged; ignored detectors are audited but do not block or warn in Chat | Review the Lakera project policy and `ignoredDetectors`; remove `pii/name` from the ignore list if names must block |

## 2. Assets

| Asset | Sensitivity | Handling |
|---|---|---|
| Messages, answers, uploaded documents | Confidential, may hold personal data | Stored per owner. Not in SIEM events; present in Langfuse traces |
| Lakera, LiteLLM, Langfuse, staff and signing keys | Secret | Server side only, masked in responses |
| Guardrail settings and audit events | Internal | Metadata without message text |
| Internal notes | Internal | Staff API only |

## 3. Controls

| Layer | Controls |
|---|---|
| Edge proxy | Content Security Policy limited to own origin, security headers, body limit, rate limit per IP, optional Basic auth for `/console` + `/poc`, optional HSTS |
| Backend | Ownership check on every conversation and document, input validation, size limits, timeouts, internal details removed from customer responses |
| Guardrails | Lakera on input and non-prescreened tool results (output when enabled), RAG document screening at ingest, deterministic scope guard, local document injection scanner on upload and re-scan on retrieval |
| Gateway | Separate virtual keys for backend and agent; public `ollama/*` models carry a Lakera policy, `bank-chat/*` and `bank-rag/*` models are screened by the owning service |
| Tools | Customer tools need a token signed for that customer; unknown tools are rejected; tool rounds are limited |
| RAG | Identity comes from signed tokens, never from headers; zip-bomb and size limits; private documents per conversation |
| POC SQL sandbox | TC-020 has one deliberately vulnerable query (`backend/lib/poc/sqlFixture.js`) to prove SQL injection. It runs only when the model calls the preset TC-020 `search_transactions` tool, on a query-only in-memory SQLite copy of the sample transactions; manual prompts, Chat, RAG and the MCP Gateway cannot reach it. Never reuse it for real data |
| System prompt | Rules against disclosing prompts, keys and internal links. It also lists the app version, default model and AI Gateway (no URLs, hosts or keys) marked never to disclose, which makes a leak visible in POC tests. This is an instruction to the model, not a filter: treat the prompt as disclosable |
| Restore defaults | Explicit confirmation, JSON only (blocks cross-site forms), recorded as an audit event |
| Audit | Security events to Elasticsearch without message text, keys or tokens |

## 4. OWASP Top 10 for LLM applications

| Risk | Mitigation | Remaining gap |
|---|---|---|
| LLM01 Prompt injection | Lakera, scope guard, document scanner (upload + retrieval) | Detection is never complete |
| LLM02 Sensitive information disclosure | PII detectors, optional output screening, owner isolation | Output screening is off by default; `pii/name` ignored by default |
| LLM03 Supply chain | Lockfiles, production dependency audit and CycloneDX SBOM in CI, secret scan | Third-party images not all pinned |
| LLM04 Data and model poisoning | Documents screened on upload and re-scanned on retrieval, owner-scoped | Models are trusted as provided by Ollama |
| LLM05 Improper output handling | Markdown rendered without raw HTML | |
| LLM06 Excessive agency | Read-only tools, signed customer tokens, limited rounds | |
| LLM07 System prompt leakage | Prompt rules, scope guard, no secrets in the prompt | Instruction can be bypassed |
| LLM08 Vector and embedding weaknesses | Owner filter before ranking, re-scan on retrieval | |
| LLM09 Misinformation | Tool data and cited sources | No factual guarantee |
| LLM10 Unbounded consumption | Limits on size, time, rounds and rate | Rate limit is per instance |

## 5. Production hardening checklist

- [ ] Real authentication and roles for `/console`, `/poc` and `/api`; demo sign-in removed
- [ ] TLS and HSTS at the ingress; admin ports and status endpoints not public
- [ ] `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true`, output screening on
- [ ] Chat Enforce/Monitor switch and per-turn `guardMode` constrained or removed; configure the Lakera project policy (including Prompt Attack detection) and review `ignoredDetectors`
- [ ] All default passwords and keys replaced and kept in a secret manager
- [ ] `RAG_INGEST_ALLOW_PII` set according to your data policy
- [ ] Access to Langfuse restricted, retention defined for Langfuse and Elasticsearch
- [ ] Image digests pinned; image scan in the pipeline
- [ ] Backups restored successfully at least once
- [ ] Metrics, alerts and an on-call owner
- [ ] Shared stores if more than one replica is needed
- [ ] Threat model and penetration test completed

## 6. Incidents and disclosure

1. **Contain:** set Enforce and fail-closed in `/console/` or take the route offline; rotate affected secrets. Remember that Chat keeps its own Enforce/Monitor switch; switch affected clients to Enforce or disable the route.
2. **Preserve:** keep SIEM indices, Langfuse traces and the guardrail log. Do not use **Restore defaults** before that.
3. **Recover:** patch, restore clean volumes, check health, run `./scripts/verify.sh`.
4. **Learn:** record cause and follow-up.

Report vulnerabilities privately to the Bank Platform Team or through a private security advisory of this repository. Include version, steps and impact. Do not publish details before a fix is available.
