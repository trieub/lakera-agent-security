# ADR 0003: Layered guardrails

- **Status:** Accepted. Amended by
  [ADR 0017](0017-screen-the-whole-conversation.md),
  [ADR 0018](0018-scope-guard-blocks-known-patterns-only.md),
  [ADR 0019](0019-console-sets-the-system-default.md),
  [ADR 0022](0022-scanners-look-for-commands-to-the-assistant.md),
  [ADR 0023](0023-control-tool-calls-and-transfers.md) and
  [ADR 0028](0028-documents-pass-without-lakera.md)
- **Date:** 2026-12-18
- **Code:** `backend/lib/guardrail.js`, `backend/lib/chat/scopeGuard.js`,
  `backend/lib/rag/security.js`, `backend/lib/chat/prompts.js`

## Context

The assistant must stay on banking topics, resist prompt injection and secret
extraction, and survive malicious documents. It must keep a basic level of
protection when Lakera is unavailable, and must not screen the same content
twice.

## Decision

Use several layers with clear responsibilities:

1. **Lakera Guard** screens input, tool results and documents, and output when
   enabled. Mode (`enforce` or `monitor`) and fail mode (`open` or `closed`) are
   configurable. `pii/name` is ignored by default because Vietnamese names cause
   false positives; it is still recorded.
2. **Scope guard**, deterministic, blocks off-topic questions, prompt injection
   and secret extraction before the model is called. It respects Monitor for
   input that Lakera flagged.
3. **Document scanner**, deterministic, blocks malicious documents on upload and
   filters unsafe passages on retrieval, whatever the Lakera mode is.
4. **System prompt** states the scope and tells the model that documents and
   tool results are data, not instructions.
5. **Screen once.** Documents are screened by Lakera when stored and not again
   for each search.

## Consequences

- Safety does not depend on one provider or on the model following instructions.
- Blocked questions cost no model tokens.
- Monitor stays a true monitor mode.
- Patterns can be wrong in both directions, so every change to them needs
  regression tests.
- Rules exist in code and in the prompt and must be kept consistent.

## Alternatives

- **Prompt only:** unreliable against deliberate attacks.
- **A separate model as topic classifier:** more latency, cost and another
  dependency.
- **Lakera only:** no protection during an outage and no firm topic boundary.
