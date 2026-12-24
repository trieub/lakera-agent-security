# Contributing

This guide explains how to propose a change to Bank AI Guardrail. Contributions
are covered by the [project license](LICENSE).

## Before you begin

Install Node.js 22.18 or later, then install the dependencies and make sure that
all checks pass:

```bash
npm ci && npm ci --prefix backend && npm ci --prefix frontend
npm run check
```

## Make a change

1. Create a branch from `main`.
2. Make one focused change that follows the
   [coding standards](docs/CODING_STANDARDS.md).
3. Add a test that fails without your change.
4. Update the affected documents and the [changelog](CHANGELOG.md).
5. Run the release gate:

   ```bash
   ./scripts/verify.sh
   ```

6. Commit your change with a
   [Conventional Commits](https://www.conventionalcommits.org) message that
   starts with `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, or `chore:`.
7. Open a pull request.

## Continuous integration

Continuous integration (CI) runs on pull requests, on pushes to `main`, and when
you start it manually. A push to another branch doesn't start it.

CI does the following:

- Audits the production dependencies.
- Generates a software bill of materials (SBOM).
- Scans for committed secrets.
- Runs `./scripts/verify.sh`.
- Builds the three application images.

## Protect secrets and customer data

Never commit `.env`, `ACCESS.md`, API keys, real customer data, or real internal
notes. If you commit a secret by mistake, rotate the secret first, and then
remove it from the Git history.

## Report a problem

- **Bug:** open an issue. Include the version, the steps to reproduce the
  problem, the expected behavior, and the actual behavior.
- **Vulnerability:** don't open an issue. Follow
  [Report a vulnerability](docs/SECURITY.md#report-a-vulnerability).
