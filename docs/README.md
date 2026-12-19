# Documentation Register

| Field | Value |
|---|---|
| System | Blue AI Guardrail (AI/Agent/MCP Gateway + guarded chatbot + RAG) |
| Version | 1.4.0 (release candidate) |
| Status | Reference implementation — private-network demo; production hardening required |
| Owner | Blue Platform Team |
| Classification | Internal |

## Reading Paths

- **Overview:** [`../README.md`](../README.md) → [`ARCHITECTURE.md`](ARCHITECTURE.md)
- **Integrate / test APIs:** [`API.md`](API.md) + [`POC.md`](POC.md)
- **Deploy / operate:** [`DEPLOYMENT.md`](DEPLOYMENT.md) + [`OPERATIONS.md`](OPERATIONS.md) + [chart README](../charts/bank-ai-guardrail/README.md)
- **Security review:** [`SECURITY.md`](SECURITY.md) + [`adr/`](adr/README.md)
- **Contribute:** [`../CONTRIBUTING.md`](../CONTRIBUTING.md) + [`CODING_STANDARDS.md`](CODING_STANDARDS.md)

## Document Register

| Document | Content |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | Context/container/component views, runtime flows, data model, quality, known limitations |
| [`API.md`](API.md) | REST, NDJSON streaming, MCP, A2A, console, POC and staff API contracts |
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | Prerequisites, Compose and Helm deployment, configuration, TLS, upgrade/rollback, air-gapped |
| [`OPERATIONS.md`](OPERATIONS.md) | Health, monitoring gaps, backup/restore, troubleshooting, secret rotation, release checklist |
| [`SECURITY.md`](SECURITY.md) | Trust boundaries, controls, OWASP LLM Top 10 mapping, hardening checklist, disclosure |
| [`POC.md`](POC.md) | `/poc` workbench, guardrail modes, 50-case catalog, TC-025/026/027, quota notes |
| [`CODING_STANDARDS.md`](CODING_STANDARDS.md) | Toolchain, code/security/test/review rules |
| [`adr/README.md`](adr/README.md) | Architecture Decision Records 0001–0011 |
| [`../CHANGELOG.md`](../CHANGELOG.md) | Release history (Keep a Changelog) |
| [`../charts/bank-ai-guardrail/README.md`](../charts/bank-ai-guardrail/README.md) | Helm values, install/upgrade/rollback, ingress, troubleshooting |

## Change Rules

- Architecture-affecting changes: add/update an ADR in [`adr/`](adr/README.md).
- API or security-control changes: update [`API.md`](API.md) / [`SECURITY.md`](SECURITY.md).
- Packaging/values changes: update [`DEPLOYMENT.md`](DEPLOYMENT.md) and the chart README.
- Every release: `./scripts/verify.sh` must pass before tagging.
