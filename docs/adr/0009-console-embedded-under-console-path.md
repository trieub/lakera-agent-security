# ADR 0009: The Console is served by the backend under `/console`

- **Status:** Accepted
- **Date:** 2026-12-18
- **Code:** `backend/lib/consoleServer.js`, `backend/console-ui/`

## Context

The Guardrail Console ran as its own service with its own port, although it
shared code and configuration with the backend. It added a container, a Helm
deployment, an ingress host and another surface to protect.

## Decision

The backend serves the Console interface at `/console/` and its API at
`/console/api/*`. The edge proxy forwards both. The separate service, network,
port and Helm resources are removed.

## Consequences

- There is one service less to run, and the Console shares the backend's logging
  and audit.
- The Console has a stable address on the same origin.
- The Console is available only when the backend is.
- The Console is now reachable on the main port without a login. Protect it
  before exposing the stack; see [Security](../SECURITY.md).

## Alternatives

- **Keep the separate service:** more to operate for no benefit.
- **Interface in the edge proxy, API in the backend:** splits one feature across
  two services.
