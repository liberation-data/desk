#!/usr/bin/env bash
# The release plan for a person: the version it would publish and the pull requests that decided it, in Markdown, for
# a run's summary and its log. See RELEASING.md.
#
#   scripts/release-summary.sh plan.txt     # plan.txt: what scripts/release-plan.sh printed
#
# Prints a line saying the planned version, the bump and the pull requests that asked for that bump; a table of every
# pull request (number, title, bump, why); then the plan itself. A title gh can't fetch is left blank. Reads only.
set -euo pipefail

plan="$1"
repo="${GITHUB_REPOSITORY:-liberation-data/desk}"

value() { sed -n "s/^$1=//p" "$plan"; }
last=$(value last)
bump=$(value bump)
version=$(value version)
direct=$(value direct)

# The pull requests whose own bump is the release's: those that decided it.
from=()
while read -r n asks _; do
  [[ -n "$n" && "$asks" == "$bump" ]] && from+=("#$n")
done < <(value pr)
if [[ "$direct" == true && "$bump" == minor ]]; then from+=("a change pushed to main"); fi

echo "### Release plan"
echo
if [[ -n "$version" ]]; then
  joined=$(printf '%s, ' "${from[@]-}")
  echo "**Planned version: $version** ($bump${from[0]:+, from ${joined%, }})"
else
  echo "**Nothing to release** since ${last:-the first commit}: no change merged since then ships in the package."
fi

if [[ -n "$(value pr)" || "$direct" == true ]]; then
  echo
  echo "| Pull request | Title | Bump | Why |"
  echo "| --- | --- | --- | --- |"
  while read -r n asks reason; do
    [[ -z "$n" ]] && continue
    # On a failure (a rate limit, say) gh prints the error's body on stdout, so its output is kept only on success.
    title=$(gh api "repos/$repo/pulls/$n" --jq .title 2>/dev/null) || title=''
    title=$(tr -d '\r\n' <<< "$title")
    title=${title//|/\\|}
    case "$reason" in
      label) why="label \`release: $asks\`" ;;
      src) why="changes \`src/\`" ;;
      shipped) why="changes other files the package ships" ;;
      *) why="ships nothing" ;;
    esac
    echo "| #$n | $title | $asks | $why |"
  done < <(value pr)
  if [[ "$direct" == true ]]; then
    echo "| (none) | a change pushed to main without a pull request (on a pull request's dry run, its own test merge) | minor | no label to read |"
  fi
fi

echo
sed 's/^/    /' "$plan"
