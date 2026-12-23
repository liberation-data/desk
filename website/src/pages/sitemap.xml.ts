// /desk/sitemap.xml: the site's pages, for a reader that looks for them there (liberation-data.com/docs-for-machines/).
// The landing page, and the component catalog's index and pages (desk#442); the landing page's Markdown copy is linked
// from its head rather than listed.
import type { APIRoute } from 'astro';
import { sitemap } from '../lib/sitemap';
import { slugOf } from '../catalog/types';
import type { CatalogEntry } from '../catalog/types';

const entries = Object.values(import.meta.glob<{ default: CatalogEntry }>('../catalog/components/*.tsx', { eager: true })).map((found) => found.default);

export const GET: APIRoute = ({ site }) => {
    const base = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), site).href;
    const catalog = `${base}catalog/`;
    const pages = [base, catalog, ...entries.map((entry) => `${catalog}${slugOf(entry.name)}/`).sort()];
    return new Response(sitemap(pages), { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
