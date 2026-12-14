// The screenshots, the README's own from the repository's docs/screenshots, by the names SHOWCASE and SHOTS in
// ../content.ts give them: for the page (pages/index.astro) and its Markdown copy (pages/index.md.ts) alike.
import type { ImageMetadata } from 'astro';
import arrange from '../../../docs/screenshots/arrange.png';
import menus from '../../../docs/screenshots/menus.png';
import search from '../../../docs/screenshots/search.png';
import setup from '../../../docs/screenshots/setup.png';
import chat from '../../../docs/screenshots/chat.png';
import lookGnome from '../../../docs/screenshots/look-gnome.png';
import light from '../../../docs/screenshots/light.png';
import type { Shot } from '../content';

export const IMAGES: Record<Shot, ImageMetadata> = { arrange, menus, search, setup, chat, 'look-gnome': lookGnome, light };
