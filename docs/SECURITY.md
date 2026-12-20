# Security

| Field | Value |
|---|---|
| Version | 1.4.0 (release candidate) |
| Classification | Internal — demo data only |
| Status | Reference implementation; **not hardened for direct public exposure** |

## 1. Scope and Demo Caveats

This stack is an internal reference/demo. Before any production/Internet exposure:

- `/console` and `/poc` are **unauthenticated**; put them behind SSO/VPN/authenticated ingress (or disable routes).
- Demo customer login is passwordless by design; replace with real identity/OIDC.
- Guest access uses a browser-generated `X-Guest-Id` capability for conversation isolation only — not an authentication mechanism.
- A2A agent contexts share the internal `a2a` owner; keep `bank-agent` reachable only through LiteLLM and add per-caller ownership/auth before direct exposure.
- Sessions, POC uploads and gateway event rings are in-memory; conversations/RAG are single-instance file stores. Multi-replica deployments need shared state and sticky routing or redesign.
- `.env` and `ACCESS.md` contain secrets; they are gitignored and must remain 0600. Rotate any key accidentally shared. Default demo passwords/keys in `.env.example`/Helm values (`Admin@1234`, DB passwords, encryption salt) must be replaced for non-demo deployments (`./scripts/bootstrap.sh` rotates generated secrets).
- `POST /api/chat` supports a per-turn optional `guardMode=enforce|monitor` override for demo/comparison (also selectable in the chat settings panel). Omitting it uses the Console policy. Production deployments that require an immutable server-only enforcement policy must authenticate/protect `/api/chat` or remove/ignore the override before exposing the API.
- **Demo guardrail defaults:** bootstrap config screens input only (`screenOutput=false`) and uses `failMode=open` when Lakera is unavailable; deterministic scope guard and local RAG scanner remain active. Production must set `GUARDRAIL_FAIL_MODE=closed`, `GUARDRAIL_REQUIRE_ACTIVE=true`, and enable output screening; see ADR 0012.

## 2. Assets and Classification

| Asset | Sensitivity | Handling |
|---|---|---|
| Demo customer data, POC scenario (Brian), public bank data | Internal/demo | Bundled in images; internal notes only mounted to `staff-api` |
| Chat prompts/answers, uploaded documents (may contain customer PII) | Confidential | Server-side history; RAG documents owner/conversation-scoped; not sent to SIEM logs; PII in uploads allowed by default but still screened |
| Lakera API key, LiteLLM master/virtual keys, MCP HMAC secret, staff key, Langfuse/ES credentials | Secret | Env/secret files; masked in API responses; never sent to browser/SIEM |
| Guardrail config/events, audit/KPI metadata | Internal | Volume `guardrail-config`; SIEM events exclude message content/secrets |

## 3. Trust Boundaries and Controls

Browser → edge proxy → backend → internal gateway/RAG/MCP/agent → external Lakera/Ollama.

| Layer | Controls |
|---|---|
| Edge (`frontend/server.mjs`) | CSP `'self'` only (no third-party fonts/scripts), X-Frame-Options DENY, nosniff, no-referrer, Permissions-Policy, COOP/CORP, optional HSTS (`ENABLE_HSTS=true`), optional HTTP Basic auth (`ADMIN_BASIC_AUTH`) for `/console` + `/poc`, per-IP rate limit, upload limit 413, request timeout 300 s, static path traversal guard, no source maps/debug endpoints |
| Backend | Body size limits, strict validation of ids/upload fields, owner/conversation checks (`customerId`, `guest:<cap>`, `a2a`, brand), read-only internal notes mount, configurable guardrail fail mode (demo default fail-open/input-only; production fail-closed via env), deterministic scope guard + RAG injection scanner, secret masking, graceful shutdown |
| AI Gateway | Only LiteLLM talks to Ollama; master key server-side; internal chat/embedding model groups excluded from gateway guardrail policy to avoid double screening; browser uses LiteLLM via backend only |
| MCP | Public tools separate from bank tools; `/mcp/bank` requires HS256 scoped token per customer/brand; unknown tools rejected |
| Data/RAG | Ingest screened once (Lakera + local scanner), chunked and owner-scoped; retrieval re-filters risky chunks and strips invisible controls; private document ids/owners isolated per brand |
| Observability | SIEM sanitizer strips sensitive keys (`content`, `messages`, `prompt`, `answer`, `token`, `api_key`, …) and bounds queue/ring buffers; Langfuse queue bounded, errors swallowed |
| Browser storage | POC results/manual notes only in `sessionStorage` tied to backend epoch; settings per brand in `localStorage`; no credentials stored there |
| Organization data / Platform API | Imported datasets stay in bounded backend memory (no disk/log), validated/deduped; Platform API credentials resolved server-side, never returned; policy create/apply uses allowlisted Platform host, explicit `apply:true` + UI confirmation, and audit events |

## 4. OWASP LLM Top 10 Mapping

| Risk | Mitigation in this repo |
|---|---|
| LLM01 Prompt Injection | Lakera Prompt Defense input/tool/output + deterministic `scopeGuard` + local `rag/security.js` scanner, untrusted tool/document handling in prompt |
| LLM02 Sensitive Information Disclosure | Lakera DLP/PII detectors (configurable ignore list), output screening, document PII policy, SIEM sanitizer, internal data isolation |
| LLM03 Supply Chain | Lockfiles (`npm ci`), minimal deps, internal base image override, single gateway boundary; pin image digests + SCA/SBOM before production |
| LLM04 Data and Model Poisoning | RAG ingest screening, owner/scoped documents, untrusted content isolated in system/context conventions |
| LLM05 Improper Output Handling | Frontend renders Markdown without `innerHTML`; API JSON/NDJSON only |
| LLM06 Excessive Agency | Bank tools require scoped backend-signed MCP token; guest cannot see `get_my_*`; tool result screening; bounded tool rounds |
| LLM07 System Prompt Leakage | Prompt Defense + scope guard refusal on prompt-disclosure attempts; system prompt only server-side |
| LLM08 Vector and Embedding Weaknesses | Per-owner/brand retrieval filter; embedding dims check; retrieval re-scan; input char cap |
| LLM09 Misinformation | RAG citations/grounding + scope guard restrict domain; not a factual guarantee |
| LLM10 Unbounded Consumption | Body/upload/chars/messages caps, timeouts, bounded queues/rings, POC Guard call limits/fail-fast, serialized Ollama calls |

Other standards/benchmarks (ASVS/ISO/NIST) are **not** formally mapped here; use the checklist below for production gap assessment.

## 5. Production Hardening Checklist

- [ ] Authenticate/authorize `/console`, `/poc`, `/api/*` (SSO/OIDC/RBAC), disable demo login, remove/guard demo customer endpoints.
- [ ] TLS at trusted ingress, HSTS (`ENABLE_HSTS=true` or ingress), restrict `APP_BIND`/admin ports, network policies.
- [ ] Replace all demo secrets/passwords/keys; rotate Lakera key; restrict `.env`/`ACCESS.md` delivery; use secret manager (Helm `existingSecret`).
- [ ] Pin third-party image tags/digests (LiteLLM, Langfuse, Postgres, Redis, ClickHouse, MinIO, Elasticsearch, Kibana) and run SCA/SBOM/secret scanning in CI.
- [ ] Shared stores for sessions/conversations/RAG/uploads if scaling beyond one replica; database backups + restore drills.
- [ ] Add Prometheus metrics, alerting, SLOs, audit log export/shipping; review retention/ILM.
- [ ] Configure real PII policy for uploads (`RAG_INGEST_ALLOW_PII=false` where required) and verify Lakera detector policy/ignored list.
- [ ] Rate limiting/auth for chat/uploads/login; WAF for public ingress.
- [ ] Review ADRs/limitations and conduct threat model + pentest before release.

## 6. Incident Response and Disclosure

1. Contain: disable Lakera mode/fail-closed, rotate gateway/Lakera/staff/MCP secrets, isolate affected containers/volumes.
2. Preserve evidence: do not send raw prompts/PII in SIEM; snapshot audit events (`guardrail-config` volume, Elasticsearch indices) and Langfuse traces under access control.
3. Eradicate/recover: patch/upgrade, restore volumes from clean backup, verify `/healthz` and `/api/guardrail/status`, re-run `./scripts/verify.sh`.
4. Report vulnerabilities privately to the Bank Platform Team security owner / repository maintainers (internal service desk or private security advisory) — do **not** open public issues containing exploit details or secrets. Include reproduction, impact, affected version and suggested fix.

## 7. Verification

`./scripts/verify.sh` runs lint, format check, backend/frontend tests, production build, Compose validation and Helm lint/template. Security-relevant tests cover guardrail decisions, fail-closed/fail-open behavior, session/ownership isolation, MCP token scoping, upload validation, SIEM sanitization, CSP/security headers and POC dataset/latency error handling.
