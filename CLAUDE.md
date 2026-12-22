# CLAUDE.md — Engineering Guide

Bank AI Guardrail: guarded banking assistant reference stack (LiteLLM AI/Agent/MCP Gateway, RAG, A2A agent, Lakera Guard + deterministic controls, Langfuse/Elastic SIEM, `/poc` workbench, Compose + Helm). Release candidate status and demo-auth caveats: `README.md` / `docs/SECURITY.md`. Current branch: `bobtail`.

## Start Here

1. `README.md` → `docs/ARCHITECTURE.md` → `docs/CODING_STANDARDS.md` → `docs/SECURITY.md`.
2. Check `docs/adr/` before changing architecture; add an ADR for significant decisions.
3. Never commit `.env`, `ACCESS.md`, secrets, real customer data or internal notes.
4. Documentation describes the current code. Update `CHANGELOG.md`, affected docs and the chart README with behavior or packaging changes.

## Commands (Node >= 22.18)

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run check                # lint, format, frontend and backend tests
npm run build                # frontend typecheck + production build
./scripts/verify.sh          # full gate; --docker builds app images
./scripts/bootstrap.sh       # local stack: default minimal (no RAG), --rag (core + RAG), --full (RAG + Langfuse + SIEM)
```

## Architecture Boundaries

- Guardrails are layered: Lakera (external) + deterministic `backend/lib/chat/scopeGuard.js` + local `backend/lib/rag/security.js`. Never weaken the production fail-closed path (demo defaults: ADR 0012) or remove deterministic controls.
- Chat's guardrail switch is local: Chat settings expose only Enforce/Monitor (`sessionStorage` key `bank-demo-guard-mode`, default Enforce), and every chat request sends `guardMode` (chat uploads send it as `X-Guard-Mode`). Changing the Guardrail Console mode does not change Chat's selected mode. Console still owns `enabled`, credentials, `screenInput`, `screenOutput`, `failMode` and is the default for API clients that omit `guardMode` (ADR 0012 addendum, `SECURITY.md`).
- RAG (`rag-service` + bge-m3) is optional in Compose (profile `rag`, `RAG_ENABLED`, ADR 0014); Helm always runs it. Keep `RAG_ENABLED=false` paths working (no `rag` MCP server, `409 rag_disabled` uploads).
- Only LiteLLM talks to Ollama/upstreams; backend/RAG/agent use the AI Gateway and MCP Gateway. LiteLLM's Lakera policy applies only to public `ollama/*` models; backend-owned `bank-chat/*` and `bank-rag/*` flows are screened by the owning service to avoid duplicate Lakera calls.
- RAG documents/history are server-owned and owner-scoped (`customerId`, `guest:<capability>` hashed for audit, `a2a`, conversationId); never trust client history or ids.
- Backend and data are brand-neutral and shared; the bank skins (`blue`, `red`, `green`) are frontend/console presentation only (ADR 0013).
- Internal notes (`backend/data/internal`) mount only into `staff-api`; never reference them from chat/RAG/MCP.
- POC `/poc` is a lazy React route with route-specific CSS (`frontend/src/poc/*`, `poc*.css`); backend `/poc/api/*` is allowlisted cases only (dataset/update ids, bounded manual prompt ≤4,000 chars except the dataset case, per-case guardMode). Guard OFF is the same LiteLLM AI/MCP workflow without Lakera; G1 cases use the Chat prompt/data of `C002`; model language follows the test input (`modelLanguage`). Results are session-only (`sessionStorage` `bank-poc-session-v3`, shared by both UI languages, tied to backend `sessionId`); settings live in `localStorage` `bank-poc-dashboard-v6` with legacy v5 preference migration.
- Chat, POC and Console share `bank-demo-brand` / `guardlab-language` (and `guardlab-theme` for POC + Console), the 232px rail/display-options pattern and route-veil motion. POC/Console boot scripts (`frontend/public/boot.js`, `backend/console-ui/boot.js`, served no-cache) apply brand/theme before paint; language is applied by the UI after mount. Shared UI contracts are covered by `frontend/test/rail.test.mjs` + `test-a11y/`.
- Demo auth: `/console` and `/poc` are unprotected unless ingress or `ADMIN_BASIC_AUTH` is set; document/keep production hardening accurate.
- Frontend edge proxy (`frontend/server.mjs`) is Node built-ins only (no nginx): static Brotli/gzip (written by `frontend/precompress.mjs` at build, runtime fallback) + ETag, route preload hints, CSP `'self'`, self-hosted fonts, streaming API proxy, upload limit, per-IP rate limit and optional Basic auth for `/console` + `/poc`.

## Verification

- Backend change: `cd backend && npm test` plus relevant integration tests (chat, RAG, scope, agent, console, POC).
- Frontend change: `npm run test:frontend`, `npm run build`, `npm run lint`, `npm run format:check`.
- Packaging/env change: `docker compose config -q`, `helm lint charts/bank-ai-guardrail`, `helm template bank charts/bank-ai-guardrail`, `.env.example`/Compose/Helm parity.
- Security-sensitive change: add adversarial tests and update `docs/SECURITY.md`/ADR; no PII/secrets in logs or public observability payloads.
- CI (`.github/workflows/ci.yml`) runs production dependency audit, SBOM generation, secret scan, lint/format, `./scripts/verify.sh`, and an image build smoke on pull requests and pushes to `main`/`master`.
