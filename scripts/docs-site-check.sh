#!/usr/bin/env bash
# The website's docs download, its llms.txt, llms-full.txt and docs.zip are the same release's, and the site has what
# liberation-data.com/docs-for-machines/ asks of it (website/README.md).
#
#   scripts/docs-site-check.sh website/dist     # after `npm run build` in website/
#
# Reads <dir>/index.html, its Markdown copy <dir>/index.md, <dir>/sitemap.xml, <dir>/llms.txt, <dir>/llms-full.txt and
# <dir>/docs.zip. The release is the one llms.txt names. The page must link that release's zip, one file and release
# page, and llms.txt, llms-full.txt and docs.zip, and link index.md as its alternate; the sitemap must list the page and
# the component catalog's index.
# docs.zip must hold the pages llms-full.txt does, as it has them, and neither may link a file at main rather than at
# the tag. Nothing in the page, index.md or llms.txt may name another release: no other desk-docs-<version>,
# releases/download/v<version>, releases/tag/v<version>, /v<version> (a link at a tag, such as llms.txt's to each page)
# or "Desk <version>". Versions are compared as fixed strings, never as patterns.
set -euo pipefail
[ $# = 1 ] || { echo "usage: $0 <built site dir>" >&2; exit 2; }
dir=$1
page=$dir/index.html
for f in "$page" "$dir/index.md" "$dir/sitemap.xml" "$dir/llms.txt" "$dir/llms-full.txt" "$dir/docs.zip"; do
    [ -s "$f" ] || { echo "$f is missing or empty"; exit 1; }
done

v=$(sed -n 's/^These are the docs of Desk \([0-9][0-9]*\.[0-9][0-9]*\.[0-9][0-9]*\)\. .*/\1/p' "$dir/llms.txt")
[ "$(printf '%s' "$v" | grep -c .)" = 1 ] || { echo "llms.txt names no release, or more than one: '$v'"; exit 1; }
head -n 1 "$dir/llms-full.txt" | grep -qxF "# Desk $v: the docs" \
    || { echo "llms-full.txt isn't $v's: $(head -n 1 "$dir/llms-full.txt")"; exit 1; }

repo=https://github.com/liberation-data/desk
site=https://liberation-data.com/desk/
failed=
# The site is served under /desk/ (website/astro.config.mjs), and its llms.txt beside the page.
for want in "$repo/releases/download/v$v/desk-docs-$v.zip" "$repo/releases/download/v$v/desk-docs-$v.md" \
    "$repo/releases/tag/v$v" /desk/llms.txt /desk/llms-full.txt /desk/docs.zip; do
    grep -qF "href=\"$want\"" "$page" || { echo "index.html doesn't link $want"; failed=1; }
done
grep -qF "<link rel=\"alternate\" type=\"text/markdown\" href=\"${site}index.md\">" "$page" \
    || { echo "index.html doesn't link ${site}index.md as its alternate"; failed=1; }
head -n 1 "$dir/index.md" | grep -q '^# .' || { echo "index.md doesn't start with the page's title (# <title>)"; failed=1; }
# Each file index.md links on the site, its screenshots among them, is in the build.
while IFS= read -r file; do
    [ -s "$dir/$file" ] || { echo "index.md links ${site}$file, which the build doesn't have"; failed=1; }
done < <(grep -oE "\(${site//./\\.}[^)#]+\)" "$dir/index.md" | sed "s#^(${site}##; s#)\$##")
grep -qF "<loc>$site</loc>" "$dir/sitemap.xml" || { echo "sitemap.xml doesn't list $site"; failed=1; }
grep -qF "<loc>${site}catalog/</loc>" "$dir/sitemap.xml" || { echo "sitemap.xml doesn't list ${site}catalog/"; failed=1; }

# docs.zip is llms-full.txt's pages, and neither links a file at main: the release's docs show its own screenshots.
zipped=$(unzip -Z1 "$dir/docs.zip") || { echo "docs.zip isn't a zip"; exit 1; }
[ "$zipped" = "$(sed -n 's/^Page: //p' "$dir/llms-full.txt")" ] \
    || { echo "docs.zip doesn't hold the pages llms-full.txt does:"; printf '%s\n' "$zipped"; failed=1; }
# And each as llms-full.txt has it, so a docs.zip left from the release before, with the same pages, fails too.
full=$(cat "$dir/llms-full.txt")
while IFS= read -r p; do
    [[ $full == *"Page: $p"$'\n\n'"$(unzip -p "$dir/docs.zip" "$p")"* ]] \
        || { echo "docs.zip's $p isn't llms-full.txt's"; failed=1; }
done <<< "$zipped"
main=raw.githubusercontent.com/liberation-data/desk/main/
! grep -qF "$main" "$dir/llms-full.txt" || { echo "llms-full.txt links a file at main, not at v$v"; failed=1; }
# Counted rather than grep -q, which would stop reading early and fail unzip, and so the pipe, as a match does not.
[ "$(unzip -p "$dir/docs.zip" | grep -cF "$main" || true)" = 0 ] || { echo "docs.zip links a file at main, not at v$v"; failed=1; }

# Every mention of a release, in the page, its Markdown and llms.txt, is this one's.
for f in "$page" "$dir/index.md" "$dir/llms.txt"; do
    others=$(grep -oE 'desk-docs-[0-9][0-9.]*[0-9]|releases/(download|tag)/v?[0-9][0-9.]*[0-9]|/v[0-9]+\.[0-9][0-9.]*[0-9]|Desk v?[0-9]+\.[0-9][0-9.]*[0-9]' "$f" \
        | grep -vxF -e "desk-docs-$v" -e "releases/download/v$v" -e "releases/tag/v$v" -e "/v$v" -e "Desk $v" || true)
    [ -z "$others" ] || { echo "$(basename "$f") names a release other than $v:"; sort -u <<< "$others"; failed=1; }
done
[ -z "$failed" ] || exit 1
echo "The page, index.md, llms.txt, llms-full.txt and docs.zip are all Desk $v's."
