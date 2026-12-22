# Documentation

Version 1.6.0 (release candidate) · Owner: Bank Platform Team · Classification: Internal

The documents describe the code of release 1.6.0 (see [`../CHANGELOG.md`](../CHANGELOG.md)): optional RAG in the Compose startup, chat uploads following the chat Enforce/Monitor switch with Lakera trace links, POC Guard OFF through LiteLLM without Lakera, G1 cases in the Chat context and model language that follows the test input.

| Document | Answers |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | What are the parts, how do they work together, what are the limits? |
| [`API.md`](API.md) | Which endpoints exist and what do they accept and return? |
| [`DEPLOYMENT.md`](DEPLOYMENT.md) | How do I install, configure and upgrade it? |
| [`OPERATIONS.md`](OPERATIONS.md) | How do I monitor, back up, reset and repair it? |
| [`SECURITY.md`](SECURITY.md) | What protects it, and what is missing for production? |
| [`POC.md`](POC.md) | How do I run the evaluation and read the results? |
| [`CODING_STANDARDS.md`](CODING_STANDARDS.md) | What does a change have to meet? |
| [`adr/`](adr/README.md) | Why was it built this way? |

Suggested order: [project README](../README.md), architecture, then the document for your task.

## Keeping it accurate

- Documents describe the current code. Remove outdated text instead of adding to it.
- State each fact once and link to it from elsewhere.
- Update with the code: API changes in `API.md`, controls in `SECURITY.md`, settings in `DEPLOYMENT.md` and `.env.example`, visible changes in [`../CHANGELOG.md`](../CHANGELOG.md).
- Record decisions that are expensive to reverse as an [ADR](adr/README.md).
- Doc headers and chart/docs version references match `package.json`/`Chart.yaml` (`1.6.0`) until the next release bump.
