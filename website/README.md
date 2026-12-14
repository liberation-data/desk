# The Desk website

The landing page at [liberation-data.com/desk](https://liberation-data.com/desk/): one Astro page,
`src/pages/index.astro`, styles and scripts included.

```bash
cd website
npm ci
npm run dev       # http://localhost:4321/desk/
npm run build     # dist/
```

`.github/workflows/website.yml` builds it on every pull request that touches it and publishes it to GitHub
Pages from `main` (the repository's Pages source must be set to GitHub Actions).

A project's Pages site takes the custom domain of its organization's `liberation-data.github.io` repository, so
the site is served under liberation-data.com with no domain of its own to set here.

- **Screenshots** are the README's own, imported from `../docs/screenshots`. Retake them there
  (`npm run screenshots` at the repository root) and the site follows on its next build.
- **The sky** (`src/assets/sky.png`) was generated for the site.
- **The crumb** in the top bar, home to liberation-data.com, is the same on fornax4j.org and drivine.org. Keep the
  three in step, apart from the width its name needs.
- **The elements strip** at the foot of the page — Liberation Data's projects as the four elements of
  Embabel Worlds — is shared with [fornax4j.org](https://fornax4j.org) and [drivine.org](https://drivine.org).
  Keep the three in step, apart from the colours and which element is lit.
- **The docs download** in Getting started links the latest release's docs as Markdown (`RELEASING.md`, "The docs
  download"): the zip and the one file attached to the GitHub release, its page for the SHA-256s, and `llms.txt` and
  `llms-full.txt`, served from `public/` at the site's root. Those two are made by `scripts/docs-bundle.sh` at the
  release's tag, and committed rather than built with the site: the site builds from `main`, which can be ahead of
  the release, and only rebuilds when the site changes. **At each release**, copy them from the release run's
  `docs-at-tag` artifact (or run `scripts/docs-bundle.sh <version> <out dir>` at the tag) into `public/`, and set
  `DOCS` at the top of `src/pages/index.astro` to the version. The Website workflow runs
  `scripts/docs-site-check.sh website/dist` after the build: it fails if the page, `llms.txt` and `llms-full.txt` name
  different releases, or if the page names any other.
