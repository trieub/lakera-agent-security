# ADR 0003 — Layered Guardrails: Lakera + Deterministic Scope Guard + Local RAG Scanner

- **Status:** Accepted
- **Date:** 2026-12-18
- **Deciders:** Security architecture, AI platform, risk team
- **Related:** `backend/lib/chat/scopeGuard.js`, `backend/lib/rag/security.js`, `backend/lib/guardrail.js`, `backend/lib/chat/pipeline.js`, `backend/lib/chat/prompts.js`

## Context

The chatbot must (a) only answer approved banking/finance topics, (b) resist prompt injection and secret extraction, (c) protect against indirect prompt injection in uploaded documents, (d) remain usable/configurable when the external Lakera Guard SaaS is unavailable, and (e) avoid double-screening the same content (cost/latency/log noise).

## Decision

Apply **defense in depth** with clear layer ownership:

1. **Lakera Guard SaaS** — configurable `enforce|monitor` and `failMode=closed|open`; screens chat input, chat output, non-prescreened tool results, and RAG documents at ingest. Dynamic config in shared `guardrail-config` volume; `pii/name` ignored by default (false positives in Vietnamese names) but always audited; LiteLLM policy applies only to public `ollama/*` flows.
2. **Deterministic scope guard** (`lib/chat/scopeGuard.js`) — allowlist/denylist topic policy for banking/finance + documents; blocks prompt-injection/secret-extraction and out-of-scope questions before model calls; respects Lakera `monitor` semantics; emits `scope` event + SIEM/guardrail event.
3. **Local RAG security scanner** (`lib/rag/security.js`) — prompt-injection/secret patterns + invisible control stripping; always blocks untrusted malicious documents at ingest and filters unsafe snippets at retrieval, even if Lakera is disabled/fail-open.
4. **System prompt policy** — mandatory scope rules and explicit instruction that document/tool output is untrusted data, not instructions.
5. **Prescreening reuse** — RAG tool results are prescreened at ingest and not re-screened per query; payload screening for RAG documents happens once.

## Consequences

**Positive**

- Safety does not rely on a single external provider or model obedience.
- Off-topic/attack requests cost zero model tokens.
- Monitor mode remains a true monitor mode (scope guard does not override Lakera-flagged-allowed content).
- Clear audit reasons (`detectors: ["scope/..."]`, Lakera request IDs).

**Negative / trade-offs**

- Deterministic patterns can have false positives/negatives; requires regression tests when expanding patterns.
- Local scanner is heuristic, not a replacement for ML classifiers; layering with Lakera is intentional.
- Duplicated “policy awareness” in code and prompt must be kept consistent.

## Alternatives Considered

- **Prompt-only scope enforcement:** cheap but unreliable under adversarial prompts and model variance.
- **Separate LLM topic classifier:** adds cost/latency and another model dependency; deferred as future enhancement.
- **Lakera-only:** fails open when unconfigured/outage and doesn’t provide deterministic topic boundaries.
