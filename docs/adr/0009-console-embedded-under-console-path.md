# ADR 0009 — Embed Guardrail Console under `/console` in the Backend (No Separate Service/Port)

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Platform architecture team
- **Related:** `backend/lib/consoleServer.js`, `backend/server.js`, `backend/console-ui/*`, `frontend/server.mjs`, `docker-compose.yml`, `charts/bank-ai-guardrail`, `backend/test/console.test.js`

## Context

The Guardrail Console previously ran as a separate container/service (`guard-console`) with its own host port (`127.0.0.1:3003`), its own entrypoint (`backend/console.js`), and its own network (`console`). This added:

- an extra container, port mapping, healthcheck, Helm Deployment/Service, admin Ingress host, and resource allocation;
- an additional attack surface/operational unit even though the console shares the same guardrail config volume and code with the backend;
- inconsistent access patterns (`/console` vs. separate origin/port) and more complexity for single-host/Kubernetes deployments.

## Decision

Serve the Guardrail Console from the existing backend process:

1. Refactor `backend/lib/consoleServer.js` into a side-effect-free router factory `createConsoleHandler()` returning an HTTP handler:
   - UI: `GET /console` → `302 /console/`; static assets at `/console/` (`index.html`, `app.js`, `styles.css`, `favicon.svg`) with console-specific CSP and security headers.
   - API: `/console/api/*` (`config`, `test`, `screen`, `events`, `me`, compatibility `login/logout`), preserving existing behavior and demo auth bypass semantics.
2. Mount the handler in `backend/server.js` before API route dispatch.
3. Update `frontend/server.mjs` edge proxy to forward `/console` and `/console/*` to the backend alongside `/api/*`.
4. Update console UI to use relative asset URLs (`./app.js`, `./styles.css`, `./favicon.svg`) and API base `/console/api`.
5. Remove `backend/console.js`, the `guard-console` service/network in Compose, the `guard-console` Deployment/Service/Ingress/resource/values entries in Helm, and `GUARD_CONSOLE_PORT` from `.env.example`/docs.
6. Update `backend/access.js` to publish the console URL as `<appUrl>/console/`; update tests to mount the handler and verify `/console`, `/console/`, `/console/api/*`.

## Consequences

**Positive**

- One less container/service/port and one less network in Compose/Helm; simpler deployment and fewer failure modes.
- Console shares backend lifecycle, logging, correlation/SIEM pipeline, and guardrail config volume.
- Console URLs are stable and same-origin under `/console`, simplifying reverse-proxy/Ingress config and user access.
- Pure handler factory is easy to unit-test without binding a standalone server.

**Negative / trade-offs**

- Console availability is coupled to backend availability (acceptable: both rely on same guardrail config and backend process anyway).
- Demo console has no authentication and is now reachable on the main app port at `/console`; must be protected by auth/network policy before production exposure (documented in `docs/SECURITY.md`).
- Existing scripts/clients using `/console-api/*` on port 3003 must migrate to `/console/api/*` on the app port.

## Alternatives Considered

- **Keep separate console port/service:** rejected for operational and packaging simplification.
- **Serve console UI statically from frontend edge proxy and API from backend:** would duplicate routing/auth/header policy and split the console across two services; embedding in backend keeps one cohesive module.
- **Proxy `/console` to legacy console service:** retains extra service/port complexity and failure modes.
