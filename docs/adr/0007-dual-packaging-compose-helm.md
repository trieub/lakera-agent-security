# ADR 0007: Compose and Helm share images and setup logic

- **Status:** Accepted. Startup profiles extended by
  [ADR 0014](0014-optional-rag-in-compose.md)
- **Date:** 2026-12-18
- **Code:** `docker-compose.yml`, `charts/bank-ai-guardrail/`, `scripts/`,
  `backend/setup.js`

## Context

The system must run on a laptop and on Kubernetes with the same behavior,
including secrets, image builds and the setup that follows the first start.

## Decision

- **Compose** is started by `scripts/bootstrap.sh`, which creates secrets,
  starts the stack and runs the setup container.
- **Helm** creates the same services and runs the same setup code as a hook job
  with minimal permissions.
- **`scripts/verify.sh`** is the release gate for both: syntax, tests, build,
  Compose configuration and chart rendering. `--docker` also builds the images.

## Consequences

- The same images and setup code run everywhere.
- Settings exist in two places, `.env` and `values.yaml`, and must be kept in
  step.
- The backend image contains the RAG dependencies for every role, about 3 MB
  after trimming. Compose builds it once and shares it between five roles.
- Some differences remain, such as published ports instead of an ingress.

## Alternatives

- **Helm only:** a poor local experience.
- **Compose only:** no path to Kubernetes.
- **An operator:** too complex for a reference implementation.

## Addendum: fast start by default

The full stack starts many services that most demos do not need, and setup used
to wait for Langfuse and Elasticsearch.

- Langfuse has the Compose profile `observability`; Elasticsearch and Kibana
  have `siem`. `bootstrap.sh` starts neither unless `--full` is given, and keeps
  them connected if they already run. Helm always deploys them.
- The backend does not probe an integration that is switched off.
- These services stay separate because each is a security boundary: staff API,
  RAG service, agent, MCP server and LiteLLM. Merging the edge proxy into the
  backend is possible later, but would supersede
  [ADR 0008](0008-node-frontend-edge-proxy.md).
