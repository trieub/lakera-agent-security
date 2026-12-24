## Summary

<!-- Describe what changed and why. Link to the issue or the ADR. -->

## Testing

<!-- Describe how you tested the change: commands, cases, and screenshots. -->

- [ ] `./scripts/verify.sh` passes.
- [ ] A test covers the changed behavior.
- [ ] The documentation and `CHANGELOG.md` match the code.
- [ ] An ADR records each architecture decision.

## Security

- [ ] Logs, events, and responses contain no secrets, personal data, or message
  text.
- [ ] Ownership, scope, and token checks still apply to the changed code.
- [ ] Guardrail changes are tested in Enforce and Monitor, from Chat and with
  the Console default.

## Notes for reviewers

<!-- Describe the rollout, migration, rollback, and open questions. -->
