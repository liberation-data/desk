// /desk/index.md: the landing page's Markdown copy, served as text/markdown, which the page's head links as its
// alternate (liberation-data.com/docs-for-machines/). The screenshots are the page's own, at their URLs on the site.
import type { APIRoute } from 'astro';
import arrange from '../../../docs/screenshots/arrange.png';
import menus from '../../../docs/screenshots/menus.png';
import search from '../../../docs/screenshots/search.png';
import setup from '../../../docs/screenshots/setup.png';
import chat from '../../../docs/screenshots/chat.png';
import lookGnome from '../../../docs/screenshots/look-gnome.png';
import light from '../../../docs/screenshots/light.png';
import { pageMarkdown } from '../lib/page-markdown';

const IMAGES = { arrange, menus, search, setup, chat, 'look-gnome': lookGnome, light };

export const GET: APIRoute = ({ site }) => {
    const pageUrl = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), site).href;
    return new Response(
        pageMarkdown({ pageUrl, image: (shot) => new URL(IMAGES[shot].src, site).href }),
        { headers: { 'Content-Type': 'text/markdown; charset=utf-8' } }
    );
};
