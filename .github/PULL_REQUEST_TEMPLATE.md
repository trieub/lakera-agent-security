## Summary

<!-- What changed, why, and which issue/ADR it addresses. -->

## Type of change

- [ ] Bug fix
- [ ] Feature
- [ ] Refactor / code quality
- [ ] Documentation
- [ ] Packaging / CI / deployment
- [ ] Security hardening

## Verification

- [ ] `npm run lint` passes
- [ ] `npm run format:check` passes
- [ ] `./scripts/verify.sh` passes (backend 204 + frontend 52 tests, UI/accessibility tests, frontend build, Compose config, Helm lint/template)
- [ ] Added/updated regression tests for behaviour changes
- [ ] Updated docs (`README.md`, `docs/*`, chart README, `CHANGELOG.md`) as needed
- [ ] Added/updated ADR for architecture-affecting decisions
- [ ] Checked Chat Enforce/Monitor ↔ Guardrail Console policy behavior if guardrail flow changed

## Security review

- [ ] No secrets/PII/message content added to logs or errors
- [ ] Ownership/scope/token checks updated if affected
- [ ] CSP/security headers, edge proxy or dependency changes reviewed

## Notes for reviewers

<!-- Screenshots, rollout notes, migration/rollback considerations. -->
