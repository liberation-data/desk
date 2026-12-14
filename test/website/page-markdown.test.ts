import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { DOCS, MORE, SHOTS, SHOWCASE, TITLE, type Shot } from '../../website/src/content.js'
import { pageMarkdown } from '../../website/src/lib/page-markdown.js'

/*
 * The landing page's Markdown copy, /desk/index.md (website/src/pages/index.md.ts), as
 * liberation-data.com/docs-for-machines/ asks: the title as its one `#` heading, every link absolute, each heading with
 * the id its section has on the page, and every screenshot kept as an image with its alt text and an absolute URL.
 */

const ROOT = decodeURIComponent(new URL('../..', import.meta.url).pathname)
const PAGE = 'https://liberation-data.com/desk/'
const image = (shot: Shot) => `https://liberation-data.com/desk/_astro/${shot}.abc123.png`
const md = pageMarkdown({ pageUrl: PAGE, image })
const astro = readFileSync(`${ROOT}/website/src/pages/index.astro`, 'utf8')

// The Markdown outside its code fence, where links and headings are.
const prose = md.replace(/^```[^\n]*\n[\s\S]*?\n```$/gm, '')

describe('the landing page as Markdown', () => {
  it('starts with the page’s title as its one # heading', () => {
    expect(md.split('\n')[0]).toBe(`# ${TITLE}`)
    expect(prose.match(/^# /gm)).toHaveLength(1)
    expect(astro).toContain('const title = TITLE;')
  })

  it('makes every link and image absolute', () => {
    const targets = [...prose.matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1] ?? '')
    expect(targets.length).toBeGreaterThan(10)
    for (const t of targets) expect(t, t).toMatch(/^https:\/\//)
    expect(prose).toContain(`[Getting started](${PAGE}#start)`)
    expect(prose).toContain(`[llms.txt](${PAGE}llms.txt)`)
    expect(prose).toContain(`[llms-full.txt](${PAGE}llms-full.txt)`)
    expect(prose).toContain(`[docs.zip](${PAGE}docs.zip)`)
  })

  it('keeps every screenshot the page shows, with its alt text, then its caption on a line of its own', () => {
    expect(md).toContain(`![${SHOWCASE.alt}](${image(SHOWCASE.shot)})\n\n*The \`examples/garage\` sample`)
    for (const s of SHOTS) expect(md).toContain(`\n![${s.alt}](${image(s.shot)})\n\n*${s.title}.* ${s.text}\n`)
    expect(prose.match(/!\[/g)).toHaveLength(SHOTS.length + 1)
    // The page draws the same ones, by the same names.
    expect(astro).toContain('<Image src={IMAGES[SHOWCASE.shot]}')
    expect(astro).toContain('<Image src={IMAGES[s.shot]}')
  })

  it('is Markdown throughout, with no HTML the page’s markup needs and a reader of the Markdown doesn’t', () => {
    expect(prose).not.toMatch(/<\/?[a-z][^>]*>/i)
    expect(prose).toContain('**Window → Arrange** (`⌥⌘A`)')
  })

  it('refuses a screenshot URL that isn’t absolute', () => {
    expect(() => pageMarkdown({ pageUrl: PAGE, image: (shot) => `/desk/_astro/${shot}.png` })).toThrow("isn't absolute")
  })

  it('has each of the page’s sections, under its heading, with the id the page gives it', () => {
    const sections = [...astro.matchAll(/<section class="[^"]*" id="([^"]+)">[\s\S]*?<h2>([^<]+)<\/h2>/g)].map(
      (m) => `## ${m[2]} {#${m[1]}}`,
    )
    expect(sections).toHaveLength(4)
    expect(prose.match(/^## .*$/gm)).toEqual(sections)
  })

  it('lists every feature, and links the download of the release the site’s docs are', () => {
    for (const [name, text] of MORE) expect(md).toContain(`- **${name}.** ${text}\n`)
    expect(md).toContain(`(https://github.com/liberation-data/desk/releases/download/v${DOCS}/desk-docs-${DOCS}.zip)`)
    expect(md).toContain(`The download is Desk ${DOCS}’s docs`)
  })
})
