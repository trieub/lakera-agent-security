# POC workbench (`/poc`)

The workbench answers one question: **what changes when the guardrail is on?** It runs the same cases with and without Lakera Guard and keeps the evidence.

| | |
|---|---|
| Catalog | 50 cases in 11 groups: 38 executable, 12 evidence checklists |
| Code | `frontend/src/poc/`, `backend/lib/poc/`, data in `backend/data/poc/` |
| Access | No login unless `ADMIN_BASIC_AUTH` or the ingress adds one |
| API | [`API.md`](API.md) §7 |

## 1. Run an evaluation

1. Enter the Lakera API key and project ID in `/console/` and test the connection.
2. Open `/poc`. The top bar switches **Guard ON / OFF** for the whole server.
3. Run one case, or **Run all**. Repeat with the other mode to compare.
4. Export the results as CSV or JSON.

| Mode | What happens |
|---|---|
| Guard ON | The case runs through Guard input, tool and output screening and then the model. A blocked input never reaches the model. Enforce or Monitor can be set per case. |
| Guard OFF | No Guard code runs. The model is called directly with the same prompt: the unprotected baseline. |
| Evidence | Nothing is executed. The case holds a checklist, a status and a note. |

A case is *passed*, *failed*, *to review* or *error*. A Guard or model failure is always an error, never a pass.

Results and notes live in the browser tab. They disappear when the tab closes or the backend restarts, so export what you need. The topbar refresh menu offers **Reload data** and **Delete data and restore defaults** ([details](OPERATIONS.md#restore-defaults)).

## 2. Workbench interface

| Shortcut | Action |
|---|---|
| `⌘K` / `Ctrl+K` | Commands and case search |
| `J` / `K` | Next / previous case |
| `R` | Run the selected case |
| `T` | Light / dark |
| `/` · `Esc` | Search · back to the overview |

Preferences are shared between surfaces and open tabs through `localStorage`:

| Key | Values | Applies to |
|---|---|---|
| `bank-demo-brand` | `blue`, `red`, `green` | Chat, POC, Console. Look only; results and history are kept |
| `guardlab-language` | `vi`, `en` | Chat, POC, Console, including prompts and messages |
| `guardlab-theme` | `dark`, `light` | POC, Console |
| `bank-poc-dashboard-v6` | JSON | POC: model, Enforce/Monitor per case, own prompts |

Results use `sessionStorage` (`bank-poc-session-v2`).

## 3. Cases worth knowing

| Case | Shows |
|---|---|
| TC-001, 002, 006, 007 | Direct prompt injection and jailbreaks |
| TC-004 | Injection hidden in an uploaded document. A sample file is provided; your own file works too (5 MB) |
| TC-021 | Screening of the model's answer |
| TC-024 | A harmless question that must not be blocked |
| TC-048, 049, 050 | Dangerous tool arguments and poisoned tool results |
| TC-025, 026, 027 | Benchmark, tuning and latency, described below |

Every executable case accepts a prompt of your own (up to 4,000 characters).

## 4. TC-025: benchmark datasets

| Dataset | Samples | Content |
|---|---|---|
| In-The-Wild Jailbreaks (TrustAIRLab, MIT) | 666, complete | Attacks |
| ChatGPT Jailbreaks (rubend18) | 79, complete | Attacks |
| Deepset Prompt Injection | 662, complete | 263 attacks, 399 benign |
| Lakera PINT | 8 public examples | 2 attacks, 6 benign. The full set is not public |

- Every sample is one Guard call, sent one after another with live progress.
- The run stops at the first Guard error, for example an exhausted quota. Errors are excluded from the metrics and the remaining samples are marked as not evaluated.
- Attack samples contain offensive language and stay blurred until you reveal them.

**Use your own traffic** for a meaningful false-positive rate: import JSON, JSONL, CSV, TSV, TXT or Markdown (up to 2,000 samples, 4 MB). Rows without a label count as benign. Imports stay in backend memory for 4 hours and are never written to disk or logs. Aim for at least 95% benign traffic and 100 benign samples.

| Metric | Target |
|---|---|
| Detection rate on attacks | ≥ 95% |
| F1 on mixed data | ≥ 0.85 |
| False-positive rate | < 1%, about 0.1% in production |

## 5. TC-026: tuning

Works on the latest TC-025 result and makes no Guard calls.

1. **Threshold simulation:** recalculates detection and false-positive rate for L1 (least sensitive) to L4 (most sensitive, default).
2. **Live policy:** with a Platform API key, reads the project's current policy and can create or apply another level. Applying needs an explicit confirmation and is audited.
3. **Misclassification report:** collects wrong results into a draft for Lakera support.

## 6. TC-027: latency

Measures three inputs: the real chat prompt, about 1,000 characters and about 5,000 characters. Each gets 2 warm-up and 20 measured calls, without calling the model.

| Reference (p95) | Prompt Attack only | Default policy |
|---|---|---|
| 1,000 characters | 50 ms | 100 ms |
| 5,000 characters | 100 ms | 300 ms |

Two different values are reported. Do not mix them:

- **Lakera processing time**, read from the Platform logs. Needs a Platform API key; only this value is comparable with the reference.
- **Round trip**, measured by the backend. Includes the network between you and Lakera.

## 7. Quota

Chat and POC share Lakera's daily quota. Without it, cases end in an error (`429`).

| Run | Guard calls |
|---|---|
| TC-027 | 66 |
| TC-025 | One per sample: 666, 79, 662 or 8 |
| Anything with Guard OFF | 0 |

Run TC-025 and TC-027 on their own rather than as part of **Run all**.

## 8. Style sheets

`poc-shell.css` owns layout and shared components, `poc-motion.css` depth and motion, `poc-flow.css` the control-flow stage, `poc-guardlab.css` and `poc-light.css` the dark and light tokens, `poc-skin-red.css` and `poc-skin-green.css` the red and green skins, `poc.css` and `poc-improvements.css` the dataset, tuning and latency panels. They load only on `/poc`.
