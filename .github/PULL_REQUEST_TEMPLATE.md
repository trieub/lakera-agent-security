## Summary

<!-- What changed and why. Link the issue or ADR. -->

## Verification

<!-- How you checked it: commands, cases, screenshots. -->

- [ ] `./scripts/verify.sh` passes
- [ ] A test covers the changed behaviour
- [ ] Documentation and `CHANGELOG.md` match the code
- [ ] An ADR records any architecture decision

## Security

- [ ] No secret, personal data or message text reaches logs, events or responses
- [ ] Ownership, scope and token checks still hold where the change touches them
- [ ] Guardrail changes were tested in Enforce and Monitor, from Chat and with the Console default

## Notes for reviewers

<!-- Rollout, migration, rollback, open questions. -->
