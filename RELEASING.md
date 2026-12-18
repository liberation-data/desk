# Releasing

Desk is released by CI, when you ask for a release. Nothing is published from a laptop, and there is no version to bump
by hand.

**To release, run the Release workflow on `main`, then approve it.**

## The process

1. **Merge.** Merge as many pull requests as you like. A merge to `main` that changes what the package ships (`src/`,
   the README, `llms.txt`, `package.json` and the few files that build it) runs the Release workflow
   (`.github/workflows/publish.yml`) as a dry run: CI, the plan and a dry run of the package. Its summary says what the
   next version would be. It opens no release.
2. **Run Release when you want it out.** On the Actions tab, choose Release, then **Run workflow** on `main`. It runs
   CI and the dry run, then waits for approval in the `release` environment. Its summary starts with the version it
   will publish and the pull requests that decided it (**Planned version: 0.57.0** (minor, from #176, #175)), with a
   table of every pull request's bump and why. Read it, then approve it. It releases everything
   merged since the last release, as one version: what `main` held when you ran it. Anything merged while it waits
   goes in the next release. One run releases at a time, and GitHub keeps one more waiting behind it, a newer run
   replacing that one. One approved after another has released everything finds nothing new and does nothing.
3. **CI releases.** Approved, the job plans the version again and stops, publishing nothing, if it isn't the one the
   summary showed (an earlier run released part of it, or a label changed meanwhile): run Release again and approve
   the new plan. Then it runs `npm run check`, packs and checks the
   package, installs it alone and loads it, and publishes it with provenance. Then it commits the version to `main`
   ("Release vX.Y.Z", changing only `package.json` and `package-lock.json`), tags that commit `vX.Y.Z`, and creates
   the GitHub release with notes since the last one. The `docs` job then attaches the docs to that release, as
   Markdown ([below](#the-docs-download)).
4. **Bump pull requests.** Once the version is on npm, the `bump` job keeps one "Bump Desk to X.Y.Z" pull request in
   each repository the desk-bump GitHub App is installed on (`scripts/bump-downstream.mjs`), when the version is npm's
   `latest`; for any other (an older release's job run again) it does nothing. It makes only the plain change: every
   package.json that pins Desk below the version in `dependencies` or `devDependencies` gets the version, with the
   operator it had (`0.63.0` becomes `0.64.0`, `^0.63.0` becomes `^0.64.0`), and the package-lock.json that records it
   (beside it, or a workspaces root's) gets the version's entry from npm, with no install. That needs a lockfileVersion
   3 lock with Desk hoisted to its root, no installed package needing that copy, no other package of the lock's own (its
   root, a workspace member) pinning it in a way this doesn't move, no override naming it, and a release that adds no
   dependency or required peer; any other repository fails, to be bumped by hand. See
   [below](#the-bump-pull-requests) for how the one pull request moves, merges and is watched.

## The bump pull requests

Each repository has at most one bump pull request open, from the branch `desk-bump`, opened by the app:

- **A release moves it.** The branch is moved (force) to the default branch's newest commit plus the bump, and the
  pull request is retitled to the new version, with a line for it added to its body. With none open, one is opened.
- **Auto-merge.** Auto-merge (squash) is turned on, so the pull request merges on its own once the repository's
  required checks pass: pin and lockfile bumps need no review. A repository that doesn't allow auto-merge, or whose
  default branch requires no checks (GitHub won't hold a merge for checks it doesn't require), is named in the run's
  summary as a NOTE, and its pull request is merged by hand; the run carries on, green.
- **Nothing to do.** A default branch already on the version or past it (semver, so `0.100.0` is past `0.64.0`) gets no
  pull request, and the open one is closed with a note, unless a person's commit is on it: then it stays open, theirs
  to merge or close, and the summary says so as a NOTE.
- **Leftovers.** The app's open pull requests from the per-release branches an earlier version of the script used
  (`desk-bump/X.Y.Z`) are closed with a comment pointing to the rolling one, except one with a person's commit on it.
  Git can't have a branch `desk-bump` beside branches `desk-bump/X.Y.Z`, so before making it the run deletes those,
  each only when it holds nothing of a person's (judged as `desk-bump` is, below), closing its open pull request with
  a note first. One that holds a person's work, or has an open pull request from it that isn't a leftover or one into
  it (GitHub would close it with the branch), fails that repository before anything is written: merge, close or
  delete it, then rerun the job.
- **A person's work is kept.** Only `desk-bump` is ever written, only `desk-bump/X.Y.Z` deleted, and only the app's
  own pull requests are touched. The branch moves only when every commit on it past the default branch is the app's
  (verified: this script's, or the repository's own automation finishing the bump as the app), or its tip is the head
  of a pull request already merged or closed. A bump pull request with a person's commit on it (a fix for the last
  release) is left as it is and the repository fails: merge or close it, then rerun the job. So does a `desk-bump`
  branch of someone else's with no pull request, or an open pull request from it that isn't the app's. A rerun for the
  version the pull request is on leaves it as it is (auto-merge too, when a person's commit is on it), and a pull
  request already on a newer release (two releases' jobs a moment apart) is never moved back.
- **Red.** The release can't wait for downstream checks, so the **Desk bump sweep** workflow
  (`.github/workflows/desk-bump-sweep.yml`, `bump-downstream.mjs --sweep`) looks every hour, and on Run workflow. A
  bump pull request whose head has a failed check run or commit status, and is over three hours old, is labelled
  `desk-bump-failed` in its repository, for its owner to fix there; the sweep that first labels it fails, so it shows
  red on the Actions tab, and its summary names it. Later sweeps list it as still red, without failing again. The label
  comes off once the checks no longer fail, or when a release moves the branch and its checks start over. The three
  hours are for a repository's own automation that finishes a bump with a commit of its own (Worlds' pins wait for the
  console's image), whose checks fail until then. A cancelled check is no verdict. GitHub turns a schedule off after
  60 days with no activity in this repository: turn it on again on the Actions tab.

This repository is public and its runs' logs are too, so neither run names a repository: the summary says what happened
to "repository 1", "repository 2", and the pull requests are found on their side: the app's, from `desk-bump`, labelled
`desk-bump-failed` when red.

## The docs download

Each release attaches Desk's docs as Markdown, for people who give a project's docs to an assistant:
`desk-docs-<version>.zip` (the README, `docs/guide.md`, `HIG.md`, `AGENTS.md` and any other Markdown page git tracks
under `docs/`, at their paths in the repository) and `desk-docs-<version>.md` (the same pages in one file), each with a
`.sha256` that `sha256sum -c` checks (`shasum -a 256 -c` on macOS). `scripts/docs-bundle.sh <version> <out dir>` makes
them, the same bytes each time, on Linux or macOS.
The `build` job runs it on its commit, so a dry run checks it too; once a release is recorded, the `docs` job runs it
again at the release's tag and uploads the four files to the GitHub release. It runs beside the `bump` job, so neither
waits on the other.

The pages link their screenshots at `main`, so GitHub and npm show the latest; in the download those links are at the
release's tag, so the docs show that release's screenshots.

It also makes `llms.txt`, `llms-full.txt` and `docs.zip` (the release's zip again) for the website. They are not the
package's own `llms.txt`, which stays as it is. **After each release, refresh the website:** copy the three from the
`docs` job's `docs-at-tag` artifact into `website/public/`, and set `DOCS` in `website/src/content.ts` to the version
(`website/README.md`). Until then the site keeps serving the release before, which is correct for that release, and the
Website workflow checks that the page, its Markdown copy, `llms.txt`, `llms-full.txt` and `docs.zip` all name the same
release.

If the `docs` job fails, the release is done and published: fix what it says and rerun the job. Or attach them by hand,
from the run's `docs-at-tag` artifact (`gh run download <run id> -n docs-at-tag`), or from
`scripts/docs-bundle.sh <version> <out dir>` run at the tag, which gives the same files. In that folder:
`gh release upload v<version> --clobber desk-docs-<version>.*`.

## The version

`scripts/release-plan.sh` works it out: the last release (the later of the newest `vX.Y.Z` tag and npm's `latest`),
bumped by the biggest change merged since that tag, one pull request at a time.

- **A label decides,** when a pull request has one: `release: major`, `release: minor`, `release: patch` or
  `release: none`.
- **Without one,** a pull request that changes `src/` is a **minor** release, one that changes only other files the
  package ships (the README, `llms.txt`) is a **patch**, and one that ships nothing (CI, tests, `docs/`) is **none**.
- A change pushed to `main` without a pull request counts as minor.

Run it yourself to see what a release would be: `scripts/release-plan.sh origin/main`. It only reads. Below the
version it prints a line per pull request, its bump and why (`pr=175 minor src`: `label`, `src`, `shipped` or `none`),
and `direct=true` when a change pushed to main counted.

## A patch release while features wait

One run releases everything merged since the last release, so a fix merged beside a feature goes out as a minor release.

- **Check the plan first:** `scripts/release-plan.sh origin/main`. The `pr=` lines say which pull requests ask for more
  than a patch.
- **The `release: patch` label doesn't lower the release.** It sets that pull request's own bump; the release takes the
  biggest, so a merged pull request that changes `src/` still makes it minor.
- **For a patch, release before the features merge,** or hold their merge until the patch is out.
- **There is no release from a branch or a tag.** The workflow publishes only when run on `main`: on any other branch
  or a tag it is a dry run. So a patch can't skip features already on `main`.

## Credentials

npm trusted publishing (OIDC): npm trusts this repository's `publish.yml` from the `release` environment, so there is
no token to keep, and every version carries provenance. Keep the file's name, or update the package's trusted
publisher on npmjs.com to match. An `NPM_TOKEN` secret, if set, is used as a fallback.

The bump pull requests are kept as the desk-bump GitHub App: its ID and private key are the repository secrets
`DESK_BUMP_APP_ID` and `DESK_BUMP_PRIVATE_KEY`. The job signs the app's token, lists the repositories it is installed
on, and takes a token for one at a time, allowed to write its contents and pull requests; the sweep's reads contents,
checks and commit statuses, and writes pull requests (for the label). Install the app on a repository to have it
bumped; remove it to stop.

The `release` environment has a required reviewer, and only `main` (and `v*` tags) may deploy to it. That approval is
the human checkpoint before anything goes out, and it is why a pull request can't publish: its runs aren't on `main`.

## Dry runs and by hand

- A pull request that changes the release machinery or `package.json` runs the workflow as a dry run: plan, CI, pack,
  checks and `npm publish --dry-run`, with the package left as an artifact.
- A merge to `main` that changes what the package ships runs the same dry run, and says what the next version would be.
- **Run workflow** on Release (Actions tab) is a dry run on any branch but `main`. On `main` it is the release.

## When something fails

- A bump pull request that couldn't be opened or moved fails the `bump` job, red on the Actions tab, after the others
  are tried; the release itself is done. One that says "bump it by hand" is bumped by hand, with npm, in that
  repository. One that says "left as it is" has a person's work on `desk-bump`: merge or close that pull request (or
  rename the branch), then rerun the job. For any other failure, fix what it says, then rerun the failed job: a
  repository already on the version is left alone. One that says GitHub refused to move `desk-bump` past a change to
  `.github/workflows` needs the app to have the Workflows permission, or `desk-bump` deleted there (its pull request
  closes) before the rerun.
- A red **Desk bump sweep** names a repository whose bump pull request's checks fail: it is labelled `desk-bump-failed`
  there, for that repository to fix on the branch (a commit of its own there is kept: the next release leaves the
  branch until it is merged or closed).
- Before publishing, nothing has gone out: fix what the run says, then run Release from `main` again.
- After publishing, the job stops once it can't record the release. If it published and tagged but couldn't merge the
  release commit into `main`, merge the tag by hand with the message the workflow uses, so the next release skips the
  merge (`git merge -m 'Release vX.Y.Z' vX.Y.Z`), then create the GitHub release
  (`gh release create vX.Y.Z --verify-tag --generate-notes --notes-start-tag <the tag before>`). The `bump` job runs
  only after a release job that succeeded, so move the bump pull requests too: `node scripts/bump-downstream.mjs X.Y.Z`
  with the app's `DESK_BUMP_APP_ID` and `DESK_BUMP_PRIVATE_KEY` in the environment, or by hand. If npm has a version
  with no tag, the next release stops and says so: tag the commit that version was built from, merge the tag into
  `main`, and run Release again.

## Settings, made once

- **The `release` environment** (Settings → Environments): a required reviewer, and deployment limited to `main` and
  `v*` tags.
- **The npm trusted publisher** (npmjs.com, the package's Settings): GitHub Actions, `liberation-data/desk`, workflow
  `publish.yml`, environment `release`, allowed to `npm publish`.
- **The desk-bump GitHub App**, owned by the organization, with Contents and Pull requests read and write, and Checks
  and Commit statuses read (for the sweep), installed on each repository to be bumped; its ID and private key in the
  repository secrets named under Credentials.
- **In each bumped repository**: "Allow auto-merge" on (Settings, General), squash merging allowed, and a required
  check on the default branch, so auto-merge waits for it; and the label `desk-bump-failed`, made once, so the sweep
  only adds an existing label.
- **The labels** `release: major`, `release: minor`, `release: patch` and `release: none`, for the pull requests whose
  release isn't what their files say.
- **The `pr-assets` branch** holds pull requests' screenshots only, under `pr-assets/<PR number>/`, linked from the PRs. It
  is never merged.
