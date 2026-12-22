# Release notes

Every release ships hand-written release notes. They live here, one file per release, in a fixed format that `infrastructure/scripts/check-release-notes.sh` checks in CI and again when the release package is built. The package carries the release's file as `RELEASE-NOTES.md`, and the GitHub release page shows the same text.

- `<version>.md` (for example `0.1.0.md`): the notes of a published release. Never change one after its tag is pushed, except to fix a typo.
- `next.md`: the notes being collected for the next release.

## When you merge a change

Add it to `next.md` in the same pull request:

- **Every new migration** gets a bullet under `## Database changes` that starts with its tag in backticks, the `tag` value in `packages/db/migrations/meta/_journal.json`: ``- `0027_example`: what it does``. CI fails when a migration in the journal is in no release notes yet and missing from `next.md`.
- Set `migrations:` in the front matter: `none` when the release has no new migration, `additive` when every new migration follows the expand-then-contract rules in [../deployment/upgrades.md](../deployment/upgrades.md#migration-rules-expand-then-contract), `not-additive` when any does not (for example it drops or renames a column). A not-additive migration also gets a line under `## Before you upgrade` saying what it removes, and `upgrade_from` must be a version that already stopped using it.
- **New or changed `.env` variables** go under `## Settings (.env)`: the name, whether it is required, and its default.
- Manual steps an operator must take go under `## Before you upgrade`; features under `## What's new`; bug and security fixes under `## Fixes`.

Check your edit with:

```bash
infrastructure/scripts/check-release-notes.sh docs/releases/next.md
```

## At release time

1. Rename `next.md` to `<version>.md` (`git mv`, so the history follows the file). Do not copy it: a migration listed in both files counts as already released, and the check fails.
2. In the front matter, set `version` to the version (no leading `v`), `date` to the release day (`YYYY-MM-DD`), and `upgrade_from` to the oldest version that can upgrade straight to this one (`any` while every migration ever released is additive).
3. Start a fresh `next.md` from the template below.
4. Run `infrastructure/scripts/check-release-notes.sh docs/releases/<version>.md --version <version>` and `infrastructure/scripts/check-release-notes.sh docs/releases/next.md`.
5. Merge to main, then push the tag: `git tag v<version> && git push origin v<version>`. The release workflow refuses to package a version without its notes.

## Format

The front matter has exactly these four keys, one per line, in this form:

| Key            | Value                                                                            |
| -------------- | -------------------------------------------------------------------------------- |
| `version`      | the version without the leading `v` (`0.1.0`, `1.2.0-rc.1`); `next` in `next.md` |
| `date`         | release day as `YYYY-MM-DD`; `unreleased` in `next.md`                           |
| `upgrade_from` | oldest version that can upgrade straight to this one, or `any`                   |
| `migrations`   | `none`, `additive` or `not-additive`                                             |

The body starts straight after the front matter (the GitHub release page already has a title) and has exactly these level-2 headings, in this order, none of them empty (write `None.` when there is nothing to say): `## Before you upgrade`, `## Settings (.env)`, `## Database changes`, `## What's new`, `## Fixes`. Level-3 headings inside a section are fine.

## Template

```markdown
---
version: next
date: unreleased
upgrade_from: 0.1.0
migrations: none
---

## Before you upgrade

None.

## Settings (.env)

None.

## Database changes

None.

## What's new

None.

## Fixes

None.
```

Set `upgrade_from` to the release you just cut, unless every migration so far is additive and `any` still holds.
