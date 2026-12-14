// A sitemap (sitemaps.org) of the given pages, each an absolute URL, for /desk/sitemap.xml (pages/sitemap.xml.ts).
// Plain TypeScript, so the repository's tests can run it.

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' };

export function sitemap(pages: readonly string[]): string {
    for (const page of pages) if (!/^https:\/\//.test(page)) throw new Error(`A sitemap's pages are absolute URLs, not ${page}`);
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        pages.map((page) => `    <url><loc>${page.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c)}</loc></url>\n`).join('') +
        '</urlset>\n'
    );
}
