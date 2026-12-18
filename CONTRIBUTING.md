# Contributing to storeforge

## Branches and pull requests

1. Branch from `main`: `feat/catalog-variants`, `fix/cart-total-rounding`, `chore/bump-drizzle`.
2. Keep a pull request to one change. Small pull requests get reviewed and merged faster.
3. Before you push, run the same checks as CI:
   ```sh
   bun install --frozen-lockfile
   bun run format:check
   bunx turbo run build typecheck lint test
   ```
4. Open the pull request against `main`. Describe what changed and why, and how you tested it. Link the plan in `docs/` it follows, or say which plan it changes.
5. CI must be green: format, build, typecheck, lint and tests (against PostgreSQL 18), migrations on an empty database with the RLS audit, generated-file checks, compose and Caddy checks, the audit job (OSV-Scanner, gitleaks) and both Docker image builds. Fill in the pull request template, including its code quality checklist.
6. Squash-merge. The squash commit message follows the commit rules below.

Never commit secrets: no `.env` files, keys or passwords. `.env.example` holds placeholders only.

## Commit messages

[Conventional Commits](https://www.conventionalcommits.org/):

```text
<type>(<scope>): <summary in the imperative, lower case, no full stop>
```

- Types: `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `build`, `ci`, `chore`, `revert`.
- Scope: the workspace or module, for example `api`, `web`, `db`, `catalog`, `orders`, `infra`.
- Breaking changes: add `!` after the type or scope and explain in a `BREAKING CHANGE:` footer.

Examples: `feat(catalog): add product variants`, `fix(db): keep tenant setting transaction-local`, `ci: build Docker images on pull requests`.

## Dependencies

- Pin exact versions: `"zod": "4.6.7"`, never `^4.6.7` or `~4.6.7`. Check the current version with `npm view <package> version`.
- Workspace packages depend on each other with `workspace:*`.
- Commit `bun.lock` with every dependency change. CI installs with `--frozen-lockfile`.
- Prefer a well-known, maintained package, and add one only when it removes real work. Say why in the pull request.
- Docker base images are pinned by version tag in the Dockerfiles and by digest in the release workflow. GitHub Actions are pinned to full commit SHAs with the version in a comment.

## Tests

Every module ships with tests in the same pull request:

- **Unit tests** for its services and pure logic (Vitest).
- **Integration tests** for its HTTP endpoints against a real PostgreSQL (Supertest), using the real database roles, not a superuser.
- **Cross-tenant tests** for every tenant table and endpoint: data written for store A is invisible to store B, and writes, updates and deletes that name store A's ids from store B change nothing. Reads, list endpoints, search, exports and background jobs are all covered.
- **Migration tests** when a migration changes data: compare row counts before and after.

A bug fix starts with a test that fails without the fix.

## Code rules

- The API is the only database client. Only `apps/api` imports `packages/db`.
- Each API module exposes one public service; other modules import only that, never another module's tables or internals.
- Every tenant query runs inside the tenant-scoped transaction. Never use session-level `SET` or `set_config(..., false)`.
- Money is integers in minor units with a currency code. No floating point in prices.
- All SQL is parameterised. No SQL built from input.
