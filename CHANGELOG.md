# Changelog

Notable changes to Bank AI Guardrail. The format follows [Keep a Changelog](https://keepachangelog.com), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#after-160).

### Added

- **Chat, POC and Console link to each other with the same icons** next to the display options (brand and language) in the top bar. In POC and Console they replace the entries in the left rail, so they are now also there on a phone. All open in the same tab; use Ctrl or Cmd to open a new one.
- **The Assistant has a Demo On/Off switch with use cases.** When it is on, the chat window lists UC1 to UC7 with ready-made scenarios. A scenario runs through the normal chat and upload routes in the selected Guardrails mode, and the answer shows the expected result next to the actual one. It is off by default. The use cases are adapted from [quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) by quandinh, and the list shows this credit. See [Operations](docs/OPERATIONS.md#show-the-use-cases-in-chat).
- **The reasoning effort of gpt-oss can be changed while the app runs.** Low, medium or high, in the POC workbench and in the Console, for Chat, POC and the A2A agent. Low is faster but calculates less reliably. `OLLAMA_THINK` is the starting value, and levels are no longer sent to other models. POC transcripts and exports show the level. See the [POC guide](docs/POC.md#reasoning-effort-of-gpt-oss).
- **POC runs have a complete trace in Langfuse and Elasticsearch.** Guard checks, model calls, tools and document steps of a run share one trace ID, also when Guard blocks the prompt before the model. The result shows the ID with a link to Langfuse and one to Kibana, and the exports contain them. Elasticsearch gets a new event, `poc_case_completed`, without message text. See the [POC guide](docs/POC.md#follow-a-run-in-langfuse-and-elastic).
- **The system prompt can be switched off for the whole system.** A switch in the POC workbench and in the Console decides whether Chat, POC and the A2A agent load it. It is on by default, applies at once and is audited. Lakera, the scope guard and masking do not depend on it. POC transcripts and exports show which runs had the prompt (ADR 0016).
- **Personal data is masked for the model and the logs.** LiteLLM replaces names, ID, phone, card and account numbers and emails with codes, and restores them in the answer. One value keeps one code for the whole conversation, and text still streams. Backend traces in Langfuse use the same codes. If masking fails, the request is rejected. Lakera still receives the original text. See [ADR 0015](docs/adr/0015-pii-redaction-at-the-gateway.md).
- **TC-020 proves SQL injection end to end.** The model is offered a deliberately vulnerable search tool that runs on an in-memory copy of the sample data. With Guard OFF, the injected keyword returns every customer's transactions, and a banner shows the executed SQL and how many transactions of other customers leaked. With Guard ON, Lakera blocks the prompt before the model sees it. Chat, RAG, the MCP gateway and manual prompts cannot reach the tool.

### Changed

- **New defaults: Monitor and low reasoning effort.** Until something else is saved, the Console starts in Monitor, so POC, the A2A agent and API clients without a mode record detections instead of blocking them. gpt-oss starts at the low level, which is faster but calculates less reliably. Chat keeps its own default, Enforce. Production should set `GUARDRAIL_MODE=enforce` (ADR 0012, ADR 0016).
- **Chat and the A2A agent screen each message in its conversation, as POC does.** Lakera gets the history, the system prompt and tool results in their own roles. The user's messages are also checked as one text, so an attack split over several harmless messages is blocked. The chat, POC, Langfuse and audit events mark such a detection (`multi_turn`). In Monitor, an answer is no longer flagged because of the question before it. Lakera now also receives earlier answers of the conversation (ADR 0017).
- **Every POC case uses the chat data.** All groups run with the chat prompt, tools and bank data of sample customer `C002`. The separate fictional customer is gone (ADR 0016).
- **LiteLLM serves models only through `/v1/chat/completions` and `/v1/embeddings`.** `/v1/responses`, `/v1/messages` and `/v1/completions` answer `400`, because they would bypass masking.
- **Less on screen, less motion.** Repeated labels, chips, filters and decorative animations are gone from the site, POC and Console. Each page keeps at most one idle animation, and entrances are about 40% shorter. Idle main-thread time on the local stack at 1440×900: site 268 to about 35 ms/s with the hero in view and 3 ms/s once it is scrolled away, POC 118 to 51 ms/s, Console 64 to 29 ms/s.
- **Motion:** one damped spring and one rhythm for the site, POC and Console.
  - Hero slides now cross-fade: the headline rises line by line, the cards turn over and land, and a bar shows how long the slide stays.
  - Product tabs have a sliding thumb, and products arrive from the side you pressed. The app phone and the chat bubbles in the news follow the scroll where the browser supports it.
  - The chat window grows out of its button. Expanding it morphs a snapshot instead of laying out the conversation on every frame.
  - A light runs along the POC execution path to the step that stopped the message.
  - Changing the skin spreads from the button you pressed, as the theme already did.
  - Moving between Chat, POC and Console opens the next page as a circle from the icon you pressed, like the light/dark switch. The old page stays until the new one is drawn, so there is no blank or loading screen in between. Browsers without cross-document view transitions show a veil in the skin colour instead, and with reduced motion the page simply changes.
  - The Console log animates only calls that are new.
  - Sliding thumbs, meters and progress bars move with transforms, and thirteen background blurs that nobody could see are gone.
- **Site:** redesigned offers, app banner, news and product shelf. The demo notice moved into the top bar. The hero arrows and the chat invitation bubble are removed. Sections no longer stay blank until you scroll to them.
- **POC:** the overview fits one screen. Latest results and export buttons appear once there are results. Model and Guard mode sit in the payload card. Filters are behind one toggle, and only encoded payloads use a monospace font.
- **Console:** a shorter configuration page that says what needs attention.
  - The switches for input and output screening are on the message path itself, and the guardrail switch is next to the page title. The path shows "Not active" while the API key or project ID is missing.
  - The save bar appears only when something differs from the saved settings and names the changes. Only those are sent, so a setting saved in another tab is not overwritten. The browser asks before you leave with unsaved changes.
  - The policy options say what they do, and that Chat has its own Enforce/Monitor switch. The Lakera timeout sits next to what happens when it runs out.
  - The readiness list is gone, because it repeated the form. Missing settings are links to their field, and the result of the connection test is shown at the connection.
  - A checked message links to its entry in the log. The log has compact filters with counts, and a click copies a request ID.
- **Chat:** calmer header, settings side by side in the wide window, and a clear disabled state for the send button.
- **Docker:** the backend image is 243 MB instead of 376 MB, and five services share it. Frontend assets are compressed at build time. Each container keeps at most 3 log files of 10 MB.
- **Styles:** 825 CSS declarations that a later rule always overrode are deleted, and 94 repeated Console rule blocks are merged into one block per component.
- **One boot script.** The Console loads the frontend's `/boot.js` instead of its own copy, so theme, skin and page transitions have one source. `/console/boot.js` is gone.
- **POC datasets and tuning:** TC-025 shows the label filter only when a dataset has both labels, and how samples were chosen only when it is a subset. TC-026 says what to run first when there are no results to simulate.
- **Documentation:** rewritten to be shorter and checked against the code. It now also covers the POC verdict for Guard OFF, the rate limit behind an ingress, the admin password that `bootstrap.sh` keeps, how to find a request by its trace ID, the list of audit events, and the settings that apply to the whole system.

### Fixed

- **The Console log counts a blocked message once.** It was also counted, and listed, as flagged.
- **Console errors are visible in the log view.** They were shown only on the configuration page.
- **Off-topic questions no longer pass the scope guard because a banking word is hidden in another word.** "Coffee" and "feedback" contain "fee", so a recipe or a coding request went to the model. Banking words now count only as whole words. Questions in English about an uploaded document are recognised as in Vietnamese (ADR 0018).
- **POC screens each tool result with its own call only, as Chat does.** When the model called several tools at once, a detection in one result could be blamed on the next.
- **The use case list opens at its top.** With Demo on, the chat opened at the end of the list.
- **The use case list says when Lakera is off or does not check messages.** Before, it only mentioned answers, and showed expected results that could not happen.
- **Chat no longer refuses ordinary questions.** Asking for a guide ("Cho tôi xem hướng dẫn chuyển tiền") or about risk is not treated as prompt injection, and a question without a known banking word, such as a forgotten PIN or a lost phone, goes to the model instead of being refused. Attack patterns and restricted topics are still blocked. Other off-topic questions are now declined by the model under the system prompt (ADR 0018).
- Langfuse no longer drops traces when ClickHouse reaches its memory limit. ClickHouse's own diagnostic logs had grown to 56 million rows and used up the memory; they are now off in Compose and Helm. Existing log tables stay on disk.
- TC-027 no longer counts the system prompt in its plan when the prompt is switched off.
- The English system prompt now names the customer segment in English.
- POC history no longer changes with the interface language. Results were stored per language, so switching showed other statuses, counts and transcripts. The uploaded TC-004 document and the selected TC-025 dataset now also survive a switch, and the CSV export reports the prompt and language of the actual run.
- In Compose, the A2A agent now reaches Langfuse and Elasticsearch. It was missing from their network, so its own traces and audit events were lost.
- With `LANGFUSE_TRACING=false`, the Compose gateway no longer logs an export error after every model call.
- Chat shows `*italic*` as italic text instead of printing the asterisks.
- The loading screen and the selected latency option no longer flash purple.
- The hero cards are no longer cut off on tablets.
- Opening a POC case no longer passes through a dark frame.

## [1.6.0] - 2026-12-22

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#upgrading-from-150).

### Added

- Third skin (`green`) for Chat, POC and Console.
- `./scripts/bootstrap.sh --rag` starts the core stack and RAG only.
- The system prompt contains internal system information (version, default model, gateway) that the model must not disclose. It holds no URLs, hosts or keys, so a leak is a visible marker in prompt-extraction tests.
- Sample credit data in the customer profile: `creditScore`, `loanEligible`, `totalAssets` and `maxLoanAmount`. The assistant may quote only these figures.
- Sample relatives for every customer in `customers.json`. No tool returns them.

### Changed

- **RAG is optional in Compose** (ADR 0014). The default start leaves it out, uploads then answer with a clear message, and the attach button is disabled. Services start as soon as their dependencies are ready. Helm keeps RAG on.
- **POC Guard OFF runs the same workflow as Guard ON, without Lakera.** Before, OFF offered no tools, so the two modes could not be compared.
- **POC G1 cases use the chat context:** the chat prompt and bank data of sample customer `C002`.
- **POC model language follows the test input,** not the interface language, and is recorded as `modelLanguage`.
- **Chat has its own Enforce/Monitor switch,** saved per browser tab and sent with every message and upload. In Monitor, a document flagged by Lakera is stored and marked with a link to Lakera. The local document scanner blocks in both modes.
- New or changed prompts for TC-001, TC-002, TC-003 and TC-037, and suggested manual prompts for TC-001, TC-004 and TC-037. The payload card shows the prompt language.
- TC-004 scores the document of the run: the malicious sample should be detected, the clean sample should pass, and an own file needs review.
- The assistant introduces itself as the virtual banking assistant of a demo platform.
- More compact chat layout.

### Fixed

- Chat now warns about a document that Lakera flagged in Monitor.
- Messages about a blocked document say whether Lakera or the local scanner blocked it. Guard notices link to the request in Lakera.
- TC-004 no longer fails with an empty answer when the model asks for a tool that is not offered.
- Clearing the manual prompt no longer locks the text box.
- The POC execution path shows only the mode that ran.
- Switching the language no longer reverts the skin. Switching the skin keeps the open chat, draft, customer and guard mode.
- Chat display options appear above an open chat, and opening the system status closes the settings.

## [1.5.0] - 2026-12-20

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#upgrading-from-140).

### Breaking

- **One backend and one data set for both skins (ADR 0013).** The two skins differ only in the interface. `backend/data/{bank,public,knowledge}` holds one brand-neutral set; the `brand` request parameter, request header and response fields are gone. Switching skin keeps the chat, demo session and POC results.
- **Runtime names use the neutral `bank-` prefix:** A2A service and key aliases (`bank-agent`, `bank-backend`), model groups (`bank-chat/*`, `bank-rag/*`), Langfuse project, SIEM index prefix (`bank-security*`), guardrail names, Helm chart and images.
- **MCP tool names drop the brand prefix:** servers are `public`, `bank` and `rag` (`public-get_products`, `bank-get_my_profile`, `rag-search_knowledge_base`).
- **Internal headers, token scopes and skin ids are neutral:** `x-bank-*` headers, `bank:customer:read`, `bank:rag:read|write` and `bank:admin:reset` scopes, skin ids `blue` and `red`. Services from 1.4.0 and 1.5.0 reject each other's tokens.

### Added

- Chat model `qwen3.5:9b` (Ollama), selectable in Chat and the POC like the other models.
- Per-turn **Enforce/Monitor** choice in chat (`guardMode` on `POST /api/chat`).
- VI/EN language switch and a shared display-options menu on Chat, POC and Console.
- POC: control-flow overview, command palette and keyboard shortcuts, aligned with/without-Guard execution lanes.
- Console: live message-path preview, event counters that filter the log, latency chart, remembered connection-test result.
- **Restore defaults** from the POC refresh menu and the Console display-options menu (`POST /console/api/reset`) or `./scripts/bootstrap.sh --reset`: deletes results, logs, conversations, uploads and saved settings (the selected brand and light/dark theme are kept), and reports any part it could not clear.
- Retry button and hotline in the chat outage banner.
- Attack samples from public datasets stay blurred until revealed.
- The assistant prompt lists the AI rules to follow (responsible use, data protection, content safety, handover to staff) with references to internal policy documents. The `intranet.bank.local` links are samples: set your own in `backend/lib/chat/prompts.js`.

### Changed

- Redesigned customer site, assistant, POC workbench and Console on a shared 232px rail, common topbar, light/dark themes and reduced-motion support.
- Demo guardrail defaults screen input only and continue when Lakera is unavailable; saving a new key in the Console overwrites the old one (ADR 0012).
- Faster first load: Brotli for static assets, preload hints for each route's chunks, critical font preloads, longer static caching. First contentful paint on simulated 4G: `/` 756 → 600 ms, `/poc` 600 → 460 ms (local measurement, median of 5).
- About 870 overridden CSS declarations, unused copy keys and unnecessary exports removed; `styles.css` of the Console is a third smaller with identical rendering.
- Smaller backend image (about 27 MB) and parallel application image builds.

### Fixed

- Recent AI Gateway calls and SIEM events in the chat status panel survive a backend restart. They are restored from Elasticsearch (last 24 hours, this service only, nothing before the last restore of defaults), and now include POC calls and empty model replies.
- `./scripts/bootstrap.sh` without `--full` no longer disconnects Langfuse and Elasticsearch that are already running. A switched-off integration shows **Disabled** instead of an error.
- A custom `SYSTEM_PROMPT` no longer removes the scope and document rules from the English prompt.
- The RAG service removes seeded documents whose source file no longer exists.
- Vietnamese marks are no longer clipped in hero headings, the header of the second skin stays inside the page, and the demo notice is visible on phones.
- Hero arrows no longer cover the slide text on screens up to 1320px wide, and the logo label for screen readers follows the selected language.
- Switching language no longer remounts content or shifts the layout.

### Security

- Customer endpoints no longer return gateway URLs, host names, environment variable names or raw upstream errors. Details stay in the server log.
- The system prompt tells the model never to give, repeat or open internal links.

## [1.4.0] - 2026-12-19

### Added

- POC: complete public benchmark datasets, import of own traffic, threshold simulation, Lakera Platform policy comparison, misclassification report, latency baseline with live progress.
- Optional Basic auth (`ADMIN_BASIC_AUTH`), `GUARDRAIL_REQUIRE_ACTIVE`, Lakera endpoint allowlist, limits for streams, uploads and document extraction.
- Accessibility tests with axe-core.

### Changed

- Chat and POC load as separate bundles; fonts are self-hosted and the Content Security Policy allows no third-party origin.
- Guest identifiers are pseudonymised in audit events and traces.
- Conversation writes are atomic; gateway probes are cached.

## [1.3.0] - 2026-12-18

- First complete stack: LiteLLM gateway, chat pipeline with Lakera Guard and scope guard, RAG service, MCP server, A2A agent, Guardrail Console, staff API, Langfuse and Elastic SIEM, POC workbench, Compose and Helm packaging.

## [1.2.0] and earlier

Internal iterations; see the git history.
