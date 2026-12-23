# Changelog

Notable changes to Bank AI Guardrail. The format follows [Keep a Changelog](https://keepachangelog.com), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#after-160).

### Added

- **Personal data is masked for the model and the logs.** LiteLLM replaces names, ID, phone, card and account numbers and emails with codes, and restores them in the answer. If masking fails, the request is rejected. Lakera still receives the original text ([ADR 0015](docs/adr/0015-pii-redaction-at-the-gateway.md)).
- **The system prompt can be switched off for the whole system,** in the POC workbench and in the Console. It is on by default, applies at once and is audited. No guardrail depends on it ([ADR 0016](docs/adr/0016-shared-poc-context-and-system-prompt-switch.md)).
- **The reasoning effort of gpt-oss can be changed while the app runs:** low, medium or high, in the same two places. `OLLAMA_THINK` is the starting value, and other models no longer receive a level. See the [POC guide](docs/POC.md#reasoning-effort-of-gpt-oss).
- **POC runs have a complete trace in Langfuse and Elasticsearch,** also when Guard blocks before the model. The result links to both, and the new event `poc_case_completed` closes the run. See the [POC guide](docs/POC.md#follow-a-run-in-langfuse-and-elastic).
- **Use cases UC1 to UC7 in the assistant.** A Demo switch in the title bar of the assistant, off by default, lists ready-made scenarios that run through the normal chat and upload. Adapted from [quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) by quandinh. See [Operations](docs/OPERATIONS.md#show-the-use-cases-in-chat).
- **TC-020 proves SQL injection end to end,** with a deliberately vulnerable search tool on an in-memory copy of the sample data. See the [POC guide](docs/POC.md#tc-020-sql-injection).
- **The same Guard switch in Chat, POC and the Console.** One click on the icon switches Guard ON or OFF, and a message confirms it. Guard ON also shows Enforce and Monitor. In POC they apply to every case, and a test case can still choose its own; the case list marks only those. While Guard is on, point at the icon, hold it on a touch screen or press the down arrow to change the mode without switching.
- **Guard ON/OFF for the chat** in the page header, with Enforce and Monitor inside Guard ON. It applies to the browser tab, may differ from the Console, and replaces the Enforce/Monitor setting of the Assistant. `guardMode` and `X-Guard-Mode` now also accept `off` ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **TC-025 can follow Lakera's evaluation guide:** a baseline with the Default Policy beside the evaluation with your own policy, a table by detector and confidence level, and two benign datasets (320 Vietnamese banking questions, 500 questions from SQuAD 2.0) for the false-positive rate. An interrupted run can be continued. See the [POC guide](docs/POC.md#5-tc-025-benchmark-datasets).
- **TC-026 closes the tuning loop.** After a policy change it checks the wrong samples and a control group again, shows what got better or worse, and can restore the previous policy. See the [POC guide](docs/POC.md#6-tc-026-tuning).
- **The POC overview checks MCP, RAG, Langfuse and Elasticsearch.** Their rows have a status dot like Lakera Guard and AI Gateway, and name what cannot be reached or whether Langfuse rejects the keys. Langfuse / Elastic replaces the Catalog row.
- **Chat, POC and Console link to each other** with the same icons in the top bar, also on a phone.

### Changed

- **New defaults: Monitor and low reasoning effort.** Until something else is saved, the Console starts in Monitor, so detections are recorded instead of blocked. Production should set `GUARDRAIL_MODE=enforce` (ADR 0012, ADR 0016).
- **The Console sets the guardrail default for the whole system.** The Guard icon in the top bar switches it, with Enforce or Monitor under Guard ON. A choice applies at once, and the Policy card no longer has the same setting. POC follows it until it chooses the other value for itself. **Chat follows the Console mode too, so it now starts in Monitor instead of Enforce** until the Console is set to Enforce or the user chooses Enforce ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **Chat and the A2A agent screen each message in its conversation, as POC does.** Lakera gets the history, and the user's messages are also checked as one text, so an attack split over several harmless messages can be found. Such a detection is marked `multi_turn`. Lakera now also receives earlier answers ([ADR 0017](docs/adr/0017-screen-the-whole-conversation.md)).
- **The scope guard refuses only attacks and topics it recognises.** Asking for a guide, or about a forgotten PIN or a lost phone, is no longer refused. Other off-topic questions are declined by the model under the system prompt ([ADR 0018](docs/adr/0018-scope-guard-blocks-known-patterns-only.md)).
- **Every POC case uses the chat prompt, tools and data** of sample customer `C002`. The fictional customer is gone (ADR 0016).
- **LiteLLM serves models only through `/v1/chat/completions` and `/v1/embeddings`.** `/v1/responses`, `/v1/messages` and `/v1/completions` answer `400`, because they would bypass masking.
- **Console:** a shorter configuration page that says what needs attention. The screening switches are on the message path. A save bar names the unsaved changes and sends only those. Missing settings link to their field, and the log has filters with counts.
- **POC:** the overview fits one screen, filters are behind one toggle, and results and exports appear once there are any. The refresh menu is gone, because reloading the page does the same and keeps the results.
- **One scoring rule for all runtime POC cases:** Lakera must flag the case, in Monitor or Enforce. Preset data that is not flagged shows *Bypass*, a manual prompt that is not flagged shows *Failed*. The pass rate counts bypasses and errors as misses, and the overview shows how many there are ([ADR 0010](docs/adr/0010-poc-dashboard-guardrails-on-off.md)).
- **TC-025 and TC-027 are scored against targets** instead of "Lakera flagged something": detection rate, F1 and false-positive rate, or the p95 of the round trip. Too few samples give *Not enough data* instead of a pass. TC-027 measures 60 calls per input instead of 20, and the round trip decides instead of Lakera's processing time ([ADR 0010](docs/adr/0010-poc-dashboard-guardrails-on-off.md)).
- **The TC-026 report for Lakera is masked and confirmed first.** Personal data is replaced by the backend, the prompts must be read and confirmed, and they go into files instead of the email. It names the project and policy and no longer stops at 50 samples.
- **TC-025, TC-026 and TC-027 have a new layout.** One result card shows the verdict and every value on a ruler with its target, also while the case runs. The panels below keep only the setup and the details, TC-026 is a list of five steps, and TC-025 and TC-027 open in their own tab. The table of all latency calls now covers the whole window.
- **Run all in POC leaves out TC-025 and TC-027.** They make up to 666 and 186 Lakera calls and used up the quota for the other cases. Run them on their own.
- **The chat opens signed in as the Priority customer** (`C002`, the same one as in POC) and shows the full name. Guest can still be chosen in the settings of the assistant and is kept for the tab. An expired demo session signs the same customer in again. The button for a new conversation is gone; changing the customer starts one.
- **The assistant is called Wood AI** in all three skins and both languages, instead of Blue, Pink or Green Assistant.
- **The settings of Chat have the size and place of those in POC and the Console:** Guard, links, display options and restore defaults at the top right, also while scrolling. The menu bar of the site is now 60 px high and as wide as the window, and the demo notice is below it.
- **Restore defaults has its own icon** beside the display options in Chat (new there), POC and the Console. It still asks for confirmation, and `ADMIN_BASIC_AUTH` still protects it.
- **Site and chat:** redesigned hero, offers, news and product shelf; calmer chat header; settings side by side in the wide window.
- **The three skins have fictional names and new logos:** Blue, Pink (the `red` skin) and Green replace the names, logos, addresses, hotlines and app names of real banks. The sample credit cards are renamed too, on the site and in the data the assistant reads: Dual Online, Flexi Choice, Travel Plus and Daily Cashback. The scope guard no longer lists those names either.
- **Inter is the default font** on the site, POC and Console, self-hosted as before. One variable file per character set replaces fifteen, so a page loads two font files (59 KB).
- **Motion:** one rhythm for all pages, and at most one idle animation per page. Moving between Chat, POC and Console opens the next page as a circle from the pressed icon, without a blank screen. Browsers without cross-document view transitions show a veil in the skin colour, and with reduced motion the page simply changes.
- **Lighter to run:** the backend image is 243 MB instead of 376 MB and five services share it. Frontend assets are compressed at build time, and each container keeps at most 3 log files of 10 MB. On the local stack, idle main-thread time fell from 268 to about 35 ms/s on the site, 118 to 51 in POC and 64 to 29 in the Console.
- **One boot script.** The Console loads the frontend's `/boot.js`; `/console/boot.js` is gone. About 825 overridden CSS declarations are deleted.
- **Documentation:** shorter and checked against the code.

### Fixed

- **Importing data into TC-025 no longer guesses.** Prompts over 4,000 characters were shortened without a word, and labels such as `unsafe` counted as benign. Long prompts up to 20,000 characters are now kept; longer ones and rows with an unknown label are left out and counted.
- **Switching a POC case between Enforce and Monitor no longer moves the page.** On a phone the card grew by 44 px, and the rows of the case list shifted.
- **Chat no longer claims Lakera protection while the Console is on Guard OFF.** The footer and the use cases now show that Lakera is off or not configured, and events and traces record the mode `off`.
- **`RAG_INGEST_ALLOW_PII` reaches the backend and the A2A agent** in Compose and Helm, because they now apply it too.
- **Stopping an answer or closing the tab now stops the work.** The edge proxy kept the request to the backend open once the answer had started, so the model went on generating.
- **`scripts/setup-litellm-keys.sh` keeps RAG, Langfuse and SIEM as they are.** It used to switch RAG off in the backend.
- **`RATE_LIMIT_PER_MINUTE=0` switches the limit off.** It was read as 600.
- **POC history no longer changes with the interface language.** Results were stored per language, so switching showed other statuses and transcripts. The TC-004 document and the TC-025 dataset now also survive a switch.
- **POC screens each tool result with its own call only.** When the model called several tools at once, a detection in one result could be blamed on the next.
- **In Monitor, an answer is no longer flagged because of the question before it.**
- **Banking words count only as whole words in the scope guard.** "Coffee" contains "fee", so a recipe request passed (ADR 0018).
- **The Console log counts a blocked message once,** and errors are also visible in the log view.
- **Langfuse no longer drops traces when ClickHouse reaches its memory limit.** ClickHouse's own diagnostic logs had used it up; they are now off. Existing log tables stay on disk.
- **In Compose, the A2A agent reaches Langfuse and Elasticsearch.** Its traces and audit events were lost.
- With `LANGFUSE_TRACING=false`, the Compose gateway no longer logs an export error after every model call.
- The English system prompt names the customer segment in English, and chat shows `*italic*` as italic text.
- Hero cards are no longer cut off on tablets, page sections no longer stay blank until you scroll, and loading screens no longer flash in the wrong colour.

### Security

- **Documents uploaded with Guard OFF are screened once Guard is on.** They were treated as already checked, so an attack inside one reached the model unseen. The same applies to files stored while Lakera did not answer ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **`GUARDRAIL_REQUIRE_ACTIVE=true` also refuses uploads.** Without a working Lakera configuration, a document was stored after the local scan only.
- **A malformed request address no longer stops a service.** `GET //` ended the backend, agent, RAG, MCP and staff processes. It could be sent from the internal network or, for the staff API, from the host, but not through the edge proxy.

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
