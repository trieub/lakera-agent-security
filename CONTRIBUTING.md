# Contributing

## Workflow

1. Create a branch from the repository default branch (`bobtail` in this repository).
2. Install and check:

   ```bash
   npm ci && npm ci --prefix backend && npm ci --prefix frontend
   npm run check
   npm run build
   ```

3. Make one focused change with a regression test. Follow the [coding standards](docs/CODING_STANDARDS.md).
4. Update the documentation and [`CHANGELOG.md`](CHANGELOG.md) in the same change.
5. Run `./scripts/verify.sh` and open a pull request. The template lists what reviewers look for.

CI (`.github/workflows/ci.yml`) runs on pull requests, pushes to `main`/`master`, and manual dispatch: production dependency audit, CycloneDX SBOMs, secret scan, lint/format, `./scripts/verify.sh`, and a release image build smoke.

Commit messages follow [Conventional Commits](https://www.conventionalcommits.org): `feat:`, `fix:`, `docs:`, `refactor:`, `test:`, `chore:`.

## Never commit

`.env`, `ACCESS.md`, API keys, real customer data or internal notes. If it happens, rotate the secret first and clean the history second.

## Reporting

- **Bug:** open an issue with steps to reproduce, expected and actual behaviour, and the version.
- **Vulnerability:** do not open an issue. Follow [`docs/SECURITY.md`](docs/SECURITY.md#6-incidents-and-disclosure).

Contributions fall under the [project license](LICENSE).
