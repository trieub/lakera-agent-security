# CLAUDE.md — Engineering Guide

Bank AI Guardrail: guarded banking assistant reference stack (LiteLLM AI/Agent/MCP Gateway, RAG, A2A agent, Lakera Guard + deterministic controls, Langfuse/Elastic SIEM, `/poc` workbench, Compose + Helm). Release candidate status and demo-auth caveats: `README.md` / `docs/SECURITY.md`.

## Start Here

1. `README.md` → `docs/ARCHITECTURE.md` → `docs/CODING_STANDARDS.md` → `docs/SECURITY.md`.
2. Check `docs/adr/` before changing architecture; add an ADR for significant decisions.
3. Never commit `.env`, `ACCESS.md`, secrets, real customer data or internal notes.

## Commands (Node >= 22.18)

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run check                # lint, format, frontend and backend tests
npm run build
./scripts/verify.sh          # full gate; --docker builds app images
```

## Architecture Boundaries

- Guardrails are layered: Lakera (external) + deterministic `backend/lib/chat/scopeGuard.js` + local `backend/lib/rag/security.js`. Never weaken the production fail-closed path (demo defaults: ADR 0012) or remove deterministic controls.
- Only LiteLLM talks to Ollama/upstreams; backend/RAG/agent use the AI Gateway and MCP Gateway.
- RAG documents/history are server-owned and owner-scoped (`customerId`, `guest:<capability>` hashed for audit, `a2a`, conversationId); never trust client history or ids.
- Backend and data are brand-neutral and shared; the two bank skins are frontend/console only (ADR 0013).
- Internal notes (`backend/data/internal`) mount only into `staff-api`; never reference them from chat/RAG/MCP.
- POC `/poc` is a lazy React route with isolated CSS (`frontend/src/poc/*`, `poc.css`/`poc-*`); backend `/poc/api/*` is allowlisted cases only (dataset/update ids, bounded manual prompt ≤4,000 chars, per-case guardMode).
- Chat, POC and Console share `bank-demo-brand` / `guardlab-language` (and `guardlab-theme` for POC + Console), the 232px rail/display-options pattern and route-veil motion; POC/Console boot scripts (`frontend/public/boot.js`, `backend/console-ui/boot.js`, served no-cache) apply preferences before paint, and shared UI contracts are covered by `frontend/test/rail.test.mjs` + `test-a11y/`.
- Demo auth: `/console` and `/poc` are unprotected unless ingress or `ADMIN_BASIC_AUTH` is set; document/keep production hardening accurate.
- Frontend edge proxy (`frontend/server.mjs`) is Node built-ins only (no nginx); static Brotli/gzip + ETag, route preload hints, CSP `'self'`, self-hosted fonts.

## Verification

- Backend change: `cd backend && npm test` plus relevant integration tests (chat, RAG, scope, agent, console, POC).
- Frontend change: `npm run test:frontend`, `npm run build`, `npm run lint`, `npm run format:check`.
- Packaging/env change: `docker compose config -q`, `helm lint charts/bank-ai-guardrail`, `helm template`, `.env.example`/Compose/Helm parity.
- Security-sensitive change: add adversarial tests and update `docs/SECURITY.md`/ADR; no PII/secrets in logs or public observability payloads.
