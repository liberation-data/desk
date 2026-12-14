import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

/*
 * The docs download (RELEASING.md): scripts/docs-bundle.sh makes the release's zip and one file and the website's
 * llms.txt and llms-full.txt, the same bytes each time; scripts/docs-site-check.sh fails when the website's page, its
 * llms.txt and its llms-full.txt name different releases. Both run on a copy of the repository's pages.
 * Commands run through bash, with only the Node that test/env.d.ts declares.
 */

const ROOT = decodeURIComponent(new URL('../..', import.meta.url).pathname)
const V = '1.2.3'
const PAGES = ['README.md', 'docs/guide.md', 'HIG.md', 'AGENTS.md']
const REPO = 'https://github.com/liberation-data/desk'

let dir: string
let copy: string

const join = (...parts: string[]) => parts.join('/')
const read = (path: string) => readFileSync(path, 'utf8')
const ls = (path: string) => readdirSync(path, { recursive: true }).sort()

// A command's output, stdout and stderr together, and its exit status.
function run(...argv: string[]) {
  const text = execFileSync('bash', ['-c', '"$@" 2>&1; echo "exit=$?"', 'bash', ...argv], {
    cwd: dir,
    env: process.env,
    encoding: 'utf8',
  })
  const end = text.lastIndexOf('exit=')
  return { out: text.slice(0, end), status: Number(text.slice(end + 5)) }
}

function ok(...argv: string[]) {
  const r = run(...argv)
  expect(r.status, r.out).toBe(0)
  return r.out
}

const exists = (path: string) => run('test', '-e', path).status === 0
const bundle = (version: string, out: string) => run('bash', join(copy, 'scripts/docs-bundle.sh'), version, out)
const siteCheck = (site: string) => run('bash', join(ROOT, 'scripts/docs-site-check.sh'), site)

function made(out: string) {
  const r = bundle(V, out)
  expect(r.out).toBe('')
  expect(r.status).toBe(0)
  return out
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'docs-bundle-'))
  copy = join(dir, 'repo')
  mkdirSync(join(copy, 'scripts'), { recursive: true })
  mkdirSync(join(copy, 'docs/screenshots'), { recursive: true })
  ok('cp', join(ROOT, 'scripts/docs-bundle.sh'), join(copy, 'scripts/docs-bundle.sh'))
  for (const p of PAGES) ok('cp', join(ROOT, p), join(copy, p))
  writeFileSync(join(copy, 'docs/screenshots/a.png'), 'not text')
  ok('git', '-C', copy, 'init', '-q')
  track()
})

// The pages are the repository's tracked files, as at a release's tag.
const track = () => ok('git', '-C', copy, 'add', '-A')

afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('docs bundle', () => {
  it('makes the six files, and the zip holds each page byte for byte at its path', () => {
    const out = made(join(dir, 'out'))
    expect(ls(out)).toEqual(
      [`desk-docs-${V}.md`, `desk-docs-${V}.md.sha256`, `desk-docs-${V}.zip`, `desk-docs-${V}.zip.sha256`, 'llms-full.txt', 'llms.txt'].sort(),
    )
    ok('bash', '-c', 'cd "$0" && sha256sum -c --quiet "desk-docs-$1.zip.sha256" "desk-docs-$1.md.sha256"', out, V)
    expect(ok('unzip', '-Z1', join(out, `desk-docs-${V}.zip`))).toBe(PAGES.join('\n') + '\n')
    for (const p of PAGES) {
      ok('bash', '-c', 'unzip -p "$0" "$1" | cmp - "$2"', join(out, `desk-docs-${V}.zip`), p, join(ROOT, p))
      expect(read(join(out, `desk-docs-${V}.md`))).toContain(`\nPage: ${p}\n\n${read(join(ROOT, p))}`)
      expect(read(join(out, 'llms.txt'))).toContain(`(https://raw.githubusercontent.com/liberation-data/desk/v${V}/${p})`)
    }
    expect(read(join(out, 'llms-full.txt'))).toBe(read(join(out, `desk-docs-${V}.md`)))
    expect(read(join(out, 'llms-full.txt')).split('\n')[0]).toBe(`# Desk ${V}: the docs`)
    expect(read(join(out, 'llms.txt'))).toContain(`These are the docs of Desk ${V}. `)
  })

  it('makes the same bytes again, later, elsewhere and with another umask', () => {
    const a = made(join(dir, 'a'))
    const b = join(dir, 'b')
    ok('bash', '-c', 'sleep 1; umask 077; "$0" "$1" "$2"', join(copy, 'scripts/docs-bundle.sh'), V, b)
    expect(ls(b)).toEqual(ls(a))
    for (const f of ls(a)) ok('cmp', join(a, f), join(b, f))
  })

  it('takes every other Markdown page under docs/, after the four, by path', () => {
    writeFileSync(join(copy, 'docs/zeta.md'), '# Zeta\n')
    mkdirSync(join(copy, 'docs/more'), { recursive: true })
    writeFileSync(join(copy, 'docs/more/alpha.md'), '# Alpha\n')
    track()
    const out = made(join(dir, 'out'))
    expect(ok('unzip', '-Z1', join(out, `desk-docs-${V}.zip`))).toBe(
      [...PAGES, 'docs/more/alpha.md', 'docs/zeta.md'].join('\n') + '\n',
    )
  })

  it('leaves out a page git doesn’t track, as a release’s tag has only tracked ones', () => {
    writeFileSync(join(copy, 'docs/stray.md'), '# Stray\n')
    const out = made(join(dir, 'out'))
    expect(ok('unzip', '-Z1', join(out, `desk-docs-${V}.zip`))).toBe(PAGES.join('\n') + '\n')
    expect(read(join(out, 'llms.txt'))).not.toContain('stray')
  })

  it('refuses a tree git doesn’t track, as `git archive` makes, rather than leave out every page under docs/', () => {
    rmSync(join(copy, '.git'), { recursive: true, force: true })
    let r = bundle(V, join(dir, 'none'))
    expect(r.status).toBe(1)
    expect(r.out).toContain('run it in a checkout')
    // Nor inside another repository, which tracks none of these pages.
    ok('git', '-C', dir, 'init', '-q')
    r = bundle(V, join(dir, 'none'))
    expect(r.status).toBe(1)
    expect(r.out).toContain('run it in a checkout')
    expect(exists(join(dir, 'none'))).toBe(false)
  })

  it('takes a page with a space in its name, and links it with the space encoded', () => {
    writeFileSync(join(copy, 'docs/two words.md'), '# Two words\n')
    track()
    const out = made(join(dir, 'out'))
    expect(ok('unzip', '-Z1', join(out, `desk-docs-${V}.zip`))).toBe([...PAGES, 'docs/two words.md'].join('\n') + '\n')
    expect(read(join(out, 'llms.txt'))).toContain(`- [Two words](https://raw.githubusercontent.com/liberation-data/desk/v${V}/docs/two%20words.md)\n`)
  })

  it('ends a page that has no final newline before the next page’s rule, so its last line stays text', () => {
    writeFileSync(join(copy, 'docs/a.md'), '# A\n\nLast line')
    writeFileSync(join(copy, 'docs/b.md'), '# B\n\nThe end')
    track()
    const one = read(join(made(join(dir, 'out')), `desk-docs-${V}.md`))
    expect(one).toContain('\nLast line\n\n---\n\nPage: docs/b.md\n')
    expect(one.endsWith('\nThe end\n')).toBe(true)
  })

  it('makes the same bytes with macOS’s tools: shasum rather than sha256sum, and a touch that takes only -t', () => {
    const a = made(join(dir, 'a'))
    const bin = join(dir, 'bin')
    mkdirSync(bin, { recursive: true })
    for (const tool of ['bash', 'cat', 'chmod', 'cp', 'dirname', 'git', 'grep', 'head', 'mkdir', 'mktemp', 'mv', 'rm', 'sed', 'tail', 'zip'])
      ok('ln', '-s', ok('bash', '-c', 'command -v "$0"', tool).trim(), join(bin, tool))
    const touch = ok('bash', '-c', 'command -v touch').trim()
    const sha = ok('bash', '-c', 'command -v sha256sum').trim()
    writeFileSync(join(bin, 'touch'), `#!/bin/sh\n[ "$1" = -t ] || { echo "touch: illegal option $1" >&2; exit 1; }\nexec ${touch} "$@"\n`)
    writeFileSync(join(bin, 'shasum'), `#!/bin/sh\n[ "$1 $2" = "-a 256" ] || exit 1\nshift 2\nexec ${sha} "$@"\n`)
    for (const tool of ['touch', 'shasum']) chmodSync(join(bin, tool), 0o755)
    const b = join(dir, 'b')
    const r = run('env', `PATH=${bin}`, 'bash', join(copy, 'scripts/docs-bundle.sh'), V, b)
    expect(r.out).toBe('')
    expect(r.status).toBe(0)
    expect(ls(b)).toEqual(ls(a))
    for (const f of ls(a)) ok('cmp', join(a, f), join(b, f))
  })

  it('bundles the repository’s own pages, every Markdown page in its docs/ among them', () => {
    const out = join(dir, 'out')
    const r = run('bash', join(ROOT, 'scripts/docs-bundle.sh'), V, out)
    expect(r.out).toBe('')
    expect(r.status).toBe(0)
    const entries = ok('unzip', '-Z1', join(out, `desk-docs-${V}.zip`))
    const docs = ok('git', '-C', ROOT, 'ls-files', 'docs/*.md', 'docs/**/*.md')
    for (const p of docs.split('\n').filter(Boolean)) expect(entries).toContain(`${p}\n`)
  })

  it('refuses a version that isn’t a release’s, making nothing', () => {
    for (const v of ['1.2', '1.2.3-SNAPSHOT', 'v1.2.3', '']) {
      const r = bundle(v, join(dir, 'none'))
      expect(r.status, v).toBe(2)
      expect(exists(join(dir, 'none'))).toBe(false)
    }
    expect(run('bash', join(copy, 'scripts/docs-bundle.sh'), V).status).toBe(2)
  })

  it('refuses a page that is missing or doesn’t start with its title, naming it', () => {
    writeFileSync(join(copy, 'HIG.md'), 'No title\n')
    let r = bundle(V, join(dir, 'none'))
    expect(r.status).toBe(1)
    expect(r.out).toContain("HIG.md doesn't start with its title")
    rmSync(join(copy, 'HIG.md'), { recursive: true, force: true })
    r = bundle(V, join(dir, 'none'))
    expect(r.status).toBe(1)
    expect(r.out).toContain('HIG.md is missing')
    expect(exists(join(dir, 'none'))).toBe(false)
  })
})

describe('docs site check', () => {
  let site: string

  // A built site as the website's is: llms.txt and llms-full.txt from the bundle, and a page linking them.
  beforeEach(() => {
    site = made(join(dir, 'site'))
    writeFileSync(
      join(site, 'index.html'),
      `<a href="${REPO}/blob/main/llms.txt">The API in one file</a>` +
        `<a href="${REPO}/releases/download/v${V}/desk-docs-${V}.zip">Download the docs</a>` +
        `<p>The download is Desk ${V}’s docs: <a href="${REPO}/releases/download/v${V}/desk-docs-${V}.md">one file</a>, ` +
        `<a href="${REPO}/releases/tag/v${V}">SHA-256</a>, <a href="/desk/llms.txt">llms.txt</a> and ` +
        `<a href="/desk/llms-full.txt">llms-full.txt</a>. A desk 640px wide.</p>`,
    )
  })

  const edit = (file: string, from: string | RegExp, to: string) => {
    const before = read(join(site, file))
    const after = before.replace(from, to)
    expect(after, `${file}: ${from}`).not.toBe(before)
    writeFileSync(join(site, file), after)
  }

  function fails(...said: string[]) {
    const r = siteCheck(site)
    expect(r.status).toBe(1)
    for (const s of said) expect(r.out).toContain(s)
  }

  it('passes when all three are the same release’s', () => {
    const r = siteCheck(site)
    expect(r.out).toBe(`The page, llms.txt and llms-full.txt are all Desk ${V}'s.\n`)
    expect(r.status).toBe(0)
  })

  it('fails when llms-full.txt is another release’s', () => {
    edit('llms-full.txt', `# Desk ${V}:`, '# Desk 1.2.2:')
    fails("llms-full.txt isn't 1.2.3's")
  })

  it('compares versions as text: a dot is not any character', () => {
    edit('llms-full.txt', `# Desk ${V}:`, '# Desk 1x2x3:')
    fails("llms-full.txt isn't 1.2.3's")
  })

  it('fails when llms.txt is another release’s', () => {
    edit('llms.txt', new RegExp(V.replaceAll('.', '\\.'), 'g'), '1.2.2')
    fails("llms-full.txt isn't 1.2.2's")
  })

  it('fails when llms.txt links a page at another tag', () => {
    edit('llms.txt', `/desk/v${V}/HIG.md`, '/desk/v1.2.2/HIG.md')
    fails('llms.txt names a release other than 1.2.3', '/v1.2.2')
  })

  it('fails when the page links another release’s download, even beside this one’s', () => {
    edit('index.html', '</p>', `<a href="${REPO}/releases/download/v1.2.2/desk-docs-1.2.2.zip">old</a></p>`)
    fails('index.html names a release other than 1.2.3', 'releases/download/v1.2.2', 'desk-docs-1.2.2')
  })

  it('fails when the page’s SHA-256 link is another release’s', () => {
    edit('index.html', `releases/tag/v${V}`, 'releases/tag/v1.2.2')
    fails(`doesn't link ${REPO}/releases/tag/v${V}`, 'releases/tag/v1.2.2')
  })

  it('fails when the page’s text names another release', () => {
    edit('index.html', `Desk ${V}’s`, 'Desk 1.2.2’s')
    fails('index.html names a release other than 1.2.3', 'Desk 1.2.2')
  })

  it('fails when the page doesn’t link the site’s llms.txt or llms-full.txt', () => {
    edit('index.html', 'href="/desk/llms.txt"', 'href="/desk/"')
    edit('index.html', 'href="/desk/llms-full.txt"', 'href="/desk/"')
    fails("doesn't link /desk/llms.txt", "doesn't link /desk/llms-full.txt")
  })

  it('fails when a file is missing', () => {
    rmSync(join(site, 'llms-full.txt'), { recursive: true, force: true })
    fails('llms-full.txt is missing')
  })
})
