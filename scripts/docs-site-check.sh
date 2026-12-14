#!/usr/bin/env bash
# The website's docs download, its llms.txt and its llms-full.txt are the same release's (website/README.md).
#
#   scripts/docs-site-check.sh website/dist     # after `npm run build` in website/
#
# Reads <dir>/index.html, <dir>/llms.txt and <dir>/llms-full.txt. The release is the one llms.txt names. The page must
# link that release's zip, one file and release page, and llms.txt and llms-full.txt; and nothing in the page or in
# llms.txt may name another release: no other desk-docs-<version>, releases/download/v<version>, releases/tag/v<version>,
# /v<version> (a link at a tag, such as llms.txt's to each page) or "Desk <version>". Versions are compared as fixed
# strings, never as patterns.
set -euo pipefail
[ $# = 1 ] || { echo "usage: $0 <built site dir>" >&2; exit 2; }
dir=$1
page=$dir/index.html
for f in "$page" "$dir/llms.txt" "$dir/llms-full.txt"; do
    [ -s "$f" ] || { echo "$f is missing or empty"; exit 1; }
done

v=$(sed -n 's/^These are the docs of Desk \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)\. .*/\1/p' "$dir/llms.txt")
[ "$(printf '%s' "$v" | grep -c .)" = 1 ] || { echo "llms.txt names no release, or more than one: '$v'"; exit 1; }
head -n 1 "$dir/llms-full.txt" | grep -qxF "# Desk $v: the docs" \
    || { echo "llms-full.txt isn't $v's: $(head -n 1 "$dir/llms-full.txt")"; exit 1; }

repo=https://github.com/liberation-data/desk
failed=
# The site is served under /desk/ (website/astro.config.mjs), and its llms.txt beside the page.
for want in "$repo/releases/download/v$v/desk-docs-$v.zip" "$repo/releases/download/v$v/desk-docs-$v.md" \
    "$repo/releases/tag/v$v" /desk/llms.txt /desk/llms-full.txt; do
    grep -qF "href=\"$want\"" "$page" || { echo "index.html doesn't link $want"; failed=1; }
done

# Every mention of a release, in the page and in llms.txt, is this one's.
for f in "$page" "$dir/llms.txt"; do
    others=$(grep -oE 'desk-docs-[0-9][0-9.]*[0-9]|releases/(download|tag)/v?[0-9][0-9.]*[0-9]|/v[0-9]+\.[0-9][0-9.]*[0-9]|Desk v?[0-9]+\.[0-9][0-9.]*[0-9]' "$f" \
        | grep -vxF -e "desk-docs-$v" -e "releases/download/v$v" -e "releases/tag/v$v" -e "/v$v" -e "Desk $v" || true)
    [ -z "$others" ] || { echo "$(basename "$f") names a release other than $v:"; sort -u <<< "$others"; failed=1; }
done
[ -z "$failed" ] || exit 1
echo "The page, llms.txt and llms-full.txt are all Desk $v's."
