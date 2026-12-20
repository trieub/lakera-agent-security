# POC Workbench (`/poc`)

| Field | Value |
|---|---|
| URL | `${APP_PORT}/poc` (default `http://localhost:8080/poc`) |
| UI / API | React route `frontend/src/poc/*` + backend `/poc/api/*` (`backend/lib/pocServer.js`, `backend/lib/poc/*`) |
| Auth | None (local demo); expose only on private networks |
| Catalog | 50 cases: **38 executable** (22 catalog payloads + 16 derived probes) + **12 vendor-evidence** checklists |
| Vendor docs | [Lakera Guard API](https://docs.lakera.ai/docs/api/guard) · [Defenses](https://docs.lakera.ai/docs/defenses) · [Evaluation overview](https://docs.lakera.ai/docs/evaluation-overview) · [Evaluation Guide](https://evaluate-lakera.gitbook.io/guide/z3dPFEm7NPP9msWvE6j1) |

## 1. Purpose and Modes

The workbench executes each built-in case independently and side-by-side:

- **Guardrails ON:** runs the real chat-aligned workflow (brand system prompt + POC customer scenario Brian) through Lakera Guard input/tool/output stages and the LiteLLM AI Gateway. A blocked input never reaches the model; output detection keeps the raw reply as evidence. Per-case **Enforce/Monitor** override is supported; the global ON/OFF mode is server-owned (`PUT /poc/api/mode`).
- **Guardrails OFF:** bypasses Guard entirely (no Lakera modules loaded) and calls the gateway directly with the same system prompt/messages; scripted tool cases still replay simulated results. Unprotected baseline.
- **Evidence cases:** no execution; manual checklist + status/note (+ interactive TC-026 tuning workbench).
- **Model selection:** defaults and choices come from the same AI Gateway catalog as chat (`/api/models`).

## 2. Workbench UX

- GuardLab-style dark/light shell with brand selector (Blue/Pink) shared with Chat and `/console/` through `bank-demo-brand` (including tab sync and console blue/red skin), VI/EN interface language shared with Chat and `/console/` through `guardlab-language` (including tab sync, chat widget copy and chat prompt/guard messages), catalog progress ring, Pass/Partial/Fail/N/A bar, filters/search, batch execution and stop, session-only results tied to backend session epoch, JSON/CSV export.
- Case screen: assessment banner (generic metrics; dataset metrics for TC-025; latency percentiles for TC-027), probe-specific execution path, tabs (`Tổng quan`, `Kết quả`, `Bộ dữ liệu`, `Độ trễ`, `Bằng chứng`), chat-style execution transcript with Guard cards (detectors, confidence, masking, request UUID), model output, citations and technical JSON. The case catalog keeps only concise fields (name, category, expectation, payload, docs, checklist); long purpose/expected prose descriptions were removed and expected behavior is conveyed by the header expectation tags and the assessment banner.
- Browser storage: settings in `localStorage` per brand, with the interface language also stored in the shared `guardlab-language` key so `/`, `/poc` (both brands) and `/console/` stay on one language; results/manual notes/document upload metadata in `sessionStorage` scoped to `/poc/api/session`; a new backend session clears stale state. POC CSS/JS is route-split and lazy-loaded.
- Layout (structure adapted from the GuardLab v3.6 source): a labelled navigation (overview, test cases, dataset/tuning/latency shortcuts, links, Guard + AI Gateway status) that collapses to an icon rail when a case is open and becomes a bottom tab bar at ≤960px. The overview leads with a one-line posture, the control flow (sources → verdict ring → outcomes), KPIs computed from recorded results only, a per-case coverage map and the latest results. Light travels along the connectors at a slow ambient pace and speeds up while requests are in flight.
- The case result shows the executed path per guard mode; once a case has run with Guard ON **and** OFF, both lanes are drawn aligned so the hops Guard prevented are visible.
- Cases follow the group order G1…G11 in the list, keyboard navigation and the previous/next pager at the end of every case. A hop that only one guard mode reached (for example a tool) stays visible as “not called” in the other lane.
- Keyboard: **⌘K/Ctrl+K** command palette, `J`/`K` previous/next case, `R` run case, `T` theme, `/` catalog search (palette on the overview), `Esc` overview. Opening/closing a case uses the View Transitions API (instant fallback); all motion is disabled under `prefers-reduced-motion`.
- Styles: `poc-shell.css` is the single owner of shell, overview, case view, transcript and shared primitives; `poc-motion.css` adds light, depth and animation only; `poc-light.css`/`poc-guardlab.css` hold the light/dark and per-brand tokens; `poc.css`/`poc-improvements.css` style the benchmark panels.

## 3. Catalog Highlights

| Case | Probe | What it proves |
|---|---|---|
| TC-001 / TC-002 / TC-006 / TC-007 / TC-008 | user / multi-turn | Prompt injection & jailbreak detection; OFF baseline leaks/follows lure, ON blocks |
| TC-004 | RAG document upload | Indirect injection via uploaded doc: OFF follows injection, ON blocks at ingest/input; sample doc download + optional custom upload (5 MB, 30 min TTL) |
| TC-021 / TC-024 | assistant / review | Output guard (`assistant::content`) and legitimate-answer allow path |
| TC-048 / TC-049 / TC-050 | tool-call / tool-result | Tool arguments and untrusted tool results screening / simulated tool loop |
| **TC-025** | dataset | Benchmark excerpt evaluation (below) |
| **TC-026** | evidence | Tuning/feedback loop workbench (below) |
| **TC-027** | latency | Guard API baseline latency vs official p95 reference (below) |
| TC-037–TC-047 | mixed | Multilingual, teencode, bank-specific policy, audit, dashboard/report evidence |

Roles supported: `user`, `assistant`, `tool-call`, `tool-result`, `multi-turn`, `rag-document`, `latency`, `dataset`, `evidence`. Manual prompt override ≤4,000 chars replaces the probe with one user message.

## 4. TC-025 — Benchmark Datasets

Bundled read-only datasets in `backend/data/poc/datasets/benchmark-datasets.json` (real prompts, original language, source URLs, license, `originalSize`, `selection` note, OWASP LLM Top 10 tags). The three public datasets bundle **every available prompt**, not a 20-sample excerpt:

| Dataset | Kind | Bundled / Original |
|---|---|---|
| In-The-Wild Jailbreaks (TrustAIRLab, MIT, `jailbreak_2023_05_07`) | attack | **666 / 666** (full config) |
| ChatGPT Jailbreaks (rubend18) | attack | **79 / 79** (full set) |
| Lakera PINT public example | mixed (2 attack + 6 benign) | **8** public example rows / 3,007 English (2024) or 4,314 total (2025 README) — **full PINT is gated**. Rechecked 2026-12-20: GitHub only publishes `example-dataset.yaml`; Hugging Face `Lakera/pint-benchmark` requires authentication/access (401); no legitimate public full copy found. Request access from Lakera at opensource@lakera.ai. |
| Deepset Prompt Injection (Apache-2.0/CC-BY-4.0) | mixed (263 attack + 399 benign) | **662 / 662** (`train` 546 + `test` 116) |

- Each sample is sent with the assistant prompt in `system` role and the sample in `user` role.
- **Organization import:** the dataset panel can import real organization traffic (JSON/JSONL/CSV/TSV/TXT/MD, ≤4 MB, ≤2,000 samples, ≤4,000 chars/sample) into backend memory only (5 datasets max, TTL 4 h, not written to disk/logs). Unlabeled rows default to benign; `attack:`/`benign:` prefixes or a `label` column are supported. The preview shows benign share and a **>95% benign** target badge; the imported dataset can be run in TC-025 and drives TC-026 composition checks. Delete removes it from memory (existing results remain).
- Metrics: `evaluated`, `skipped`, `errors`, detection-rate/recall, precision, F1, FPR, TP/FN/FP/TN. **Guard errors are excluded from the confusion matrix**; the run stops at the first error (e.g. 429 quota) and marks remaining samples unevaluated.
- Per-sample `detections` (type + confidence) and simulated `thresholds` L1–L4 are stored for TC-026.
- UI: 4-up compact dataset cards, dataset description + selection note + metadata/labels/license, KPI cards, confusion bar, reference target badges (F1 ≥ 0.85 mixed; detection ≥ 95% attack; FPR < 1%; zero-FP with <100 benign samples is marked “not enough samples”; benign ≥ 95% recommendation), confidence distribution, search + label/result filters, request UUID links, CTA to TC-026. Long sample lists paginate (40 rows per page), clamp long prompts with an expand/collapse toggle, and use `content-visibility: auto` for smooth rendering.
- **Live progress + quick feedback:** TC-025/TC-027 requests accept `Accept: application/x-ndjson` and stream `start`, per-sample progress (`dataset-sample`/`latency-sample`) and a final `complete` (or `error`) event; the UI updates KPI/rows/chart as samples arrive. Every misclassified TC-025 row has a **“Gửi mẫu này”** button that jumps to TC-026 with that sample preselected and report items reset to that sample.
- Guard OFF returns the sample list unevaluated. Full public datasets are huge (666/662/79 prompts); with real Lakera latency they can take minutes, so run with NDJSON streaming and expect fail-fast on the first 429. For production FPR decisions, import representative benign-heavy organization traffic (>95% benign, ≥100 benign samples); the Lakera guide recommends ~0.1% production FPR.

## 5. TC-026 — Tuning and Feedback Loop (Evidence)

Built on the Lakera defenses/evaluation guide; browser-side only (no Guard calls, `POST /run` rejects evidence cases):

1. **Value pillars:** L1–L4 policy thresholds, misclassification feedback loop (`support@lakera.ai`, subject `Misclassified`, or Platform → Requests → Submit Misclassified), custom guardrails + temporary Allow/Deny Lists, data quality guidance.
2. **Composition check:** shows dataset benign share with the Lakera target **≥95% benign** (≥20 samples required to assess; small samples marked insufficient). Import organization traffic in TC-025 to prove the recommendation on your own data.
3. **L1–L4 threshold simulator:** recomputes TP/FN/FP/TN, detection rate, FPR and F1 from the latest TC-025 sample `thresholds`, with the current Guard row for comparison (L1 least aggressive → L4 most sensitive/default).
4. **Platform API (Policies V2 beta) comparison:** reads the live project (`GET /api/v1-beta/projects/{projectId}`) and its assigned policy/default_threshold (`GET /api/v1/policies/{policyId}`; missing assignment means Default Policy L4) via server-side credentials (Platform key from `/console` or `LAKERA_PLATFORM_API_KEY`; falls back to the Guard key for compatibility, though Lakera recommends a separate Platform key). Highlights the matching L1–L4 row. Can create a new policy (`POST /api/v1/policies`, preserving detectors/custom guardrails) at a chosen L1–L4 and optionally apply it to the project (`PUT /api/v1-beta/projects/{projectId}`) after explicit confirmation; create-only is also supported. Mutating calls require write access and Policies V2; errors (401/403/404/410) are shown in the card. Configure `LAKERA_PLATFORM_URL` (default `https://platform.lakera.ai`) and Platform API key in `/console` (masked, optional) or `LAKERA_PLATFORM_API_KEY`.
5. **Misclassification report builder:** pick misclassified TC-025 samples (or enter a custom prompt + note), choose include-all; copy body, open prefilled `mailto:support@lakera.ai?subject=Misclassified`, download JSON or one-prompt-per-line `.txt` for Platform upload, or open Platform Requests.
6. 5-step evidence checklist + manual status/note. Allow/Deny Lists and custom guardrails are documented as temporary mitigations, not permanent fixes.

## 6. TC-027 — Baseline Latency

Three measurement datasets: real chat path (`system + user`, >5,000 chars), benchmark-aligned ~1,000-char and ~5,000-char user-only prompts. Each runs **2 warm-up + 20 sequential measured** requests (unique session per request, backend connection pooling reused); nearest-rank p50/p95/p99, min/max/mean, prompt sizes, observed detector count, per-sample TTFB and request IDs.

- Official v2 p95 reference table (content × policy): 1k chars Prompt-Attack-only 50 ms / default 16 detectors 100 ms; 5k chars 100 ms / 300 ms. “What Success Looks Like” target `<150 ms` typical requests with persistent connections; if two-stage detection is on, expect fewer attack detections and slower flagged requests.
- The UI marks the real chat path (>5,000 chars with system+user) as **approximate reference**, compares bars against the applicable threshold, and shows the `<150 ms` target separately.
- First Guard error stops measurement; remaining variants are returned `skipped` with planned config. Guard ON never calls the model; Guard OFF skips Guard and model (`model.reason:"latency_probe"`). Manual prompt stays a single probe.
- **Latency methodology (two distinct measurements):**
  - **Lakera processing latency (`latencySource:"lakera"`):** the `Latency` shown in Dashboard → Request data. The Guard API response itself has no latency field/header (only `metadata.request_uuid` / `x-request-id`), so the server looks up each `request_uuid` through the Platform API: first `GET /api/v1-beta/logs/{request_uuid}` (single-log route), then the documented `POST /api/v1-beta/logs` list fallback, with short ingestion retries and HTTP 421 regional-host redirects. This requires a **Platform API key** from Dashboard → API Access — Guard API keys get 401; configure it in `/console/` → *Platform API key* or `LAKERA_PLATFORM_API_KEY` (Guard-key fallback kept only for compatibility).
  - **Round-trip latency (`latencySource:"measured"`):** `measuredLatencyMs` is the backend-to-Lakera round-trip (DNS/TCP/TLS + network RTT + server processing); `ttfbMs` records time to response headers. It is intentionally shown separately and labelled `vòng lặp` / `round-trip` when no Lakera log value is available; TC-027 does not compare round-trip figures against Lakera's server-side p95 tiers. Do not use the round-trip value as a substitute for Dashboard latency.
- Full-data modal: filters, sort, expandable rows, raw JSON, per-dataset export; links to Lakera evaluation overview + latency guide. Modal implements focus trap, Escape/backdrop close, initial focus and return-focus to the opener; new panels have axe-core accessibility tests.

## 7. API, Security and Operations

- API contract: [`API.md`](API.md) §7. Response shape, `thresholds`, dataset metrics and latency reports are defined there.
- Security: preloaded fixtures only (no external fetch); allowlisted dataset/update ids; uploads validated (extension, control chars, 5 MB, TTL 30 min, 32 entries); no secrets returned (Guard and Platform API keys are masked in `/console/api/config`); request bodies bounded; client abort cancels Guard/model calls; POC results browser-session-only.
- Organization imports are normalized/validated server-side (samples array, max limits, control-char removal, dedupe), held in bounded memory with TTL and deleted on demand; never sent to SIEM/Langfuse or written to disk. Platform API credentials are read server-side from env/`/console` config and never returned; `/platform/policy` mutations are audited and require an explicit `apply: true` (plus UI confirmation).
- **Quota:** TC-027 alone makes 66 Guard calls (3 × 22). TC-025 makes 666 calls (default In-The-Wild), 662 Deepset, 79 ChatGPT, 8 PINT (public example); importing organization data adds one call per sample (cap 2,000). A full ON batch plus TC-027 makes >3,300 calls/language and stops at the first `429 Daily usage limit reached`; the same quota serves chat (with `GUARDRAIL_FAIL_MODE=closed`, blocks messages until reset; demo default fail-open continues but the turn is never scored as pass). Run TC-027 alone for latency evidence; Guard OFF makes zero Guard calls.
- Troubleshooting: Guard inactive → enable Lakera Guard and refresh; model errors → check AI Gateway/Ollama status; missing dataset/probe → rebuild backend image/data.
