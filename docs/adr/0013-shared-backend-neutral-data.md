# ADR 0013: One backend and one neutral data set for every skin

- **Status:** Accepted
- **Date:** 2026-12-20

## Context

The two bank skins had separate demo data, prompts, knowledge bases and scoping, selected by a `brand` value carried through every API, token and store. The two data sets were near copies, every change had to be made twice, and a missing `brand` silently fell back to the first bank.

## Decision

- The backend has no notion of brand. One data set, tool set, prompt, knowledge base and POC catalog serve every client, worded without bank names, apps or hotlines.
- The skin is a presentation preference in the frontend and console (`bank-demo-brand`, ids `blue`, `red`, `green`): colours, logo, marketing copy, assistant display name and hotline. Adding another skin only adds presentation assets, never a backend branch or data set.
- Access control is unchanged: conversations and documents stay scoped by customer, guest capability or `a2a`, plus conversationId.
- The knowledge-base seeder deletes seeded (`kb-*`, public) documents whose source file is gone.

## Consequences

- Switching skin keeps the demo session, chat history and POC results.
- The assistant answers with neutral product names and figures, which can differ from the marketing cards of a skin.
- Serving banks with genuinely different data needs separate deployments, not a request parameter.
