// The landing page's Markdown copy, /desk/index.md, as liberation-data.com/docs-for-machines/ asks of every page: the
// page's title as its one `#` heading, then what the page says, from ../content.ts as the page itself is, without the top
// bar or the footer. Every link is absolute, each heading carries the id its section has on the page, and each screenshot
// stays a Markdown image with its alt text, followed by its caption. Plain TypeScript, so the repository's tests can run it.
import { DOCS, DOCS_DOWNLOAD, DOCS_RELEASE, INSTALL, MORE, NPM, REPO, SAMPLE, SHOTS, SHOWCASE, TITLE, type Shot } from '../content.js';

/**
 * The Markdown of the page at pageUrl (https://liberation-data.com/desk/), with each screenshot at image(shot), an
 * absolute URL.
 */
export function pageMarkdown({ pageUrl, image }: { pageUrl: string; image: (shot: Shot) => string }): string {
    const at = (path: string) => new URL(path, pageUrl).href;
    const img = (shot: Shot, alt: string) => {
        const url = image(shot);
        if (!/^https:\/\//.test(url)) throw new Error(`The ${shot} screenshot's URL isn't absolute: ${url}`);
        return `![${alt}](${url})`;
    };
    const fence = '```';
    return [
        `# ${TITLE}`,
        '',
        'Build web apps with windows, a dock, a menu bar and keyboard shortcuts. Desk handles window management and command',
        'routing while you supply the content.',
        '',
        `Install it with \`${INSTALL}\`, then see [Getting started](${at('#start')}).`,
        '',
        img(SHOWCASE.shot, SHOWCASE.alt),
        '',
        '*The `examples/garage` sample after Window → Arrange. Run it with `npm run example`.*',
        '',
        '## When one page isn’t enough {#systems}',
        '',
        'Some applications work better when you can see several things at once. A map alongside a list of records. A query',
        'and its results. An AI agent and the document it’s working on.',
        '',
        'Desk brings familiar desktop conventions to these applications without making you build a window manager from',
        'scratch.',
        '',
        'If your app works well as a conventional web page, keep it that way.',
        '',
        '- Windows open at full size by default and adapt as the browser resizes.',
        '- **Window → Arrange** (<kbd>⌥⌘A</kbd>) tiles the open windows: two side by side, three as one tall and two stacked,',
        '  four as a grid.',
        '- Drag windows freely or snap them to either side of the desktop.',
        '- Minimised windows remain mounted, preserving their state.',
        '- Disconnect an external monitor and windows move back into view. Reconnect it and they return to where they were.',
        '- Windows can load independently. Switching between them preserves scroll positions, input state and embedded',
        '  content.',
        '',
        '## Take a look around {#tour}',
        '',
        'These screenshots come from the included bike garage example, `examples/garage`.',
        ...SHOTS.flatMap((s) => ['', img(s.shot, s.alt), '', `*${s.title}.* ${s.text}`]),
        '',
        '## More built-in features {#features}',
        '',
        ...MORE.map(([name, text]) => `- **${name}.** ${text}`),
        '',
        'Desk also includes controls, split panes, overlays, status indicators, icon views and sounds. See the',
        `[README](${REPO}#readme) for the full list.`,
        '',
        '## Getting started {#start}',
        '',
        'Install Desk and define a title and content for each window. Your application’s `renderWindow` callback provides',
        'the content for a given window ID.',
        '',
        'To open multiple instances of a window, use `desk.openInstance(\'query\')`. Each instance gets a unique ID, such as',
        '`query` or `query#2`.',
        '',
        `${fence}tsx`,
        SAMPLE,
        fence,
        '',
        `- [The guide](${REPO}/blob/main/docs/guide.md)`,
        `- [Interface guidelines](${REPO}/blob/main/HIG.md)`,
        `- [The API in one file](${REPO}/blob/main/llms.txt)`,
        `- [npm](${NPM})`,
        `- [Download the docs](${DOCS_DOWNLOAD}.zip)`,
        '',
        `The download is Desk ${DOCS}’s docs as Markdown, to give to an assistant: a zip of the pages, or`,
        `[all of them in one file](${DOCS_DOWNLOAD}.md), each with a [SHA-256](${DOCS_RELEASE}). For tools that look for`,
        `them, the same pages as [llms.txt](${at('llms.txt')}), a list, [llms-full.txt](${at('llms-full.txt')}), one file,`,
        `and [docs.zip](${at('docs.zip')}), the zip.`,
        ''
    ].join('\n');
}
