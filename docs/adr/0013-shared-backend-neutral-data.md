# ADR 0013: One backend and one neutral data set for every skin

- **Status:** Accepted
- **Date:** 2026-12-20
- **Code:** `backend/data/`, `frontend/src/lib/brand.ts`,
  `backend/test/shared-data.test.js`

## Context

The two bank skins had separate data, prompts and knowledge bases, selected by a
`brand` value in every API, token and store. The data sets were almost the same,
every change had to be made twice, and a missing `brand` silently selected the
first bank.

## Decision

- The backend does not know about brands. One data set, prompt, tool set,
  knowledge base and POC catalog serve everyone, without bank names.
- A skin (`blue`, `red`, `green`) is a preference in the browser. It controls
  colors, logo, marketing text, assistant name and hotline. A new skin adds only
  presentation files.
- Access control does not change: owner plus conversation ID.
- The knowledge base removes seeded documents whose source file no longer
  exists.

## Consequences

- Switching the skin keeps the session, chat and POC results.
- The assistant uses neutral product names and figures, which can differ from a
  skin's marketing text.
- Banks with really different data need separate deployments.

## Addendum: one assistant name (2026-12-23)

The assistant is called Wood AI in every skin. The name stays a field of the
skin, so a new skin can still choose its own.

## Addendum: the website shows the catalog (2026-12-24)

The consequence that figures can differ from a skin's marketing text no longer
holds for credit cards and promotions: a visitor could read one term on the page
and get another one from the assistant. Every skin now shows the four cards of
the catalog with their real terms. Colors, card images and slogans still belong
to the skin. `brand.test.mjs` compares the cards with `backend/data`, and
`sample-data.test.js` compares the files of `backend/data` with each other.
