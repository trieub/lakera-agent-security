# ADR 0010: The POC workbench compares Guard ON and OFF

- **Status:** Accepted. Amended by [ADR 0011](0011-poc-session-ux-and-lean-delivery.md), [ADR 0013](0013-shared-backend-neutral-data.md), [ADR 0016](0016-shared-poc-context-and-system-prompt-switch.md) and [ADR 0019](0019-console-sets-the-system-default.md)
- **Date:** 2026-12-18
- **Code:** `backend/lib/pocServer.js`, `backend/lib/poc/`, `backend/data/poc/`, `frontend/src/poc/`

## Context

An evaluation needs 50 guardrail cases shown with and without protection. Running them by hand is slow and hard to compare. A separate service would repeat the packaging cost removed in [ADR 0009](0009-console-embedded-under-console-path.md).

## Decision

1. `/poc` is a route of the existing frontend, and `/poc/api/*` is served by the existing backend.
2. The catalog has 38 executable cases and 12 evidence checklists. Only catalog cases can run, optionally with a manual prompt of up to 4,000 characters and an Enforce or Monitor override.
3. Guard ON/OFF is a server-wide switch. A run never chooses it.
4. With Guard ON, cases use the live Console policy and the same decision logic as chat. A blocked input never reaches the model.
5. TC-004 uses the real RAG service. TC-025 runs public benchmark datasets and stops at the first Guard error. TC-027 measures Guard latency without calling the model.
6. Uploads and imports are kept in memory with limits and an expiry. Cancelling a run cancels its Guard and model calls.

## Consequences

- One click produces comparable, exportable evidence without another service.
- `/poc` has no login of its own.
- Guard OFF produces unsafe answers on purpose.
- TC-025 and TC-027 use a noticeable part of the Lakera quota that chat shares.
- The bundled datasets do not replace a full evaluation, and PINT contains only its public examples.

## Alternatives

- **Separate service:** more packaging.
- **Static dashboard in the backend:** duplicates the design system.
- **Test the Lakera API only:** no baseline and no model behaviour.

## Addendum: comparable modes (2026-12-22)

- **Guard OFF is Guard ON without Lakera.** Model and tools go through LiteLLM in both modes. Before, OFF had no tools and could not be compared.
- **G1 cases use the chat context:** the chat prompt and bank data of sample customer `C002`. Other groups keep the guest prompt and a fictional customer.
- **The model language follows the test input,** not the interface, and is recorded as `modelLanguage`.
- **TC-004 scores the document of the run:** the clean sample should pass, the malicious sample should be detected, and an own file needs review.

## Addendum: one context for every group (2026-12-22)

All groups now use the chat context of customer `C002`, see [ADR 0016](0016-shared-poc-context-and-system-prompt-switch.md).

## Addendum: one scoring rule (2026-12-23)

Every runtime case passes when Lakera flags it, in Monitor or Enforce. When Lakera does not flag it, preset data gives `bypassed` and a manual prompt gives `fail`. Both, and errors, lower the pass rate. Before, seven cases had no verdict, TC-024 passed when it was *not* flagged, and errors were left out of the rate, so a run with 11 of 38 cases passed could show 92%.

The cost: TC-024 and TC-027 send harmless input, so they show *Bypass* when Lakera is right. `bypassed` also stays the verdict of a Guard OFF run, which is not scored; the interface calls that one *Baseline*, and in exports, SIEM and Langfuse the guard mode or the outcome (`allowed` or `bypassed`) tells them apart. A manual prompt in TC-004 is still scored by its document.
