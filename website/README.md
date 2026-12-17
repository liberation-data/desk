# The Desk website

The landing page at [liberation-data.com/desk](https://liberation-data.com/desk/): one Astro page,
`src/pages/index.astro`, styles and scripts included. What it says is in `src/content.ts`, which its Markdown copy is
written from too.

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

- **Screenshots** are the README's own, imported from `../docs/screenshots` by `src/lib/screenshots.ts`. Retake them
  there (`npm run screenshots` at the repository root) and the site follows on its next build.
- **The sky** (`src/assets/sky.png`) was generated for the site.
- **The crumb** in the top bar, home to liberation-data.com, is the same on fornax4j.org and drivine.org. Keep the
  three in step, apart from the width its name needs.
- **The elements strip** at the foot of the page — Liberation Data's projects as the four elements of
  Embabel Worlds, Air lit here — is a copy of its one source, the Liberation Data site's `shared/elements-footer/`,
  in `src/components/elements-footer/`. Change it there, not here; its README says how to copy it again. The page
  sets only its colours. `scripts/check-elements-footer.mjs`, run by `.github/workflows/website.yml`, fails a pull
  request while the copy differs from the source on its `master` in the line, the links, the names or the marks; on a
  push it only warns, so the deploy goes ahead.
- **Docs for machines.** The site follows [liberation-data.com/docs-for-machines](https://liberation-data.com/docs-for-machines/):
  - `/desk/index.md` is the page's Markdown copy, served as `text/markdown` (`src/pages/index.md.ts`, written by
    `src/lib/page-markdown.ts` from `src/content.ts`), and the page's head links it as its alternate. Its screenshots
    are the page's own, at their URLs on the site. A change to the page's text goes in both: the tests check their
    sections line up.
  - `/desk/sitemap.xml` lists the page (`src/pages/sitemap.xml.ts`).
  - `/desk/llms.txt`, `/desk/llms-full.txt` and `/desk/docs.zip` are the latest release's docs, served from `public/`.
- **The docs download** in Getting started links the latest release's docs as Markdown (`RELEASING.md`, "The docs
  download"): the zip and the one file attached to the GitHub release, its page for the SHA-256s, and `llms.txt`,
  `llms-full.txt` and `docs.zip`. Those three are made by `scripts/docs-bundle.sh` at the release's tag, and
  committed rather than built with the site: the site builds from `main`, which can be ahead of the release, and only
  rebuilds when the site changes. So "latest", on the site, is the latest release, the one `DOCS` names, until the
  next release's refresh: its pages as they are at its tag, and its screenshots at that tag too, not at `main`, which
  may have moved on. **At each release**, copy the three from the release run's `docs-at-tag` artifact (or run
  `scripts/docs-bundle.sh <version> <out dir>` at the tag) into `public/`, and set `DOCS` at the top of
  `src/content.ts` to the version. The Website workflow runs `scripts/docs-site-check.sh website/dist` after the
  build: it fails if the page, `index.md`, `llms.txt`, `llms-full.txt` and `docs.zip` name different releases, if the
  page or `index.md` names any other, if a screenshot in the docs is linked at `main`, or if the Markdown copy, its
  link or the sitemap is missing.
