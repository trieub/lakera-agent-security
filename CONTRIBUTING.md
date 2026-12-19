# Contributing

## Workflow

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend   # Node >= 22.18 (.nvmrc)
npm run lint && npm run format:check
npm run test:frontend && npm test
npm run build
./scripts/verify.sh            # full gate incl. Compose/Helm when tools available
```

Use a focused branch, small reversible commits, and Conventional Commit style messages (`feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`). Never commit `.env`, `ACCESS.md`, keys, customer/PII data or internal notes.

## Code and Security

Follow [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md) and [`docs/SECURITY.md`](docs/SECURITY.md):

- Keep guardrails layered (Lakera + deterministic scope guard + local RAG scanner) and fail-closed defaults.
- All model/tool/agent traffic goes through LiteLLM; never add direct Ollama/upstream MCP calls.
- Validate ownership, ids, body sizes/types and auth at boundaries; do not expose secrets, raw prompts or guest capabilities in logs/SIEM.
- Keep POC `/poc` code-split and isolated from the chat bundle/CSS; self-host assets (no external fonts/CDNs).

## Pull Request Checklist

- [ ] `npm run lint` and `npm run format:check` pass
- [ ] `npm test` and `npm run test:frontend` pass (new/updated regression tests included)
- [ ] New/changed UI panels pass axe-core accessibility tests (`npm --prefix frontend run test:a11y`)
- [ ] `npm run build` passes
- [ ] `./scripts/verify.sh` passes (or explain any skipped tooling)
- [ ] Docs updated: `README.md`, relevant `docs/*`, chart README, `CHANGELOG.md`; ADR added/updated for architecture-affecting changes
- [ ] Env/config parity updated across `.env.example`, `docker-compose.yml`, Helm values/templates
- [ ] Security reviewed: ownership/scope checks, no PII/secrets in logs or public observability payloads, CSP/dependency changes checked
- [ ] Manual verification notes/screenshots for UI changes; rollout/migration/rollback notes when relevant

## Issues and Disclosure

Open an issue with reproduction steps, expected vs actual behavior and affected version. For security vulnerabilities, follow the private disclosure process in [`docs/SECURITY.md`](docs/SECURITY.md) — do not post exploit details or secrets publicly.

## License

Proprietary — internal use only. See [`LICENSE`](LICENSE).
