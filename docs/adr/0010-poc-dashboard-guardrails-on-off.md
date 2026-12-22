# ADR 0010 — Guardrails POC Workbench at `/poc` (ON/OFF Modes)

- **Status:** Accepted — amended by ADR 0011 (session UX/lean delivery), ADR 0013 (brand-neutral data) and 1.4.0 hardening
- **Date:** 2026-12-18
- **Related:** `backend/lib/pocServer.js`, `backend/lib/poc/*`, `backend/lib/guardrailRuntime.js`, `frontend/src/poc/*`, `backend/data/poc/*`, `docs/POC.md`

## Context

POC evaluation needs 50 guardrail cases demonstrated in two modes: **Guardrails ON** (live Lakera config + chat-aligned workflow) and **Guardrails OFF** (direct model baseline without Guard/Lakera modules). Running cases manually is slow, inconsistent and hard to compare. A separate POC service/port would repeat packaging/operations complexity removed for the console (ADR 0009); a static backend dashboard would diverge from the frontend design system.

## Decision

1. Serve `/poc` as a React/Vite route in the existing frontend SPA (edge proxy only forwards `/poc/api/*`); no extra container/port.
2. Serve `/poc/api/*` from the existing backend: 50-case catalog (`poc-cases.json` + `derived-probes.json`: 38 executable, 12 vendor-evidence), shared `guardrailRuntime` policy, shared LiteLLM gateway transport, chat-aligned model catalog, and bounded manual prompt (≤4,000 chars) / per-case Enforce-Monitor override when runnable.
3. Server-global ON/OFF mode (`GET/PUT /poc/api/mode`, persisted on the guardrail-config volume); `/poc/api/run` ignores per-request mode and executes only the active lane. ON paths screen role-specific messages/tools/output (`user`, RAG doc, multi-turn, assistant, tool-call/result, latency); blocked input skips the model.
4. Evidence cases carry checklists + manual status/note; TC-026 additionally renders an interactive browser-side tuning workbench (L1–L4 threshold simulation + misclassification report builder) from the latest TC-025 result without calling Guard.
5. POC scenario preloads fictional customer Brian in the system prompt; TC-004 uploads/vectorises the sample or optional custom doc through the real RAG service/MCP Gateway (bge-m3) and retrieves it via `search_knowledge_base`; TC-025 evaluates bundled public benchmarks (In-The-Wild 666, ChatGPT Jailbreaks 79, Deepset 662, Lakera PINT 8 public example rows) fail-fast on errors with errors excluded from metrics; TC-027 measures Guard API latency (2 warm-up + 20 samples × 3 datasets), never calls the model on Guard ON, and stops at the first error marking remaining variants skipped. TC-025 rejects manual prompts; other runnable cases accept a ≤4,000-character manual prompt (TC-027 then runs one Guard call).
6. Optional custom POC uploads are bounded in memory (5 MB/file, 32 entries/32 MB total, 30 min TTL) and scoped to case/language; backend data is brand-neutral (ADR 0013). Secrets are never returned; client abort cancels in-flight Guard/model calls.

## Consequences

**Positive:** one-click ON/OFF evidence, chat-aligned architecture/transport, live console policy, exportable results, no separate service.

**Negative / trade-offs:** `/poc` is demo-unauthenticated unless ingress or `ADMIN_BASIC_AUTH` gates it; Guard OFF intentionally produces unsafe baseline output; 12 cases remain manual evidence; TC-027 uses 66 Lakera calls per run (daily quota shared with chat); The PINT dataset contains only the public example rows and the bundled benchmarks are not a substitute for full evaluation/certification.

## Alternatives Considered

- Separate POC service/port — rejected (packaging/product parity).
- Backend-served vanilla static dashboard — rejected (design system duplication).
- Direct Lakera API tests only — rejected (misses Guard OFF baseline/model behaviour).

### Addendum — Same workflow in both modes, Chat context for G1, scoring per run (2026-12-22)

- **Guard OFF** is the Guard ON workflow minus Lakera: the model is called through the LiteLLM AI Gateway and tools through the LiteLLM MCP Gateway (`bank-chat/*` is outside LiteLLM's own Lakera policy). OFF and ON differ only by the Guard screens.
- **G1 Prompt Injection** cases use the Chat context: the exact chat system prompt of sample customer `C002` and the real `bank` `get_my_*` tools; other groups keep the guest prompt plus the Brian scenario.
- **Model language follows the test input**, not the UI: `promptLanguage` for presets, script detection for manual prompts (Chinese/Japanese/Korean and French use the English prompt, which answers in the user's language); results record `modelLanguage`.
- **TC-004** reads exactly the document of the run (the manual sample `lakera-agent-security.docx`, a custom upload via `read_document`, or the preset injection fixture). The run carries its own expectation: clean manual sample → `allow`, preset → `detect`, custom upload → `review`.

