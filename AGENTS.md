# AGENTS.md

Repository agent guidance lives in [`CLAUDE.md`](CLAUDE.md) and [`docs/CODING_STANDARDS.md`](docs/CODING_STANDARDS.md). Follow the same engineering, security, verification, and documentation standards regardless of agent tooling.

Start with `README.md`, `docs/ARCHITECTURE.md`, `docs/CODING_STANDARDS.md`, `docs/SECURITY.md`, and `docs/adr/`. Current branch: `bobtail`.

Key commands: `npm run lint`, `npm run format:check`, `npm run test:frontend`, `cd backend && npm test`, `npm run check`, `npm run build`, `./scripts/verify.sh` (`--docker` also builds the three application images).

Never commit `.env`, `ACCESS.md`, secrets, real customer data or internal notes. Update `CHANGELOG.md`, affected docs and an ADR when a change alters behaviour, packaging, security or architecture.
