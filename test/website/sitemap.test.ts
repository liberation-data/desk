import { describe, expect, it } from 'vitest'
import { sitemap } from '../../website/src/lib/sitemap.js'

/*
 * /desk/sitemap.xml (website/src/pages/sitemap.xml.ts), as liberation-data.com/docs-for-machines/ asks: the site's
 * pages, so a reader can find them without following links.
 */
describe('the sitemap', () => {
  it('lists each page by its absolute URL', () => {
    expect(sitemap(['https://liberation-data.com/desk/'])).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        '    <url><loc>https://liberation-data.com/desk/</loc></url>\n' +
        '</urlset>\n',
    )
  })

  it('escapes what XML would read as markup', () => {
    expect(sitemap(['https://example.com/a?b=1&c=<2>'])).toContain('<loc>https://example.com/a?b=1&amp;c=&lt;2&gt;</loc>')
  })

  it('refuses a page that isn’t an absolute URL', () => {
    expect(() => sitemap(['/desk/'])).toThrow('absolute URLs')
  })
})
