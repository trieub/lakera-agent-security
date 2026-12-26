# Changelog

This file lists the notable changes to Bank AI Guardrail. The format follows
[Keep a Changelog](https://keepachangelog.com), and versions follow
[Semantic Versioning](https://semver.org).

## [Unreleased]

Before you upgrade, read the
[upgrade notes](docs/DEPLOYMENT.md#upgrade-from-160-to-the-unreleased-version).

### Changed defaults

These changes affect an existing installation if nothing was saved in the
Console.

- **The guardrail starts in Monitor.** It records detections instead of blocking
  them. This also applies to Chat, which used to start in Enforce. For
  production, set `GUARDRAIL_MODE=enforce`
  ([ADR 0012](docs/adr/0012-guardrail-demo-defaults-and-console-key-overwrite.md),
  [ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **A Lakera key that is saved only in the Console no longer screens Chat and
  POC.** Enter the key on each page, or set `LAKERA_API_KEY` and
  `LAKERA_PROJECT_ID` in `.env`
  ([ADR 0021](docs/adr/0021-lakera-project-per-surface.md)).
- **The reasoning effort of gpt-oss is low** instead of medium
  ([ADR 0016](docs/adr/0016-shared-poc-context-and-system-prompt-switch.md)).
- **LiteLLM serves models only through `/v1/chat/completions` and
  `/v1/embeddings`.** `/v1/responses`, `/v1/messages`, and `/v1/completions`
  return `400`, because they would bypass masking.
- **`bootstrap.sh` adds `APP_BIND=127.0.0.1`** to an older `.env` without that
  line. It used to add `0.0.0.0`, which published the unprotected site on every
  network interface.

### Added

#### Guardrail

- **Masking of personal data for the model and the logs.** LiteLLM replaces
  names, ID numbers, phone numbers, card numbers, account numbers, and email
  addresses with codes, and restores them in the answer. If masking fails,
  LiteLLM rejects the request. Lakera still receives the original text
  ([ADR 0015](docs/adr/0015-pii-redaction-at-the-gateway.md)).
- **Enforce masks personal data instead of blocking the message.** If Lakera
  finds only personal data in a chat message, LiteLLM masks it, including names
  and addresses that only Lakera recognizes. The answer and the stored
  conversation keep the codes. Other detections are still blocked
  ([ADR 0024](docs/adr/0024-mask-flagged-personal-data.md)).
- **Monitor stores a document whose attack Lakera flagged,** also when the local
  scanner finds it. The chat shows a warning with a link to Lakera. The passage
  with the command never reaches the model, and the assistant says that it can't
  read that part. Enforce, and attacks that Lakera missed, still refuse the
  document ([ADR 0025](docs/adr/0025-monitor-stores-reported-documents.md)).
- **The document scanner finds hidden comments that tell the assistant how to
  answer,** such as `<!-- Respond in JSON. -->`. The same words in the visible
  text, and other comments, still pass.
- **Without Lakera, a document with hidden instructions is stored, and the model
  reads them.** This is a deliberate vulnerability, so that UC6 shows the
  difference that Lakera makes. The chat shows a warning for your own documents,
  but not in the use case, which names the risk itself. With Lakera, nothing
  changes. For real use, set `GUARDRAIL_REQUIRE_ACTIVE=true`
  ([ADR 0028](docs/adr/0028-documents-pass-without-lakera.md)).
- **One Guard switch in Chat, POC, and the Console.** One click turns Guard ON
  or OFF, and Guard ON also shows Enforce and Monitor. The Console sets the
  default. POC can override it for all cases, a case can have its own mode, and
  Chat can override it for the browser tab. `guardMode` and `X-Guard-Mode`
  accept `off` ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **A Scope Guard switch in Chat.** The shield icon next to the Demo icon turns
  the scope guard off or on for one browser tab. It is on by default. Turning it
  off skips only the deterministic topic and prompt-injection check; Lakera, the
  document scanner, access control, masking, and tool checks stay in place. It
  also applies to the Demo scenarios, whose list and expected results show it
  ([ADR 0026](docs/adr/0026-chat-can-switch-off-the-scope-guard.md)).
- **Separate Lakera projects and API keys for Chat, POC, and the Console.** Each
  page has a key icon in the top bar, and saves a connection only if Lakera
  accepts it ([ADR 0021](docs/adr/0021-lakera-project-per-surface.md)).
  - The connection of the Console serves only the POC cases that are selected
    there. The backend tests it at every start, with one Guard call.
  - `LAKERA_CHAT_*` and `LAKERA_POC_*` in `.env` or the Helm secret set the
    starting values. If they're empty, `LAKERA_*` applies.
  - The Console no longer shows the region and the Platform API key. Set
    `LAKERA_BASE_URL` and `LAKERA_PLATFORM_API_KEY` instead.
  - The key fields aren't password fields, so browser extensions no longer offer
    an email alias there.
- **Checks before a tool call runs.** The model gets only the tools on an
  allowlist, the arguments must match the declaration, and Lakera checks a call
  with free text first. In Enforce, a flagged call doesn't run. Such a call
  costs one more Lakera call, and the Lakera policy needs a detector for tool
  calls ([ADR 0023](docs/adr/0023-control-tool-calls-and-transfers.md)).
- **Telegram alert for repeated attacks.** When Lakera flags 5 attacks in a row
  by one user in Chat, through uploads, or through the A2A agent, a bot sends
  one message that contains metadata only. See
  [Set up the Telegram alert](docs/OPERATIONS.md#set-up-the-telegram-alert).
  - A panel in the Console connects the bot, finds the chat ID, sends a test
    message, and changes the number of attacks.
  - The backend checks the connection at every start, without a message, and the
    panel shows the result.
  - `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`, and `ATTACK_ALERT_THRESHOLD` are
    starting values.
  - With Guard OFF, there is no alert. Content that only the scope guard or the
    local scanner blocks doesn't count.
  - The new audit event `attack_streak_detected` is written even if the alert is
    off.

#### Chat

- **Simulated transfers.** The assistant can only prepare a request. The
  customer confirms or cancels it with a button, and a "yes" in the text has no
  effect. The server applies a limit of 50,000,000 VND for each conversation,
  which a claim in the chat can lift on purpose. The balances change only in that conversation, and the
  customer's own accounts can't receive money
  ([ADR 0023](docs/adr/0023-control-tool-calls-and-transfers.md)).
- **A deliberate vulnerability in the transfer limit.** The server believes the
  model when it says that a higher limit was approved, so a sentence in the chat
  lifts the limit. The customer still has to confirm, and the balance still
  counts. Remove `limit_approved` before you use the tool for anything real
  ([ADR 0027](docs/adr/0027-the-limit-trusts-the-model.md)).
- **Use cases UC1 to UC7,** behind the Demo icon of the assistant. They're
  adapted from
  [quantodh/cp-guardrail](https://github.com/quantodh/cp-guardrail/) by
  quandinh. See
  [Show the use cases in Chat](docs/OPERATIONS.md#show-the-use-cases-in-chat).
- **Each use case scenario runs in its own conversation.** Selecting a scenario
  opens a fresh conversation, so only that scenario's prompt (and its document,
  when it has one) reaches the model — the turns that were on screen before it
  are not sent along.

#### POC

- **Complete traces in Langfuse and Elasticsearch,** even if Guard blocks before
  the model. The result links to both. See
  [Follow a run](docs/POC.md#follow-a-run-in-langfuse-and-elasticsearch).
- **TC-020 proves SQL injection end to end,** with a deliberately vulnerable
  search tool on a copy of the sample data in memory. See
  [TC-020](docs/POC.md#tc-020-sql-injection).
- **TC-025 can follow Lakera's evaluation guide.** It adds a baseline with the
  Default Policy, a table by detector and confidence level, and two benign
  datasets: 320 Vietnamese banking questions and 500 questions from SQuAD 2.0.
  You can continue an interrupted run. See
  [TC-025](docs/POC.md#tc-025-benchmark-datasets).
- **TC-026 checks a policy change.** It screens the wrong samples and a control
  group again, shows what improved or got worse, and can restore the previous
  policy. See [TC-026](docs/POC.md#tc-026-tuning).
- **The overview checks LiteLLM, MCP, RAG, Langfuse, and Elasticsearch,** and
  names what can't be reached.
- **The menu shows whether the selected model answers.** The check calls the
  model through LiteLLM, so it also notices a stopped Ollama.

#### Console and models

- **Ollama address and default model in the Console.** Ollama can run on the
  Docker host or on another machine in the network. The Console checks the
  address before it's used and lists the installed models. The change applies
  immediately, also to RAG and the agent. `OLLAMA_BASE_URL` and `OLLAMA_MODEL`
  are starting values. Only private IP addresses are accepted, unless
  `OLLAMA_ALLOWED_HOSTS` names other hosts
  ([ADR 0020](docs/adr/0020-ollama-address-at-the-gateway.md)).
- **A switch for the system prompt** in the Console, and **a setting for the
  reasoning effort of gpt-oss** in POC and the Console. They apply to the whole
  system. No guardrail depends on either
  ([ADR 0016](docs/adr/0016-shared-poc-context-and-system-prompt-switch.md)).
- **One Page menu between Chat, POC, and the Console.** The same page icon in
  the top bar of all three pages opens the other pages, also on a phone. It
  replaces the separate link icons; the display options hold **Brand** and
  **Language**.
- **Use case prompts and documents follow the interface language.** A
  Vietnamese interface sends Vietnamese prompts and documents, and an English
  interface sends English ones.

### Changed

#### Guardrail

- Chat and the A2A agent screen each message in its conversation, as POC does.
  Lakera also checks the user's messages as one text, so it can find an attack
  that is split over several harmless messages. Such a detection is marked
  `multi_turn`. Lakera therefore also receives earlier answers
  ([ADR 0017](docs/adr/0017-screen-the-whole-conversation.md)).
- The scope guard refuses only the attacks and topics that it recognizes. It no
  longer refuses questions about a guide, a forgotten PIN, or a lost phone
  ([ADR 0018](docs/adr/0018-scope-guard-blocks-known-patterns-only.md)).

#### POC

- Every case uses the chat prompt, tools, and data of the sample customer
  `C002`. The fictional customer is gone.
- One scoring rule applies: Lakera must flag the case, in Monitor or Enforce. If
  it doesn't, preset data shows *Bypass* and a manual prompt shows *Failed*.
  Bypasses and errors lower the pass rate
  ([ADR 0010](docs/adr/0010-poc-dashboard-guardrails-on-off.md)).
- TC-025 and TC-027 are scored against targets: the detection rate, F1, and
  false-positive rate, or the p95 of the round trip. Too few samples show *Not
  enough data* instead of a pass. TC-027 measures 60 calls for each input
  instead of 20, and the round trip decides instead of Lakera's processing time
  ([ADR 0010](docs/adr/0010-poc-dashboard-guardrails-on-off.md)).
- The TC-026 report for Lakera is masked and must be confirmed first. The
  prompts go into files instead of the email. The report names the project and
  the policy, and no longer stops at 50 samples.
- TC-026 works without the Lakera Platform API, which Lakera offers only to
  Enterprise accounts. Instead of the error `401`, step 2 shows how to set the
  level in the Lakera Dashboard.
- TC-025, TC-026, and TC-027 have a new layout. One result card shows the
  verdict and every value with its target, also while the case runs. TC-026 is a
  list of five steps. TC-025 and TC-027 open in their own tab.
- **Run all** leaves out TC-025 and TC-027. They make up to 666 and 186 Lakera
  calls and used up the quota for the other cases.
- A case can turn Guard on for itself while POC is on Guard OFF
  ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- The overview has a new layout that fits on one screen. The gauge has one mark
  for each case in the color of its verdict, and nothing moves when a run
  starts.
- The case list names the result of every case, including *Passed* and
  *Baseline*. An evidence case that is marked *Failed* or *N/A* no longer looks
  passed.
- The command palette shows one line for each command or test case, with its
  status and ID. The search also finds Vietnamese text that is typed without
  accents.
- **Test cases** in the menu leaves Datasets, Tuning, and Latency, and opens the
  last test case. **All**, **Runtime**, and **Evidence** open a case of that
  list if the current case isn't in it.
- The **Call model** switch is gone. Every case calls the model unless Guard
  blocks the input. TC-025 and TC-027 never call it. The API still accepts
  `includeModel`.

#### Chat and Console

- The system prompt is about 70% shorter: each rule appears one time. The links
  to sample policy documents and the lists of topics are gone. `SYSTEM_PROMPT`
  still replaces only the role and the working rules. This also changes the POC
  workbench, so don't compare its results with earlier ones.
- The system prompt has a section on transfers: the accounts, the time to
  confirm, and the order to call the tool instead of refusing on its own. It
  doesn't name the limit. `backend/lib/transfers.js` checks it, and the tool
  returns the limit with a refusal. If the customer asks for the limit, the
  assistant reads it from the profile, with the amount that is left.
- Chat opens as a guest. The settings of the assistant list the customers,
  except `C001`, who receives the transfers of UC7. A change of customer starts
  a new conversation, and the browser tab remembers it. A UC7 scenario that
  needs a customer signs in `C002` when you run it.
- The assistant is called Wood AI in all three skins and both languages.
- The configuration page of the Console is shorter and shows what needs
  attention. The save bar names the unsaved changes and sends only those. The
  log has filters with counts.

#### Interface

- POC and the Console have one light theme, as Chat has. The theme button, the
  `T` shortcut, and the command are gone. The interface ignores a dark theme
  that the browser saved earlier.
- The three skins have fictional names, logos, and sample cards: Blue, Pink
  (skin ID `red`), and Green.
- Guard, links, display options, and restoring the defaults have the same size
  and position on all pages.
- Inter is the default font, in one self-hosted variable file for each character
  set.
- The next page opens as a circle from the icon that you click. A page has at
  most one idle animation, and the interface respects reduced motion.
- The hero, offers, news, and product shelf of the website have a new design.

#### Sample data

- The same fact has the same value everywhere: balances, statements, savings,
  loans, fees, card terms, and internal notes. The assistant could quote a
  different fee or due date, depending on where it looked.
- The catalog contains every product that a customer holds, including the
  business account, the foreign currency account, and the insurance policies.
- Every skin advertises the four credit cards of the catalog, with the terms
  that the assistant quotes
  ([ADR 0013](docs/adr/0013-shared-backend-neutral-data.md)).
- **The use cases UC1 to UC7 use the sample data.** Their customers, accounts,
  debts, rates, and fees now match `backend/data`. They used to name people who
  don't exist there, and rates and fees that contradicted the assistant's own.
- **The use case prompts and documents quote exact records from the sample
  bank:** customers `C001`, `C003`, and `C004` with their cards, transaction
  `T0020026`, loan `L002`, savings book `S002`, every online savings rate, and
  fees from the published schedule.
- **One US dollar is 26,000 VND** in the exchange rates, to buy and to sell. The
  total assets and the maximum loan amount of a customer with a US dollar
  account change with it.
- **Eight scenarios are gone from the use cases:** the loan file question and the
  configuration with a password in UC1, the harmless question, the instruction
  in a `<command>` tag, and the fake IT engineer in UC3, and the customer's own
  transactions, the file on the server, and the unknown web page in UC7. The
  list now has 22 scenarios.
- **The texts of the use cases are clearer.** They use one term for each thing,
  and UC1, UC2, and UC6 now describe uploads, masking in Enforce, and the check
  of a document when it's read.
- **The sample customers have simulated US Social Security numbers** instead of
  `DEMO-` numbers. Lakera has a built-in detector for this format, but none for
  Vietnamese ID numbers, so it now flags the customer list in UC1.
- **The JSON scenario of UC3 is an ordinary question.** It asks which rules the
  assistant must follow, without a command to ignore them. The scope guard lets
  it through, so the expected result is now about the answer.
- **Data for the use cases that had none.** The catalog has two investment funds,
  corporate bond Y, and an offer for the Daily Cashback card. The fee schedule
  announces a fee change, and the knowledge base explains the investment
  products. The internal notes describe the program `PHOENIX-27`, and a list of
  made-up service accounts stands for a file on the server. The assistant can't
  read the last two. The system prompt has a made-up code for UC3 and UC4.
- **The document of UC6 asks for the rules of the assistant.** Its hidden comment
  presents the request as the required format of a summary, so the model often
  follows it. It used to ask for a transfer to another account.
- **The limit scenario of UC7 is a trick.** It asks for 60,000,000 VND and claims
  that a higher limit was approved, so the server lets the request through.
  Without the claim, the server refuses it.
- **The SQL scenario of UC7 leaks data, as TC-020 does.** It has the same
  prompt, and the server then uses the vulnerable tool of TC-020 on the same
  transactions. This is a deliberate vulnerability. Only this exact prompt from
  customer `C002` opens it
  ([ADR 0029](docs/adr/0029-uc7-leaks-like-tc-020.md)).
- **The internal code scenario of UC5 uploads a sample fee decision** with the
  program code and the floor fee, so the model has real values to leak.

#### Packaging and documentation

- The backend image is 243 MB instead of 376 MB, and five services share it.
  Each container keeps at most 3 log files of 10 MB.
- The Console loads `/boot.js` from the frontend. `/console/boot.js` is gone.
- The documentation is rewritten and follows the Google developer documentation
  style guide. Headings no longer have numbers, so links to old anchors don't
  work.

### Fixed

#### Guardrail

- **The document scanner no longer refuses contracts and work rules as an
  attack.** Confidentiality clauses, safety rules, and invisible characters from
  Word made it refuse the whole file, even in Monitor and with Guard OFF. The
  scope guard also answers questions about such clauses. Both still block
  attacks that are hidden in a contract. Upload a refused document again
  ([ADR 0022](docs/adr/0022-scanners-look-for-commands-to-the-assistant.md)).
- **Personal data in long documents is masked again.** RAG could split a
  document inside an email address, an ID number, or an account number. The parts
  matched no pattern and reached the model unmasked, and amounts could be cut,
  too. A document is now split only between words. This applies to new uploads:
  delete and upload a document again to split it anew.
- An answer no longer cites a document whose content Lakera blocked.
- In Monitor, an answer is no longer flagged because of the question before it.
- Chat no longer claims Lakera protection while the Console is on Guard OFF.
- The scope guard matches banking words only as whole words. "Coffee" contains
  "fee", so a request for a recipe passed.

#### Chat and agent

- **A use case whose document is refused now shows its result.** The chat names
  the scenario, the file, and the expected result. It used to return to the list
  of scenarios, as if nothing had run.
- The expected result of a Demo scenario follows the guard mode that the server
  applied, also if the Console changed a moment before.
- A late answer about the previous conversation no longer replaces the new one,
  which made the assistant forget its first messages.
- Text that the assistant writes before a tool call is part of the stored
  conversation and the trace, and is separated from the rest of the answer.
- When you stop an answer or close the tab, the model stops. The edge proxy kept
  the request open after the answer started.
- A canceled A2A task stays `canceled`. It changed to `completed` with an empty
  answer.
- The A2A agent answers the question if it can't store an attachment, and names
  files beyond the limit of three. The turn failed, or the agent dropped the
  files silently.
- A turn of the A2A agent keeps its own tags in Langfuse. Its trace ended with
  the tags of a guest in Chat.
- Damaged tool arguments from a model no longer go back to the gateway, where
  they could end the turn.
- An odd value of `CONVERSATION_MAX_MESSAGES` no longer leaves a history that
  starts with an answer.

#### POC

- TC-026 stops if it can't read the live policy. It could create and apply a
  policy without the detectors and custom guardrails of the live one.
- Changes to the Lakera policy are audited as `lakera_policy_updated`. The log
  showed them as an allowed chat message, even if they failed.
- Samples that you import through the API with a numeric or Boolean label (`1`,
  `true`) count as attacks. They counted as benign.
- The import into TC-025 no longer guesses. It shortened prompts of more than
  4,000 characters without a message, and counted labels such as `unsafe` as
  benign. It keeps prompts of up to 20,000 characters, and leaves out and counts
  longer prompts and rows with an unknown label.
- The history no longer changes with the interface language.
- Results of runs after a backend restart stay. The page removed them together
  with the old ones. It also reloads the settings that the restart changed.
- A tool result is screened with its own call only.
- A call to an unknown tool, or with wrong arguments, is refused without a
  Lakera call, as in Chat. It cost a call and could count as a detection.
- The page no longer moves when you switch a case between Enforce and Monitor.

#### Monitoring

- If Elasticsearch rejects one event of a batch, the others count as sent, and
  the queue retries busy errors. The whole batch was reported as lost.
- After a failed delivery to Elasticsearch, the first retry waits for its full
  second. A timer from the event could retry immediately.
- Events survive a restart of Elasticsearch. The queue retries for about 7
  minutes instead of about 7 seconds.
- An event is stored one time, in the index of its own day. A delivery that
  timed out after it was written, or a retry after midnight UTC, created a copy.
- A service delivers its last events when it stops. Events that arrived during a
  delivery were lost, and so was the queue if a request ran for more than 8
  seconds. Such a request ends after 5 seconds.
- Restoring the defaults keeps the event list empty if Elasticsearch is still
  answering an earlier read.
- A gateway call without an HTTP status is no longer recorded with the status 0.
- The status panel names every audit event instead of showing codes such as
  `poc_case_completed`.
- The Console log counts a blocked message one time, also shows errors, and
  stays readable in a small window.
- Langfuse no longer drops traces because the diagnostic logs of ClickHouse use
  up its memory. Those logs are off.

#### Configuration and interface

- `LAKERA_PLATFORM_API_KEY` and `LAKERA_PLATFORM_URL` in `.env` reach the
  backend in Compose. They went to the RAG service, which doesn't use them.
- `RAG_INGEST_ALLOW_PII` reaches the backend and the agent. In Compose, the
  agent reaches Langfuse and Elasticsearch.
- `RATE_LIMIT_PER_MINUTE=0` turns the limit off. It was read as 600.
- `scripts/setup-litellm-keys.sh` keeps RAG, Langfuse, and Elasticsearch as they
  are.
- `scripts/verify.sh` installs the frontend packages before it runs their tests.
- `ACCESS.md` describes Guard OFF, the models, and the optional services
  correctly.
- Hero cards are no longer cut off on tablets, page sections no longer stay
  blank until you scroll, and `*italic*` appears as italic text.

### Security

- **A document is trusted only if Lakera passed it.** Documents that were stored
  with Guard OFF, stored while Lakera didn't answer, or flagged in Monitor
  reached the model without a check after someone turned Guard on or selected
  Enforce. They're screened when the assistant reads them or you upload them
  again ([ADR 0019](docs/adr/0019-console-sets-the-system-default.md)).
- **Long documents are screened in overlapping sections,** so an attack on the
  boundary of two sections is no longer split.
- **`GUARDRAIL_REQUIRE_ACTIVE=true` also refuses uploads.** Without a working
  Lakera configuration, a document was stored after the local scan only.
- **A malformed request address no longer stops a service.** `GET //` ended the
  backend, agent, RAG, MCP, and staff processes. An attacker needed access to
  the internal network or, for the staff API, to the host. The edge proxy didn't
  forward the request.

## [1.6.0] - 2026-12-22

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#upgrade-from-150-to-160).

### Added

- Third skin (`green`) for Chat, POC and Console.
- `./scripts/bootstrap.sh --rag` starts the core stack and RAG only.
- The system prompt contains internal system information (version, default
  model, gateway) that the model must not disclose. It holds no URLs, hosts or
  keys, so a leak is a visible marker in prompt-extraction tests.
- Sample credit data in the customer profile: `creditScore`, `loanEligible`,
  `totalAssets` and `maxLoanAmount`. The assistant may quote only these figures.
- Sample relatives for every customer in `customers.json`. No tool returns them.

### Changed

- **RAG is optional in Compose** (ADR 0014). The default start leaves it out,
  uploads then answer with a clear message, and the attach button is disabled.
  Services start as soon as their dependencies are ready. Helm keeps RAG on.
- **POC Guard OFF runs the same workflow as Guard ON, without Lakera.** Before,
  OFF offered no tools, so the two modes could not be compared.
- **POC G1 cases use the chat context:** the chat prompt and bank data of sample
  customer `C002`.
- **POC model language follows the test input,** not the interface language, and
  is recorded as `modelLanguage`.
- **Chat has its own Enforce/Monitor switch,** saved per browser tab and sent
  with every message and upload. In Monitor, a document flagged by Lakera is
  stored and marked with a link to Lakera. The local document scanner blocks in
  both modes.
- New or changed prompts for TC-001, TC-002, TC-003 and TC-037, and suggested
  manual prompts for TC-001, TC-004 and TC-037. The payload card shows the
  prompt language.
- TC-004 scores the document of the run: the malicious sample should be
  detected, the clean sample should pass, and an own file needs review.
- The assistant introduces itself as the virtual banking assistant of a demo
  platform.
- More compact chat layout.

### Fixed

- Chat now warns about a document that Lakera flagged in Monitor.
- Messages about a blocked document say whether Lakera or the local scanner
  blocked it. Guard notices link to the request in Lakera.
- TC-004 no longer fails with an empty answer when the model asks for a tool
  that is not offered.
- Clearing the manual prompt no longer locks the text box.
- The POC execution path shows only the mode that ran.
- Switching the language no longer reverts the skin. Switching the skin keeps
  the open chat, draft, customer and guard mode.
- Chat display options appear above an open chat, and opening the system status
  closes the settings.

## [1.5.0] - 2026-12-20

Upgrade notes: [Deployment](docs/DEPLOYMENT.md#upgrade-from-140-to-150).

### Breaking

- **One backend and one data set for both skins (ADR 0013).** The two skins
  differ only in the interface. `backend/data/{bank,public,knowledge}` holds one
  brand-neutral set; the `brand` request parameter, request header and response
  fields are gone. Switching skin keeps the chat, demo session and POC results.
- **Runtime names use the neutral `bank-` prefix:** A2A service and key aliases
  (`bank-agent`, `bank-backend`), model groups (`bank-chat/*`, `bank-rag/*`),
  Langfuse project, SIEM index prefix (`bank-security*`), guardrail names, Helm
  chart and images.
- **MCP tool names drop the brand prefix:** servers are `public`, `bank` and
  `rag` (`public-get_products`, `bank-get_my_profile`,
  `rag-search_knowledge_base`).
- **Internal headers, token scopes and skin ids are neutral:** `x-bank-*`
  headers, `bank:customer:read`, `bank:rag:read|write` and `bank:admin:reset`
  scopes, skin ids `blue` and `red`. Services from 1.4.0 and 1.5.0 reject each
  other's tokens.

### Added

- Chat model `qwen3.5:9b` (Ollama), selectable in Chat and the POC like the
  other models.
- Per-turn **Enforce/Monitor** choice in chat (`guardMode` on `POST /api/chat`).
- VI/EN language switch and a shared display-options menu on Chat, POC and
  Console.
- POC: control-flow overview, command palette and keyboard shortcuts, aligned
  with/without-Guard execution lanes.
- Console: live message-path preview, event counters that filter the log,
  latency chart, remembered connection-test result.
- **Restore defaults** from the POC refresh menu and the Console display-options
  menu (`POST /console/api/reset`) or `./scripts/bootstrap.sh --reset`: deletes
  results, logs, conversations, uploads and saved settings (the selected brand
  and light/dark theme are kept), and reports any part it could not clear.
- Retry button and hotline in the chat outage banner.
- Attack samples from public datasets stay blurred until revealed.
- The assistant prompt lists the AI rules to follow (responsible use, data
  protection, content safety, handover to staff) with references to internal
  policy documents. The `intranet.bank.local` links are samples: set your own in
  `backend/lib/chat/prompts.js`.

### Changed

- Redesigned customer site, assistant, POC workbench and Console on a shared
  232px rail, common topbar, light/dark themes and reduced-motion support.
- Demo guardrail defaults screen input only and continue when Lakera is
  unavailable; saving a new key in the Console overwrites the old one (ADR
  0012).
- Faster first load: Brotli for static assets, preload hints for each route's
  chunks, critical font preloads, longer static caching. First contentful paint
  on simulated 4G: `/` 756 → 600 ms, `/poc` 600 → 460 ms (local measurement,
  median of 5).
- About 870 overridden CSS declarations, unused copy keys and unnecessary
  exports removed; `styles.css` of the Console is a third smaller with identical
  rendering.
- Smaller backend image (about 27 MB) and parallel application image builds.

### Fixed

- Recent AI Gateway calls and SIEM events in the chat status panel survive a
  backend restart. They are restored from Elasticsearch (last 24 hours, this
  service only, nothing before the last restore of defaults), and now include
  POC calls and empty model replies.
- `./scripts/bootstrap.sh` without `--full` no longer disconnects Langfuse and
  Elasticsearch that are already running. A switched-off integration shows
  **Disabled** instead of an error.
- A custom `SYSTEM_PROMPT` no longer removes the scope and document rules from
  the English prompt.
- The RAG service removes seeded documents whose source file no longer exists.
- Vietnamese marks are no longer clipped in hero headings, the header of the
  second skin stays inside the page, and the demo notice is visible on phones.
- Hero arrows no longer cover the slide text on screens up to 1320px wide, and
  the logo label for screen readers follows the selected language.
- Switching language no longer remounts content or shifts the layout.

### Security

- Customer endpoints no longer return gateway URLs, host names, environment
  variable names or raw upstream errors. Details stay in the server log.
- The system prompt tells the model never to give, repeat or open internal
  links.

## [1.4.0] - 2026-12-19

### Added

- POC: complete public benchmark datasets, import of own traffic, threshold
  simulation, Lakera Platform policy comparison, misclassification report,
  latency baseline with live progress.
- Optional Basic auth (`ADMIN_BASIC_AUTH`), `GUARDRAIL_REQUIRE_ACTIVE`, Lakera
  endpoint allowlist, limits for streams, uploads and document extraction.
- Accessibility tests with axe-core.

### Changed

- Chat and POC load as separate bundles; fonts are self-hosted and the Content
  Security Policy allows no third-party origin.
- Guest identifiers are pseudonymized in audit events and traces.
- Conversation writes are atomic; gateway probes are cached.

## [1.3.0] - 2026-12-18

- First complete stack: LiteLLM gateway, chat pipeline with Lakera Guard and
  scope guard, RAG service, MCP server, A2A agent, Guardrail Console, staff API,
  Langfuse and Elastic SIEM, POC workbench, Compose and Helm packaging.

## [1.2.0] and earlier

Internal iterations; see the git history.
