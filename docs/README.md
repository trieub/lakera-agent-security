# Documentation

| Document | Answers |
|---|---|
| [Architecture](ARCHITECTURE.md) | What are the parts, how do they work together, what are the limits? |
| [Deployment](DEPLOYMENT.md) | How do I install, configure and upgrade it? |
| [Operations](OPERATIONS.md) | How do I check, back up, reset and repair it? |
| [Security](SECURITY.md) | What protects it, and what is missing for production? |
| [POC workbench](POC.md) | How do I run the evaluation and read the results? |
| [API](API.md) | Which endpoints exist, and what do they accept and return? |
| [Coding standards](CODING_STANDARDS.md) | What does a change have to meet? |
| [Decisions](adr/README.md) | Why was it built this way? |

New here? Start with the [project README](../README.md) and the architecture, then open the document for your task.

## Keep it accurate

- Describe the current code. Replace outdated text instead of adding to it; history belongs in the [changelog](../CHANGELOG.md).
- State each fact once and link to it from elsewhere.
- Change the document in the same commit as the code.
- Record decisions that are expensive to reverse as an [ADR](adr/README.md).
- The files in `backend/data/knowledge` and `backend/data/poc/documents` are application data, not documentation. Editing them changes the assistant's answers and test results, and the facts in them must match the rest of `backend/data`.
