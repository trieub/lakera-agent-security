# Contributing

## Make a change

1. Branch from `bobtail`, the default branch.
2. Install the dependencies and confirm that everything passes:

   ```bash
   npm ci && npm ci --prefix backend && npm ci --prefix frontend
   npm run check
   ```

3. Make one focused change with a test that fails without it. Follow the [coding standards](docs/CODING_STANDARDS.md).
4. Update the affected documents and the [changelog](CHANGELOG.md) in the same change.
5. Run `./scripts/verify.sh`, then open a pull request.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.

## Continuous integration

CI runs on every pull request, on pushes to `main` or `master`, and on manual dispatch. **A direct push to `bobtail` does not start it**, so run `./scripts/verify.sh` locally or open a pull request.

It audits production dependencies, generates SBOMs, looks for committed secrets, runs `./scripts/verify.sh` and builds the three application images.

## Never commit

`.env`, `ACCESS.md`, API keys, real customer data or real internal notes. If it happens, rotate the secret first and clean the history second.

## Report a problem

- **Bug:** open an issue with the version, steps to reproduce, and expected and actual behaviour.
- **Vulnerability:** do not open an issue. Follow [Incidents and disclosure](docs/SECURITY.md#6-incidents-and-disclosure).

Contributions fall under the [project license](LICENSE).
