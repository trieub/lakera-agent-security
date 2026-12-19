# Changelog

All notable changes to Blue AI Guardrail. Format based on Keep a Changelog; versions follow SemVer.

## [1.4.0] - 2026-12-19

### Added

- **POC Workbench value overhaul (TC-025/026/027):** TC-025 uses curated public benchmark excerpts (In-The-Wild 20/666, ChatGPT 20/79, Lakera PINT public example 8/3,007, Deepset 20/546) with source/original-size/selection metadata; metrics exclude Guard errors (`evaluated/skipped/errors`, `recall`), fail fast on 429/quota, expose per-sample confidence + simulated L1–L4 thresholds, and render KPI cards, confusion matrix, reference target badges, confidence distribution, filters, request links and a CTA to TC-026. TC-026 is an interactive evidence workbench: value pillars, local L1–L4 threshold simulator from the TC-025 result, misclassification report builder (copy, `mailto:support@lakera.ai?subject=Misclassified`, JSON, one-prompt-per-line TXT, Platform Requests link), expanded checklist. TC-027 fixes Guard OFF (no Guard/model calls), fail-fast skipped variants, exact vs approximate reference comparison, separate `<150 ms` target, applicable-threshold chart colors, KPI denominator on early stop, error/skipped states, method notes and accessible full-data modal.
- **Production hardening:** optional HTTP Basic auth (`ADMIN_BASIC_AUTH`) for `/console` and `/poc` at the edge; production Lakera base-URL allowlist (`*.api.lakera.ai`/`LAKERA_ALLOWED_HOSTS`, HTTPS, no redirects, no stored-key reuse on endpoint override); guest capabilities pseudonymized in audit/Langfuse/SIEM; opt-in `GUARDRAIL_REQUIRE_ACTIVE`; gateway JSON body timeouts; streaming idle timeout/byte/content/tool-call caps; RAG extraction char budget/abort/safe HTML entities/PDF import retry; RAG scope filter before top-K; RAG upload/delete timeouts; bounded POC upload total bytes; Helm setup RBAC includes `rag-service`; agent conversation PVC/mount and `RAG_MAX_UPLOAD_BYTES` parity; edge gzip for JSON, COOP/CORP, preserved `X-Forwarded-Proto`, 300 s request timeout; self-hosted Be Vietnam Pro fonts, favicon, tightened CSP (no external font hosts).
- **Frontend architecture/UX:** route-level code splitting (chat site vs `/poc` bundle/CSS isolated), lazy POC tabs, error boundaries for chunk/render failures, stored-session validation, true hidden-state for closed chat (visibility/tab order) and mobile height fix, retry targets the failed message, throttled Markdown stream flush, send readiness gating, a11y improvements (carousel pause/reduced-motion/hidden slides, nav/tab semantics, modal focus trap/restore), POC shortcut guards while modal open, debounced settings persistence, POC doc-upload metadata persisted in session epoch, latency chart label thinning and 960px responsive breakpoint.
- **Backend performance/quality:** singleflight TTL gateway probe cache shared by `/api/models` and POC catalog, single conversation read per chat turn, atomic temp filenames with random suffix, single-syscall conversation reads, safe JSON/streaming error paths.
- **Release/docs:** proprietary `LICENSE`, version 1.4.0 alignment, concise rewritten README/architecture/API/POC/security/deployment/operations/coding standards/contributing/contract docs, fixed docs drift (counts, nginx references, env parity, Helm resource names, console views, Mermaid diagram), `.env.example` synced with Compose/Helm, added regression tests for auth gzip/CSP, URL allowlist/key isolation, stream limits, extraction limits, scope guard English/bypasses and storage persistence.

## [1.3.0] - 2026-12-18

### Added

- Initial guarded banking assistant stack: LiteLLM AI/Agent/MCP Gateway, backend chat pipeline with Lakera Guard + deterministic scope guard, isolated RAG service (PDF/DOCX/text extraction, bge-m3 embeddings, MCP tools, conversation-scoped documents), A2A `bank-agent`, internal MCP server (public + scoped bank tools), embedded Guardrail Console, Staff API, Langfuse + Elastic SIEM observability, React chat site + `/poc` GuardLab-style workbench (50 cases: 38 executable, 12 vendor evidence; Guard ON/OFF, TC-025 datasets, TC-027 latency), Docker Compose + Helm chart, bootstrap/setup/verify scripts and backend/frontend test suites.

## [1.2.0] and earlier

- Internal iterations (gateway consolidation, console embed, POC session UX, multi-brand Blue/Pink skins); see git history.
