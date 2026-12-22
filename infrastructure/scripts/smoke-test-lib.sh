#!/usr/bin/env bash
# Shared by smoke-test-production.sh, smoke-test-upgrade.sh and restore-drill.sh: packages
# a release for a test version. Source it; it is not run on its own.
#
# package-release.sh refuses a version without valid release notes (docs/releases/), and a
# test version has none in the repository. smoke_package therefore runs package-release.sh
# on a copy of the files it reads, with notes written for the test version, so the real
# docs/releases/ folder is never touched and the real checks still run.
#
#   smoke_skeleton <work-dir>
#       copies what package-release.sh reads into <work-dir>/repo
#   smoke_package <work-dir> <version> <owner> <upgrade_from> <migrations: none|additive> [all]
#       writes the notes for <version> and builds <work-dir>/out/storeforge-<version>.tar.gz.
#       "all" lists every migration of the journal under "Database changes" (the first
#       release of a series); without it the notes list none and need migrations: none.

smoke_skeleton() {
  local work="$1" root
  root="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)"
  mkdir -p "$work/skeleton/packages/db" "$work/skeleton/docs/releases"
  cp -R "$root/infrastructure" "$work/skeleton/"
  cp -R "$root/packages/db/sql" "$root/packages/db/migrations" "$work/skeleton/packages/db/"
  cp "$root/.env.example" "$root/CHANGELOG.md" "$work/skeleton/"
}

smoke_package() {
  local work="$1" version="$2" owner="$3" from="$4" kind="$5" all="${6:-}" tags="" list="None."
  if [[ "$all" == all ]]; then
    tags="$(sed -n 's/.*"tag": *"\([^"]*\)".*/\1/p' "$work/skeleton/packages/db/migrations/meta/_journal.json")"
    # shellcheck disable=SC2016,SC2086 # literal backticks; one bullet per tag
    list="$(printf -- '- `%s`: test\n' $tags)"
  fi
  {
    printf -- '---\nversion: %s\ndate: 2026-01-01\nupgrade_from: %s\nmigrations: %s\n---\n\n' "$version" "$from" "$kind"
    printf '## Before you upgrade\n\nNothing (smoke test).\n\n## Settings (.env)\n\nNone.\n\n'
    printf '## Database changes\n\n%s\n\n' "$list"
    printf "## What's new\n\nSmoke test release.\n\n## Fixes\n\nNone.\n"
  } >"$work/skeleton/docs/releases/$version.md"
  "$work/skeleton/infrastructure/scripts/package-release.sh" "$version" "$owner" "$work/out" >/dev/null
  tar -xzf "$work/out/storeforge-$version.tar.gz" -C "$work"
}
