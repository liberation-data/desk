#!/usr/bin/env bash
# Desk's docs as Markdown, for each release and for the website (RELEASING.md, "The docs download"):
#
#   desk-docs-<version>.zip      the pages below, as they are in the repository and at the same paths, so their links to
#                                each other still work
#   desk-docs-<version>.md       the same pages in one file, each after a line naming its path
#   <each>.sha256                sha256sum's line for each of the two, which `sha256sum -c` checks
#   llms.txt, llms-full.txt,     for the website: an index of the pages at the release's tag, the one file, and the zip
#   docs.zip                     again, under the names liberation-data.com/docs-for-machines/ gives them
#
# The pages: the README, the guide, the HIG, AGENTS.md, then every other Markdown page under docs/. Not the package's own
# llms.txt, which ships in the package and which the website's llms.txt links to; not the screenshots, which aren't text.
# The pages link the screenshots at main, so GitHub and npm show the latest; here those links, and any other to a file
# at main, are at the release's tag instead, so the docs show that release's screenshots. Otherwise the pages are as
# the repository has them.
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
# A link to a file at main, as sed matches it: the dots are dots.
raw_main='https://raw\.githubusercontent\.com/liberation-data/desk/main/'

# The pages, in reading order: these first, then the rest of docs/ by path. Each starts with its title, as "# <title>".
# Only the files git tracks, as a tag holds, so nothing local finds its way in. So it needs this repository's own
# checkout: in a tree without one, or inside another repository, ls-files would find no page under docs/.
git -C "$root" ls-files --error-unmatch -- README.md > /dev/null 2>&1 \
    || { echo "$root isn't a checkout of the repository: run it in a checkout, such as at the release's tag" >&2; exit 1; }
pages=(README.md docs/guide.md HIG.md AGENTS.md)
while IFS= read -r -d '' p; do
    [ "$p" = docs/guide.md ] || pages+=("$p")
done < <(git -C "$root" ls-files -z -- 'docs/*.md')
for p in "${pages[@]}"; do
    [ -f "$root/$p" ] || { echo "$p is missing" >&2; exit 1; }
    head -n 1 "$root/$p" | grep -q '^# .' || { echo "$p doesn't start with its title (# <title>)" >&2; exit 1; }
done
# What each page is, for llms.txt; a page not named here is listed by its title alone.
# (A case, not an associative array: macOS's bash is 3.2.)
about() {
    case $1 in
        README.md) echo ': what Desk is and every part of it, with examples' ;;
        docs/guide.md) echo ': building an app with Desk, step by step' ;;
        HIG.md) echo ': how everything built on Desk looks, reads and behaves' ;;
        AGENTS.md) echo ': for coding agents working on Desk or on an app built on it' ;;
    esac
}
title() { head -n 1 "$root/$1" | sed 's/^# //'; }
# sha256sum's line; macOS has shasum, which writes the same.
sha256() { if command -v sha256sum > /dev/null; then sha256sum "$1"; else shasum -a 256 "$1"; fi; }

mkdir -p "$out"
zip=desk-docs-$version.zip
md=desk-docs-$version.md
stage=$(mktemp -d)
trap 'rm -rf "${stage:?}"' EXIT

# The pages, their links to files at main moved to the tag. The zip: each page's bytes, with a fixed time and mode and
# in a fixed order, and no extra fields or directory entries, so it is reproducible.
for p in "${pages[@]}"; do
    mkdir -p "$stage/pages/$(dirname "$p")"
    sed "s#$raw_main#$raw/#g" "$root/$p" > "$stage/pages/$p"
    chmod 644 "$stage/pages/$p"
    TZ=UTC touch -t 200001010000.00 "$stage/pages/$p"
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
        cat "$stage/pages/$p"
        # A page without a final newline would otherwise run its last line into the next "---", a heading.
        [ -z "$(tail -c 1 "$stage/pages/$p")" ] || echo
    done
} > "$out/$md"

(cd "$out" && sha256 "$zip" > "$zip.sha256" && sha256 "$md" > "$md.sha256")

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
        echo "- [$(title "$p")]($raw/${p// /%20})$(about "$p")"
    done
    echo
    echo "## Optional"
    echo
    echo "- [The package's llms.txt]($raw/llms.txt): the whole public API in one file, for a coding agent"
} > "$out/llms.txt"
cp "$out/$md" "$out/llms-full.txt"
cp "$out/$zip" "$out/docs.zip"
