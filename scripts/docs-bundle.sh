#!/usr/bin/env bash
# Desk's docs as Markdown, for each release and for the website (RELEASING.md, "The docs download"):
#
#   desk-docs-<version>.zip      the pages below, as they are in the repository and at the same paths, so their links to
#                                each other still work
#   desk-docs-<version>.md       the same pages in one file, each after a line naming its path
#   <each>.sha256                sha256sum's line for each of the two, which `sha256sum -c` checks
#   llms.txt, llms-full.txt      for the website: an index of the pages at the release's tag, and the one file
#
# The pages: the README, the guide, the HIG, AGENTS.md, then every other Markdown page under docs/. Not the package's own
# llms.txt, which ships in the package and which the website's llms.txt links to; not the screenshots, which aren't text.
#
# Usage: scripts/docs-bundle.sh <version> <out dir>. Run it at the release's tag: the same tree and version give the
# same files, byte for byte.
set -euo pipefail
[ $# = 2 ] || { echo "usage: $0 <version> <out dir>" >&2; exit 2; }
version=$1
out=$2
[[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || { echo "the version must be a release's, such as 0.70.0, not '$version'" >&2; exit 2; }
[ -n "$out" ] || { echo "the out dir is empty" >&2; exit 2; }
root=$(cd "$(dirname "$0")/.." && pwd)
repo=https://github.com/liberation-data/desk
raw=https://raw.githubusercontent.com/liberation-data/desk/v$version

# The pages, in reading order: these first, then the rest of docs/ by path. Each starts with its title, as "# <title>".
pages=(README.md docs/guide.md HIG.md AGENTS.md)
while IFS= read -r p; do
    [[ " ${pages[*]} " == *" $p "* ]] || pages+=("$p")
done < <(cd "$root" && find docs -type f -name '*.md' | LC_ALL=C sort)
for p in "${pages[@]}"; do
    [ -f "$root/$p" ] || { echo "$p is missing" >&2; exit 1; }
    head -n 1 "$root/$p" | grep -q '^# .' || { echo "$p doesn't start with its title (# <title>)" >&2; exit 1; }
done
# What each page is, for llms.txt; a page not named here is listed by its title alone.
declare -A about=(
    [README.md]='what Desk is and every part of it, with examples'
    [docs/guide.md]='building an app with Desk, step by step'
    [HIG.md]='how everything built on Desk looks, reads and behaves'
    [AGENTS.md]='for coding agents working on Desk or on an app built on it'
)
title() { head -n 1 "$root/$1" | sed 's/^# //'; }

mkdir -p "$out"
zip=desk-docs-$version.zip
md=desk-docs-$version.md
stage=$(mktemp -d)
trap 'rm -rf "${stage:?}"' EXIT

# The zip: each page's bytes, with a fixed time and mode and in a fixed order, and no extra fields or directory
# entries, so it is reproducible.
for p in "${pages[@]}"; do
    mkdir -p "$stage/pages/$(dirname "$p")"
    cp "$root/$p" "$stage/pages/$p"
    chmod 644 "$stage/pages/$p"
    TZ=UTC touch -d '2000-01-01 00:00:00' "$stage/pages/$p"
done
(cd "$stage/pages" && TZ=UTC zip -q -X -D "$stage/$zip" "${pages[@]}")
mv -f "$stage/$zip" "$out/$zip"

# The one file
{
    echo "# Desk $version: the docs"
    echo
    echo "Desk's documentation for version $version, in one file: each page follows a line naming its path in the"
    echo "repository at the release's tag, $repo/tree/v$version."
    for p in "${pages[@]}"; do
        echo
        echo "---"
        echo
        echo "Page: $p"
        echo
        cat "$root/$p"
    done
} > "$out/$md"

(cd "$out" && sha256sum "$zip" > "$zip.sha256" && sha256sum "$md" > "$md.sha256")

# llms.txt (llmstxt.org): what Desk is, then a link to each page as Markdown, at the tag
{
    echo "# Desk"
    echo
    echo "> A desktop environment for React apps: windows, a dock, menus and commands, controls, tours and setup"
    echo "> assistants. The npm package is @liberation-data/desk."
    echo
    echo "These are the docs of Desk $version. All of them in one file: llms-full.txt, beside this one, or"
    echo "$repo/releases/download/v$version/$md; as a zip of Markdown files:"
    echo "$repo/releases/download/v$version/$zip."
    echo
    echo "## Docs"
    echo
    for p in "${pages[@]}"; do
        echo "- [$(title "$p")]($raw/$p)${about[$p]:+: ${about[$p]}}"
    done
    echo
    echo "## Optional"
    echo
    echo "- [The package's llms.txt]($raw/llms.txt): the whole public API in one file, for a coding agent"
} > "$out/llms.txt"
cp "$out/$md" "$out/llms-full.txt"
