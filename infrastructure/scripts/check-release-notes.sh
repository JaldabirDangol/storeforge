#!/usr/bin/env bash
# Checks a release notes file in docs/releases/ (roadmap task 32). CI runs it on every
# pull request (.github/workflows/ci.yml) and package-release.sh runs it before it packs
# docs/releases/<version>.md into a release. Format and workflow: docs/releases/README.md.
#
# Usage: infrastructure/scripts/check-release-notes.sh <notes-file> [--version <v>]
#          [--journal <path>] [--format-only]
#   notes-file     docs/releases/<version>.md, or docs/releases/next.md
#   --version <v>  the front matter's version must be exactly <v>
#   --journal <p>  drizzle journal to read migration tags from
#                  (default: packages/db/migrations/meta/_journal.json in this repository)
#   --format-only  check the front matter and headings only, not migration coverage
#
# Format checks:
#   - front matter between two '---' lines with exactly the keys version, date,
#     upgrade_from and migrations, each once, as 'key: value';
#   - version is semver and equals the file name (<version>.md), or 'next' in next.md;
#   - date is YYYY-MM-DD, or 'unreleased' in next.md;
#   - upgrade_from is semver or 'any'; migrations is none, additive or not-additive;
#   - the level-2 headings are exactly, in this order: Before you upgrade, Settings (.env),
#     Database changes, What's new, Fixes; none of them is empty.
#
# Migration coverage (skipped with --format-only): a migration is released once a
# bullet "- `<tag>`: ..." under "## Database changes" in another <version>.md in the
# same folder lists it. Every journal tag not yet released must be listed in this file;
# a tag listed here must be in the journal and must not be listed by another release;
# migrations: none means no new migrations and none listed.
#
# Exit codes: 0 OK, 64 usage error, 65 problems found (one per line on stderr),
# 66 a file is missing, 69 no jq or node to read the journal.

set -euo pipefail

usage() {
  echo "usage: $0 <notes-file> [--version <v>] [--journal <path>] [--format-only]" >&2
  exit 64
}

notes=""
want_version=""
journal=""
format_only=false
while [[ $# -gt 0 ]]; do
  case "$1" in
    --version)
      [[ $# -ge 2 && -n "$2" ]] || usage
      want_version="$2"
      shift 2
      ;;
    --journal)
      [[ $# -ge 2 && -n "$2" ]] || usage
      journal="$2"
      shift 2
      ;;
    --format-only)
      format_only=true
      shift
      ;;
    -*) usage ;;
    *)
      [[ -z "$notes" ]] || usage
      notes="$1"
      shift
      ;;
  esac
done
[[ -n "$notes" ]] || usage

script_dir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
repo_root="$(cd -- "$script_dir/../.." && pwd)"
journal="${journal:-$repo_root/packages/db/migrations/meta/_journal.json}"

if [[ ! -f "$notes" ]]; then
  echo "check-release-notes: no such file: $notes" >&2
  exit 66
fi

# Same rule as package-release.sh: semver without a leading v or +build metadata.
semver_re='^(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)\.(0|[1-9][0-9]*)(-[0-9A-Za-z-]+(\.[0-9A-Za-z-]+)*)?$'
date_re='^[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$'

problems=()
problem() { problems+=("$notes: $1"); }

# Reads one notes file and prints one record per line:
#   KEY <key> <value>        a front matter line
#   BADFM <line no> <text>   a front matter line that is not 'key: value'
#   NOFM / UNCLOSED          the front matter is missing or never closed
#   HEAD <heading>           a level-2 heading outside code blocks
#   EMPTY <heading>          a level-2 section with no text
#   TAG <tag>                a migration bullet under "## Database changes"
parse() {
  awk '
    { sub(/\r$/, "") }
    NR == 1 {
      if ($0 != "---") { print "NOFM"; infm = 0; body = 1 } else { infm = 1; next }
    }
    infm {
      if ($0 == "---") { infm = 0; body = 1; next }
      if (match($0, /^[a-z_]+: /)) {
        key = substr($0, 1, RLENGTH - 2)
        value = substr($0, RLENGTH + 1)
        sub(/[ \t]+$/, "", value)
        print "KEY " key " " value
      } else {
        print "BADFM " NR " " $0
      }
      next
    }
    /^[ \t]*(```|~~~)/ { fence = !fence; if (section != "") filled = 1; next }
    !fence && /^## / {
      if (section != "" && !filled) print "EMPTY " section
      section = substr($0, 4); sub(/[ \t]+$/, "", section)
      filled = 0
      print "HEAD " section
      next
    }
    section != "" && /[^ \t]/ { filled = 1 }
    !fence && section == "Database changes" && match($0, /^[ \t]*[-*] `[^`]+`/) {
      tag = substr($0, RSTART, RLENGTH)
      sub(/^[ \t]*[-*] `/, "", tag); sub(/`$/, "", tag)
      print "TAG " tag
    }
    END {
      if (infm) print "UNCLOSED"
      if (section != "" && !filled) print "EMPTY " section
    }
  ' "$1"
}

base="$(basename -- "$notes")"
stem="${base%.md}"
is_next=false
if [[ "$base" == next.md ]]; then
  is_next=true
elif [[ "$base" != *.md || ! "$stem" =~ $semver_re ]]; then
  problem "file name must be <version>.md (for example 0.1.0.md) or next.md"
fi

# Plain variables and newline-separated lists rather than arrays of arrays, so this runs
# on the bash 3.2 that macOS ships.
seen_keys=""
fm_version="" fm_date="" fm_upgrade_from="" fm_migrations=""
headings=""
listed=""
while IFS= read -r record; do
  kind="${record%% *}"
  rest="${record#* }"
  case "$kind" in
    NOFM) problem "must start with front matter: a line '---', the four keys, then '---'" ;;
    UNCLOSED) problem "front matter is not closed by a line '---'" ;;
    BADFM) problem "front matter line ${rest%% *} is not 'key: value': ${rest#* }" ;;
    KEY)
      key="${rest%% *}"
      value="${rest#* }"
      [[ "$value" == "$rest" ]] && value=""
      case "$key" in
        version | date | upgrade_from | migrations)
          if grep -qxF -- "$key" <<<"$seen_keys"; then
            problem "front matter key '$key' appears more than once"
          fi
          seen_keys+="$key"$'\n'
          printf -v "fm_$key" '%s' "$value"
          ;;
        *) problem "unknown front matter key '$key' (allowed: version, date, upgrade_from, migrations)" ;;
      esac
      ;;
    HEAD) headings+="## $rest; " ;;
    EMPTY) problem "section '## $rest' is empty (write 'None.' if there is nothing to say)" ;;
    TAG) listed+="$rest"$'\n' ;;
  esac
done < <(parse "$notes")

has_key() { grep -qxF -- "$1" <<<"$seen_keys"; }
for key in version date upgrade_from migrations; do
  has_key "$key" || problem "front matter is missing '$key'"
done

if has_key version; then
  if $is_next; then
    [[ "$fm_version" == next ]] || problem "version must be 'next' in next.md, got '$fm_version'"
  elif [[ ! "$fm_version" =~ $semver_re ]]; then
    problem "version must be semver without a leading v (0.1.0, 1.2.3-rc.1), got '$fm_version'"
  elif [[ "$fm_version" != "$stem" ]]; then
    problem "version '$fm_version' does not match the file name $base"
  fi
  if [[ -n "$want_version" && "$fm_version" != "$want_version" ]]; then
    problem "version is '$fm_version' but --version asked for '$want_version'"
  fi
fi
if has_key date; then
  if $is_next; then
    [[ "$fm_date" == unreleased ]] || problem "date must be 'unreleased' in next.md, got '$fm_date'"
  elif [[ ! "$fm_date" =~ $date_re ]]; then
    problem "date must be YYYY-MM-DD, got '$fm_date'"
  fi
fi
if has_key upgrade_from; then
  if [[ "$fm_upgrade_from" != any && ! "$fm_upgrade_from" =~ $semver_re ]]; then
    problem "upgrade_from must be a version like 0.1.0 or 'any', got '$fm_upgrade_from'"
  fi
fi
if has_key migrations; then
  case "$fm_migrations" in
    none | additive | not-additive) ;;
    *) problem "migrations must be none, additive or not-additive, got '$fm_migrations'" ;;
  esac
fi

expected="## Before you upgrade; ## Settings (.env); ## Database changes; ## What's new; ## Fixes; "
if [[ "$headings" != "$expected" ]]; then
  problem "level-2 headings must be exactly, in this order: ${expected%; }"
  problem "found: $(if [[ -n "$headings" ]]; then echo "${headings%; }"; else echo none; fi)"
fi

count_lines() { if [[ -z "$1" ]]; then echo 0; else printf '%s' "$1" | grep -c ''; fi; }
while IFS= read -r tag; do
  [[ -n "$tag" ]] && problem "migration \`$tag\` is listed more than once"
done < <(printf '%s' "$listed" | sort | uniq -d)
listed_count="$(count_lines "$listed")"

new_tags=""
if ! $format_only; then
  if [[ ! -f "$journal" ]]; then
    echo "check-release-notes: no migration journal at $journal" >&2
    exit 66
  fi
  if command -v jq >/dev/null 2>&1; then
    journal_tags="$(jq -r '.entries[].tag' "$journal")"
  elif command -v node >/dev/null 2>&1; then
    journal_tags="$(node -e '
      const j = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
      for (const e of j.entries) console.log(e.tag);
    ' "$journal")"
  else
    echo "check-release-notes: jq or node is needed to read $journal" >&2
    exit 69
  fi
  journal_tags+=$'\n'

  # "<tag> <file>" for every migration another versioned release already lists.
  released=""
  notes_dir="$(cd -- "$(dirname -- "$notes")" && pwd)"
  shopt -s nullglob
  for other in "$notes_dir"/*.md; do
    other_base="$(basename -- "$other")"
    [[ "$other_base" == "$base" ]] && continue
    [[ "${other_base%.md}" =~ $semver_re ]] || continue
    while IFS= read -r record; do
      [[ "$record" == "TAG "* ]] && released+="${record#TAG } $other_base"$'\n'
    done < <(parse "$other")
  done
  shopt -u nullglob
  released_in() { awk -v t="$1" '$1 == t { print $2; exit }' <<<"$released"; }

  while IFS= read -r tag; do
    [[ -n "$tag" ]] || continue
    [[ -n "$(released_in "$tag")" ]] && continue
    new_tags+="$tag"$'\n'
    if ! grep -qxF -- "$tag" <<<"$listed"; then
      problem "migration \`$tag\` is new since the last release but not listed under '## Database changes'"
    fi
  done <<<"$journal_tags"
  new_count="$(count_lines "$new_tags")"

  while IFS= read -r tag; do
    [[ -n "$tag" ]] || continue
    if ! grep -qxF -- "$tag" <<<"$journal_tags"; then
      problem "migration \`$tag\` is listed but is not in $(basename -- "$journal")"
    elif [[ -n "$(released_in "$tag")" ]]; then
      problem "migration \`$tag\` was already released in $(released_in "$tag")"
    fi
  done <<<"$listed"

  if has_key migrations; then
    if [[ "$fm_migrations" == none ]]; then
      if [[ "$new_count" -gt 0 ]]; then
        problem "migrations is 'none' but $new_count migration(s) are new since the last release"
      fi
      if [[ "$listed_count" -gt 0 ]]; then
        problem "migrations is 'none' but '## Database changes' lists $listed_count migration(s)"
      fi
    elif [[ "$new_count" -eq 0 ]]; then
      problem "migrations is '$fm_migrations' but no migration is new since the last release; use 'none'"
    fi
  fi
fi

if [[ ${#problems[@]} -gt 0 ]]; then
  printf 'check-release-notes: %s\n' "${problems[@]}" >&2
  exit 65
fi
if $format_only; then
  echo "check-release-notes: $notes OK (format only)"
else
  echo "check-release-notes: $notes OK ($new_count new migration(s) listed)"
fi
