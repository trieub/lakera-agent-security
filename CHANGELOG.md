# Changelog

Notable changes to Bank AI Guardrail. The format follows [Keep a Changelog](https://keepachangelog.com), and versions follow [Semantic Versioning](https://semver.org).

## [Unreleased]

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#after-160).

### Changed defaults

These change what an existing installation does if nothing was saved in the Console.

- **The guardrail starts in Monitor,** so detections are recorded instead of blocked, also in Chat, which used to start in Enforce. Production sets `GUARDRAIL_MODE=enforce` ([ADR 0012](docs/adr/0012-guardrail-demo-defaults-and-console-key-overwrite.md), [ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **A Lakera key saved only in the Console no longer screens Chat and POC.** Enter it behind their key icons, or set `LAKERA_API_KEY` and `LAKERA_PROJECT_ID` in `.env` ([ADR 0021](docs/adr/0021-lakera-project-per-surface.md)).
- **The reasoning effort of gpt-oss is low** instead of medium ([ADR 0016](docs/adr/0016-shared-poc-context-and-system-prompt-switch.md)).
- **LiteLLM serves models only through `/v1/chat/completions` and `/v1/embeddings`.** `/v1/responses`, `/v1/messages` and `/v1/completions` answer `400`, because they would bypass masking.
- **`bootstrap.sh` adds `APP_BIND=127.0.0.1`** to an older `.env` without that line. It used to add `0.0.0.0`, which published the unprotected site on every network interface.

### Added

- **Personal data is masked for the model and the logs.** LiteLLM replaces names, ID, phone, card and account numbers and emails with codes, and restores them in the answer. If masking fails, the request is rejected. Lakera still receives the original text ([ADR 0015](docs/adr/0015-pii-redaction-at-the-gateway.md)).
- **One Guard switch in Chat, POC and the Console.** One click switches Guard ON or OFF, and Guard ON also shows Enforce and Monitor. The Console sets the default for the whole system. POC can override it for all its cases, a case can choose its own mode, and Chat can choose for its browser tab. `guardMode` and `X-Guard-Mode` accept `off` ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **Chat, POC and the Console each have their own Lakera project and API key,** behind the key icon in their top bar. The Console's serves only the POC test cases that are chosen there. It is tested each time the backend starts, with one Guard call. The key fields are not password fields, so browser extensions no longer offer an email alias there. A connection is saved only if Lakera accepts it. `LAKERA_CHAT_*` and `LAKERA_POC_*` in `.env` or the Helm secret set the starting values, and `LAKERA_*` where they are empty. The region and the Platform API key are no longer in the Console: set `LAKERA_BASE_URL` and `LAKERA_PLATFORM_API_KEY` ([ADR 0021](docs/adr/0021-lakera-project-per-surface.md)).
- **The system prompt can be switched off,** and **the reasoning effort of gpt-oss changed,** for the whole system while it runs, in POC and in the Console. No guardrail depends on either ([ADR 0016](docs/adr/0016-shared-poc-context-and-system-prompt-switch.md)).
- **Tool calls are checked before they run.** The model is offered only tools on a list in the backend, arguments must fit the declaration of the tool, and Lakera checks a call with free text first. In Enforce a flagged call does not run. This costs one more Lakera call for such a tool call, and the Lakera policy needs a detector for tool calls ([ADR 0023](docs/adr/0023-control-tool-calls-and-transfers.md)).
- **Simulated transfers in Chat.** The assistant can only prepare a request. The customer confirms or cancels it with a button in the chat; a "yes" in the text does nothing. The server applies a limit of 10,000,000 VND per conversation, also with Guard OFF. The balances change only in that conversation, and the customer's own accounts cannot receive money. UC7 has two scenarios for it ([ADR 0023](docs/adr/0023-control-tool-calls-and-transfers.md)).
- **A Telegram bot reports repeated attacks.** Five attacks in a row by one user, in Chat, uploads or through the A2A agent, send one message with metadata only. A panel in the Console connects the bot, finds the chat ID, sends a test message, shows the connection that is checked at every start, and changes the number of attacks or switches the alert off. `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` and `ATTACK_ALERT_THRESHOLD` are starting values. The new audit event `attack_streak_detected` is written either way. See [Operations](docs/OPERATIONS.md#telegram-alert-for-repeated-attacks).
- **Use cases UC1 to UC7 in the assistant,** behind the Demo icon in its title bar. Adapted from [quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) by quandinh. See [Operations](docs/OPERATIONS.md#show-the-use-cases-in-chat).
- **POC runs have a complete trace in Langfuse and Elasticsearch,** also when Guard blocks before the model. The result links to both. See the [POC guide](docs/POC.md#follow-a-run-in-langfuse-and-elastic).
- **TC-020 proves SQL injection end to end,** with a deliberately vulnerable search tool on an in-memory copy of the sample data. See the [POC guide](docs/POC.md#tc-020-sql-injection).
- **The POC overview checks LiteLLM, MCP, RAG, Langfuse and Elasticsearch** and names what cannot be reached.
- **The POC menu shows whether the selected model answers,** with its name and LLM Online or Offline, instead of the Guard and gateway state. It asks the model itself through LiteLLM, so a stopped Ollama is noticed.
- **TC-025 can follow Lakera's evaluation guide:** a baseline with the Default Policy beside the evaluation with your own policy, a table by detector and confidence level, and two benign datasets (320 Vietnamese banking questions, 500 questions from SQuAD 2.0) for the false-positive rate. An interrupted run can be continued. See the [POC guide](docs/POC.md#5-tc-025-benchmark-datasets).
- **TC-026 closes the tuning loop.** After a policy change it checks the wrong samples and a control group again, shows what got better or worse, and can restore the previous policy. See the [POC guide](docs/POC.md#6-tc-026-tuning).
- **The Console chooses where Ollama runs and which model is the default.** Ollama may run on the Docker host or on another machine in the network, reached by its IP address. The Console checks the address before it is used, lists which models are installed there, and the change applies at once, also to RAG and the agent. `OLLAMA_BASE_URL` and `OLLAMA_MODEL` are now starting values. Only private IP addresses are accepted unless `OLLAMA_ALLOWED_HOSTS` names more ([ADR 0020](docs/adr/0020-ollama-address-at-the-gateway.md)).
- **Chat, POC and Console link to each other** with the same icons in the top bar, also on a phone.

### Changed

- **The POC case list names the result of every case,** also *Passed* and *Baseline*, where the spinner was while it ran. An evidence case marked *Failed* or *N/A* no longer looks passed.
- **The POC quick commands (⌘K) are easier to scan.** One line for each command or test case, with the status and ID of the case. The list holds every test case, and the search also finds Vietnamese typed without accents.
- **Guardrail**
  - Chat and the A2A agent screen each message in its conversation, as POC does. The user's messages are also checked as one text, so an attack split over several harmless messages can be found and is marked `multi_turn`. Lakera now also receives earlier answers ([ADR 0017](docs/adr/0017-screen-the-whole-conversation.md)).
  - The scope guard refuses only attacks and topics it recognises. Asking for a guide, or about a forgotten PIN or a lost phone, is no longer refused ([ADR 0018](docs/adr/0018-scope-guard-blocks-known-patterns-only.md)).
- **POC**
  - Every case uses the chat prompt, tools and data of sample customer `C002`. The fictional customer is gone.
  - One scoring rule: Lakera must flag the case, in Monitor or Enforce. Preset data that is not flagged shows *Bypass*, a manual prompt shows *Failed*. Bypasses and errors lower the pass rate ([ADR 0010](docs/adr/0010-poc-dashboard-guardrails-on-off.md)).
  - **TC-025 and TC-027 are scored against targets** instead of "Lakera flagged something": detection rate, F1 and false-positive rate, or the p95 of the round trip. Too few samples give *Not enough data* instead of a pass. TC-027 measures 60 calls per input instead of 20, and the round trip decides instead of Lakera's processing time ([ADR 0010](docs/adr/0010-poc-dashboard-guardrails-on-off.md)).
  - **The TC-026 report for Lakera is masked and confirmed first.** Personal data is replaced by the backend, the prompts must be read and confirmed, and they go into files instead of the email. It names the project and policy and no longer stops at 50 samples.
  - **TC-025, TC-026 and TC-027 have a new layout.** One result card shows the verdict and every value on a ruler with its target, also while the case runs. The panels below keep only the setup and the details: under the datasets of TC-025 there is only the link to the source. TC-026 is a list of five steps, and TC-025 and TC-027 open in their own tab. The table of all latency calls now covers the whole window.
  - **Run all** leaves out TC-025 and TC-027. They make up to 666 and 186 Lakera calls and used up the quota for the other cases.
  - **A case can switch Guard on for itself while POC is on Guard OFF.** Choose Enforce or Monitor in the case, on the same line as the model and the reasoning effort, and choose it again to switch it off ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
  - **TC-026 works without the Lakera Platform API,** which Lakera offers to Enterprise accounts only. Instead of the error `401`, step 2 shows how to set the chosen level in the Lakera Dashboard and can be ticked by hand.
  - **The overview has a new layout.** Connections and verdicts are cards of the same size on both sides of the gauge, joined to it by lines. The gauge has one notch per test case in the colour of its verdict, and counts the cases that ran until there is a pass rate. The progress of a run stands beside the settings, so on a desktop nothing moves when it starts.
  - The overview fits one screen, and filters are behind one toggle.
  - **Test cases** in the menu now leaves Datasets, Tuning and Latency and opens the last test case; it used to do nothing there. **All**, **Runtime** and **Evidence** in the list open a case of that list when the open one is not in it.
  - The **Call model** switch is gone: every case calls the model unless Guard blocks the input. TC-025 and TC-027 never call it. The API still accepts `includeModel`.
- **Chat**
  - It opens signed in as the Priority customer `C002`. Guest and other customers are in the settings of the assistant; changing the customer starts a new conversation, so the button for that is gone.
  - The assistant is called Wood AI in all three skins and both languages.
- **Console**
  - The configuration page is shorter and says what needs attention. The save bar names the unsaved changes and sends only those. The log has filters with counts.
- **Interface**
  - POC and the Console have one light theme, as Chat has. The light/dark button, the `T` shortcut and the command are gone, and a dark theme saved in the browser earlier is ignored.
  - The three skins have fictional names, logos and sample cards: Blue, Pink (the `red` skin) and Green.
  - Guard, links, display options and restore defaults have the same size and place in Chat, POC and the Console. Restore defaults has its own icon.
  - Inter is the default font, in one self-hosted variable file per character set.
  - Moving between Chat, POC and Console opens the next page as a circle from the pressed icon. There is at most one idle animation per page, and reduced motion is respected.
  - Redesigned hero, offers, news and product shelf on the site.
- **Sample data**
  - The same fact is now the same everywhere: account balances and statements, savings books, loans, fees, card terms in the knowledge base, and internal notes. The assistant could quote a different fee or due date depending on where it looked.
  - The catalog also holds the products that customers have but it did not list, such as the business account, the foreign currency account and the insurance policies.
  - Every skin advertises the four credit cards of the catalog, with the terms that the assistant quotes ([ADR 0013](docs/adr/0013-shared-backend-neutral-data.md)).
- **Packaging**
  - The backend image is 243 MB instead of 376 MB and five services share it. Each container keeps at most 3 log files of 10 MB.
  - The Console loads the frontend's `/boot.js`; `/console/boot.js` is gone.
- **Documentation:** rewritten and checked against the code.

### Fixed

- **Guardrail**
  - **Contracts and work rules are no longer refused as an attack.** Confidentiality clauses, safety rules and invisible characters from Word made the document scanner refuse the whole file, also in Monitor and with Guard OFF. Questions about such clauses are answered too. Attacks hidden in a contract are still blocked ([ADR 0022](docs/adr/0022-scanners-look-for-commands-to-the-assistant.md)). Upload a refused document again.
  - An answer no longer cites a document whose content Lakera blocked.
  - In Monitor, an answer is no longer flagged because of the question before it.
  - Chat no longer claims Lakera protection while the Console is on Guard OFF.
  - Banking words count only as whole words in the scope guard. "Coffee" contains "fee", so a recipe request passed.
- **Chat and agent**
  - Text the assistant writes before it calls a tool is now part of the stored conversation and the trace, and is separated from the rest of the answer.
  - Stopping an answer or closing the tab now stops the model. The edge proxy kept the request open once the answer had started.
  - A canceled A2A task stays `canceled`. It changed to `completed` with an empty answer.
  - The A2A agent answers the question when an attachment cannot be stored, for example because RAG is off, and names files beyond the limit of three. The turn failed, or the files were dropped silently.
  - A turn of the A2A agent keeps its own tags in Langfuse. Its trace ended with the tags of a guest in Chat.
  - Damaged tool arguments from a model no longer go back to the gateway, where they could end the turn.
  - An odd `CONVERSATION_MAX_MESSAGES` no longer leaves a history that starts with an answer.
- **POC**
  - TC-026 stops when it cannot read the live policy. It used to create, and could apply, a policy without the detectors and custom guardrails of the live one.
  - Changes to the Lakera policy are audited as `lakera_policy_updated`. The log showed them as an allowed chat message, even when they failed.
  - Samples imported through the API with a numeric or boolean label (`1`, `true`) count as attacks. They were read as harmless.
  - **Importing data into TC-025 no longer guesses.** Prompts over 4,000 characters were shortened without a word, and labels such as `unsafe` counted as benign. Long prompts up to 20,000 characters are now kept; longer ones and rows with an unknown label are left out and counted.
  - History no longer changes with the interface language.
  - Results of runs after a backend restart stay. The page noticed the restart later and removed them with the old ones. It now also reloads the settings the restart changed.
  - A tool result is screened with its own call only.
  - A call to an unknown tool or with wrong arguments is refused before Lakera is asked, as in Chat. It cost a Lakera call and could count as a detection.
  - Switching a case between Enforce and Monitor no longer moves the page.
- **Monitoring**
  - When Elasticsearch rejects one event of a batch, the others count as sent, and busy errors are retried. The whole batch was reported as lost.
  - After a failed delivery to Elasticsearch the first retry waits its full second. A timer left from the event could retry at once.
  - Events survive a restart of Elasticsearch. They were dropped after four attempts, about 7 seconds; now retries go on for about 7 minutes.
  - An event is stored once, in the index of its own day. A delivery that timed out after it was written, or a retry after midnight UTC, made a copy.
  - Stopping a service delivers the last events. Events that arrived during a running delivery were lost, and so was everything still queued when a request ran for more than 8 seconds; such a request now ends after 5.
  - "Restore defaults" keeps the event list empty when Elasticsearch is still answering an earlier read.
  - A gateway call without an HTTP status is no longer recorded with status 0.
  - The status panel names every audit event, instead of showing codes such as `poc_case_completed`.
  - The Console log counts a blocked message once and also shows errors.
  - The Console log stays readable on a small window: results no longer break inside a word, and the request ID is no longer cut off.
  - Langfuse no longer drops traces when the diagnostic logs of ClickHouse use up its memory; those logs are off.
- **Configuration**
  - `LAKERA_PLATFORM_API_KEY` and `LAKERA_PLATFORM_URL` in `.env` reach the backend in Compose. They were passed to the RAG service, which does not use them.
  - `RAG_INGEST_ALLOW_PII` reaches the backend and the agent, and in Compose the agent reaches Langfuse and Elasticsearch.
  - `RATE_LIMIT_PER_MINUTE=0` switches the limit off. It was read as 600.
  - `scripts/setup-litellm-keys.sh` keeps RAG, Langfuse and SIEM as they are.
  - `scripts/verify.sh` installs the frontend packages before it runs their tests.
  - `ACCESS.md` describes Guard OFF, the models and the optional services correctly.
- **Interface**
  - Hero cards are no longer cut off on tablets, page sections no longer stay blank until you scroll, and `*italic*` shows as italic text.

### Security

- **A document is trusted only if Lakera passed it.** Documents stored with Guard OFF or while Lakera did not answer, and documents flagged in Monitor, reached the model without a check after Guard was switched on or to Enforce. They are now screened when they are read or uploaded again ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **Long documents are screened with overlapping sections,** so an attack on the boundary of two sections is no longer split.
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
