// /desk/sitemap.xml: the site's pages, for a reader that looks for them there (liberation-data.com/docs-for-machines/).
// The site is one page; its Markdown copy is linked from the page's head rather than listed.
import type { APIRoute } from 'astro';
import { sitemap } from '../lib/sitemap';

export const GET: APIRoute = ({ site }) =>
    new Response(sitemap([new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), site).href]), {
        headers: { 'Content-Type': 'application/xml; charset=utf-8' }
    });
