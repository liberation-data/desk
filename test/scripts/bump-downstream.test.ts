import { execFileSync } from 'node:child_process'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { appJwt, bumpLock, bumpManifest } from '../../scripts/bump-downstream.mjs'

/*
 * A release opens a pull request bumping Desk in each repository that installs the bump app. These check the edit it
 * makes: the pins alone, written as they were, and the lock's Desk entry from npm's manifest, with no install.
 */

const manifest = (sections: Record<string, Record<string, string>>, extra = '') =>
  `{\n  "name": "app",\n  "version": "1.0.0",${extra}\n${Object.entries(sections).map(([s, deps]) =>
    `  "${s}": {\n${Object.entries(deps).map(([k, v]) => `    "${k}": "${v}"`).join(',\n')}\n  }`).join(',\n')}\n}\n`

const published = (version: string, more: Record<string, unknown> = {}) => ({
  name: '@liberation-data/desk',
  version,
  license: 'Apache-2.0',
  description: 'not in a lock',
  peerDependencies: { react: '^19.0.0' },
  peerDependenciesMeta: { react: { optional: true } },
  dist: { tarball: `https://registry.npmjs.org/@liberation-data/desk/-/desk-${version}.tgz`, integrity: `sha512-${version}` },
  ...more,
})

const lock = (pin: string, installed: Record<string, unknown> = {}) => JSON.stringify({
  name: 'app',
  version: '1.0.0',
  lockfileVersion: 3,
  requires: true,
  packages: {
    '': { name: 'app', version: '1.0.0', devDependencies: { '@liberation-data/desk': pin, vite: '^7.0.0' } },
    'node_modules/@liberation-data/desk': {
      version: '0.63.0',
      resolved: 'https://registry.npmjs.org/@liberation-data/desk/-/desk-0.63.0.tgz',
      integrity: 'sha512-old',
      dev: true,
      license: 'Apache-2.0',
      peerDependencies: { react: '^19.0.0' },
      peerDependenciesMeta: { react: { optional: true } },
    },
    'node_modules/vite': { version: '7.0.0', dev: true },
    ...installed,
  },
}, null, 2) + '\n'

describe('the pins', () => {
  it('moves an exact pin, and keeps ^ and ~, in dependencies and devDependencies', () => {
    const text = manifest({ dependencies: { '@liberation-data/desk': '^0.63.0', react: '^19.0.0' }, devDependencies: { '@liberation-data/desk': '0.63.0' } })
    const out = bumpManifest(text, '0.64.0')!
    expect(JSON.parse(out).dependencies['@liberation-data/desk']).toBe('^0.64.0')
    expect(JSON.parse(out).devDependencies['@liberation-data/desk']).toBe('0.64.0')
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': '~0.63.1' } }), '0.64.0')).toContain('"~0.64.0"')
  })

  it('changes only the pin lines, so the diff is theirs alone', () => {
    const text = manifest({ devDependencies: { '@liberation-data/desk': '0.63.0' } }, '\n  "overrides": { "@liberation-data/desk": "0.63.0" },')
    const out = bumpManifest(text, '0.64.0')!
    expect(out).toBe(text.replace('"@liberation-data/desk": "0.63.0"\n', '"@liberation-data/desk": "0.64.0"\n'))
    expect(JSON.parse(out).overrides['@liberation-data/desk']).toBe('0.63.0')
  })

  it('leaves a package with no pin, one already at the version, a peer range, and a pin that is no version', () => {
    expect(bumpManifest(manifest({ dependencies: { react: '^19.0.0' } }), '0.64.0')).toBeNull()
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': '0.64.0' } }), '0.64.0')).toBeNull()
    expect(bumpManifest(manifest({ peerDependencies: { '@liberation-data/desk': '^0.63.0' } }), '0.64.0')).toBeNull()
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': 'latest' } }), '0.64.0')).toBeNull()
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': 'github:liberation-data/desk#main' } }), '0.64.0')).toBeNull()
  })

  it("leaves a pin past the version: an older release's bump, run again, moves nothing back", () => {
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': '^0.65.0' } }), '0.64.0')).toBeNull()
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': '0.65.0-rc.1' } }), '0.64.0')).toBeNull()
    // A prerelease of the version comes before it.
    expect(bumpManifest(manifest({ devDependencies: { '@liberation-data/desk': '0.64.0-rc.1' } }), '0.64.0')).toContain('"0.64.0"')
  })

  it("names no part of a package.json that isn't JSON: it is a private repository's, and the log is public", () => {
    expect(() => bumpManifest('{ "name": "private-thing", oops }', '0.64.0')).toThrow(/^a package.json isn't valid JSON$/)
    expect(() => bumpManifest('<<<<<<< private-thing', '0.64.0')).toThrow(/^a package.json isn't valid JSON$/)
  })
})

describe('the lock', () => {
  const bumped = (text: string, more: Record<string, unknown> = {}) =>
    JSON.parse(bumpLock(text, '', { devDependencies: { '@liberation-data/desk': '0.64.0' } }, published('0.64.0', more)))

  it("pins the package as its package.json now does, and takes Desk's entry from npm's manifest, keeping its flags", () => {
    const out = bumped(lock('0.63.0'))
    expect(out.packages[''].devDependencies).toEqual({ '@liberation-data/desk': '0.64.0', vite: '^7.0.0' })
    const entry = out.packages['node_modules/@liberation-data/desk']
    expect(entry).toEqual({
      version: '0.64.0',
      resolved: 'https://registry.npmjs.org/@liberation-data/desk/-/desk-0.64.0.tgz',
      integrity: 'sha512-0.64.0',
      dev: true,
      license: 'Apache-2.0',
      peerDependencies: { react: '^19.0.0' },
      peerDependenciesMeta: { react: { optional: true } },
    })
    // npm's order, so only the version's lines change.
    expect(Object.keys(entry)).toEqual(['version', 'resolved', 'integrity', 'dev', 'license', 'peerDependencies', 'peerDependenciesMeta'])
    expect(out.packages['node_modules/vite']).toEqual({ version: '7.0.0', dev: true })
  })

  it('writes the lock as npm does: its indent, a newline at the end, and nothing else changed', () => {
    const text = lock('0.63.0')
    const out = bumpLock(text, '', { devDependencies: { '@liberation-data/desk': '0.64.0' } }, published('0.64.0'))
    const changed = out.split('\n').filter((line, i) => line !== text.split('\n')[i])
    expect(changed).toEqual([
      '        "@liberation-data/desk": "0.64.0",',
      '      "version": "0.64.0",',
      '      "resolved": "https://registry.npmjs.org/@liberation-data/desk/-/desk-0.64.0.tgz",',
      '      "integrity": "sha512-0.64.0",',
    ])
  })

  it("leaves a copy installed under another package: that package's range chose it", () => {
    const nested = { 'node_modules/kit/node_modules/@liberation-data/desk': { version: '0.60.0', resolved: 'x', integrity: 'y', dev: true } }
    const out = bumped(lock('0.63.0', nested))
    expect(out.packages['node_modules/@liberation-data/desk'].version).toBe('0.64.0')
    expect(out.packages['node_modules/kit/node_modules/@liberation-data/desk']).toEqual(nested['node_modules/kit/node_modules/@liberation-data/desk'])
  })

  it('keeps a CRLF lock CRLF', () => {
    const text = lock('0.63.0').replaceAll('\n', '\r\n')
    const out = bumpLock(text, '', { devDependencies: { '@liberation-data/desk': '0.64.0' } }, published('0.64.0'))
    expect(out.split('\r\n').filter((line, i) => line !== text.split('\r\n')[i])).toHaveLength(4)
    expect(out.replaceAll('\r\n', '')).not.toContain('\n')
  })

  it('refuses a release that needs more than its own entry: a dependency, or a peer the lock lacks', () => {
    expect(() => bumped(lock('0.63.0'), { dependencies: { tslib: '^2.0.0' } })).toThrow(/has dependencies/)
    expect(() => bumped(lock('0.63.0'), { peerDependencies: { react: '^19.0.0', 'react-dom': '^19.0.0' } })).toThrow(/adds the peer react-dom/)
    // An optional peer installs nothing, so it needs nothing.
    expect(bumped(lock('0.63.0'), {
      peerDependencies: { react: '^19.0.0', three: '*' },
      peerDependenciesMeta: { react: { optional: true }, three: { optional: true } },
    }).packages['node_modules/@liberation-data/desk'].peerDependencies).toEqual({ react: '^19.0.0', three: '*' })
  })

  it('makes only the plain change, and leaves any other lock to be bumped by hand', () => {
    // Not lockfileVersion 3.
    const v2 = JSON.parse(lock('0.63.0'))
    v2.lockfileVersion = 2
    expect(() => bumped(JSON.stringify(v2))).toThrow(/lockfileVersion 2, not 3: bump it by hand$/)
    expect(() => bumped(JSON.stringify({ lockfileVersion: 1, dependencies: {} }))).toThrow(/bump it by hand$/)
    // No Desk at the root.
    const none = JSON.parse(lock('0.63.0'))
    delete none.packages['node_modules/@liberation-data/desk']
    expect(() => bumped(JSON.stringify(none))).toThrow(/no Desk at its root: bump it by hand$/)
    // A workspace member with a Desk of its own.
    const own = JSON.parse(lock('0.63.0'))
    own.packages['packages/ui'] = { name: 'ui', devDependencies: { '@liberation-data/desk': '0.63.0' } }
    own.packages['packages/ui/node_modules/@liberation-data/desk'] = { version: '0.62.0', resolved: 'x', integrity: 'y', dev: true }
    expect(() => bumpLock(JSON.stringify(own), 'packages/ui', { devDependencies: { '@liberation-data/desk': '0.64.0' } }, published('0.64.0')))
      .toThrow(/'packages\/ui' installs a Desk of its own: bump it by hand$/)
    // A root copy past the version: another package pins a later one.
    const at = (version: string) => ({ 'node_modules/@liberation-data/desk': { version, resolved: 'x', integrity: 'sha512-old', dev: true } })
    expect(() => bumped(lock('0.63.0', at('0.65.0')))).toThrow(/Desk is 0.65.0, past 0.64.0: bump it by hand$/)
    // An installed package that takes the root's copy: its range chose 0.63.0. Named by nothing, as it may be private.
    for (const s of ['dependencies', 'peerDependencies']) {
      const kit = { 'node_modules/@private/kit': { version: '1.0.0', resolved: 'x', integrity: 'y', dev: true, [s]: { '@liberation-data/desk': '^0.63.0' } } }
      expect(() => bumped(lock('0.63.0', kit))).toThrow(/^an installed package needs Desk too: bump it by hand$/)
    }
    // One with a copy nearer it takes that, so the root's is Desk's own.
    const nested = { 'node_modules/a/node_modules/kit': { version: '1.0.0', resolved: 'x', integrity: 'y', dev: true, dependencies: { '@liberation-data/desk': '^0.62.0' } },
      'node_modules/a/node_modules/@liberation-data/desk': { version: '0.62.0', resolved: 'x', integrity: 'y', dev: true } }
    expect(bumped(lock('0.63.0', nested)).packages['node_modules/@liberation-data/desk'].version).toBe('0.64.0')
    // Another package of the lock's own on the root's copy with a range this doesn't move: one it can't read, one past the
    // version, or one below it in a section no bump moves. Below it in dependencies, its own package.json's bump moves it.
    const member = (pins: Record<string, Record<string, string>>) => ({ 'packages/ui': { name: 'ui', ...pins } })
    for (const pins of [{ devDependencies: { '@liberation-data/desk': '0.63.x' } }, { dependencies: { '@liberation-data/desk': '^0.65.0' } },
      { optionalDependencies: { '@liberation-data/desk': '^0.63.0' } }]) {
      expect(() => bumped(lock('0.63.0', member(pins)))).toThrow(/^another package in the lock pins Desk as this can't move: bump it by hand$/)
    }
    expect(bumped(lock('0.63.0', member({ dependencies: { '@liberation-data/desk': '^0.63.0' } }))).packages['packages/ui'].dependencies)
      .toEqual({ '@liberation-data/desk': '^0.63.0' })
  })

  it('moves the pins alone when the root copy is the version already: another package of the lock moved it this run', () => {
    const out = bumped(lock('0.63.0', { 'node_modules/@liberation-data/desk': { version: '0.64.0', resolved: 'x', integrity: 'sha512-old', dev: true } }))
    expect(out.packages[''].devDependencies['@liberation-data/desk']).toBe('0.64.0')
    expect(out.packages['node_modules/@liberation-data/desk'].integrity).toBe('sha512-old')
  })

  it("names no part of a lock that isn't JSON", () => {
    expect(() => bumped('<<<<<<< HEAD private-thing')).toThrow(/^a package-lock.json isn't valid JSON$/)
  })

})

describe("the app's token", () => {
  it('is a JWT the app signed: RS256, issued by the app, good for under ten minutes', () => {
    const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
    const jwt = appJwt(12345, privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(), 1_000_000)
    const [header = '', payload = '', signature = ''] = jwt.split('.')
    const read = (part: string) => JSON.parse(Buffer.from(part, 'base64url').toString())
    expect(read(header)).toEqual({ alg: 'RS256', typ: 'JWT' })
    expect(read(payload)).toEqual({ iat: 999_940, exp: 1_000_540, iss: '12345' })
    const verified = createVerify('RSA-SHA256').update(`${header}.${payload}`).verify(publicKey, signature, 'base64url')
    expect(verified).toBe(true)
  })
})

/*
 * The whole run, against stand-ins for GitHub's API, npm's registry and the repositories' git
 * (bump-downstream-fixture.mjs): which repositories it asks for, with what token, what it commits, and what it says.
 * Nothing reaches the real GitHub.
 */
interface Write {
  repo: string
  what: string
  body: {
    tree?: { path: string; content: string }[]; parents?: string[]; ref?: string; sha?: string; force?: boolean
    head?: string; base?: string; title?: string; body?: string; state?: string; labels?: string[]
    variables?: { id: string }; query?: string
  }
  permissions: unknown
}
interface Run {
  code: number
  out: string
  err: string
  summary: string
  writes: Write[]
  denied: string[]
  heads: Record<string, string>
  asked: number
  tagsAsked: number
  gits: string[]
}

const FIXTURE = decodeURIComponent(new URL('./bump-downstream-fixture.mjs', import.meta.url).pathname)
const run = (scenario: string): Run =>
  JSON.parse(execFileSync('node', [FIXTURE, scenario], { cwd: '.', env: { PATH: process.env.PATH, TMPDIR: process.env.TMPDIR }, encoding: 'utf8' }))
const whats = (writes: Write[]) => writes.map(w => w.what)
const BRANCH_WRITES = /^(POST|PATCH) \/git\/refs/

describe('a release', () => {
  it("opens the bump pull request from desk-bump where Desk is behind, on the default branch's head, and leaves one already on the version", () => {
    const { code, writes, denied, heads } = run('opens')
    expect(code).toBe(0)
    expect(denied).toEqual([])
    expect(writes.every(w => w.repo === 'private-org/behind')).toBe(true)
    expect(whats(writes)).toEqual(['POST /git/trees', 'POST /git/commits', 'POST /git/refs', 'POST /pulls', 'POST /graphql'])
    const [tree, commit, ref, pull] = writes as [Write, Write, Write, Write]
    expect(tree.body.tree!.map(f => f.path)).toEqual(['package.json', 'package-lock.json', 'web/package.json', 'web/package-lock.json'])
    expect(JSON.parse(tree.body.tree![2]!.content).devDependencies['@liberation-data/desk']).toBe('^0.64.0')
    expect(JSON.parse(tree.body.tree![3]!.content).packages['node_modules/@liberation-data/desk'].integrity).toBe('sha512-new')
    expect(commit.body.parents).toEqual([heads['private-org/behind']])
    expect(ref.body.ref).toBe('refs/heads/desk-bump')
    expect(pull.body).toMatchObject({ title: 'Bump Desk to 0.64.0', head: 'desk-bump', base: 'main' })
    expect(pull.body.body).toContain('- 0.64.0 (https://github.com/liberation-data/desk/releases/tag/v0.64.0): `package.json`, `web/package.json`')
    // Its token was for it alone, allowed to write only what a bump writes.
    expect(tree.permissions).toEqual({ contents: 'write', pull_requests: 'write', metadata: 'read' })
  })

  it("leaves no git running in the background: one would write in a clone while it is removed (desk#542)", () => {
    const { code, gits } = run('opens')
    expect(code).toBe(0)
    // The clone's files are fetched as read, so git fetched: that it ran shows the trace saw the lazy fetches.
    expect(gits).toContain('fetch')
    expect(gits.filter(name => name === 'maintenance' || name === 'gc')).toEqual([])
  })

  it('turns auto-merge on, squash, for the pull request it opened', () => {
    const { writes, summary } = run('opens')
    const merge = writes.find(w => w.what === 'POST /graphql')!
    expect(merge.body.query).toMatch(/enablePullRequestAutoMerge\(input: \{ pullRequestId: \$id, mergeMethod: SQUASH \}\)/)
    expect(merge.body.variables).toEqual({ id: 'PR_50' })
    expect(summary).toContain('- repository 1: opened its bump pull request; auto-merge is on')
  })

  it('names no repository in the public log or summary: each is masked, and called by its number', () => {
    const { out, summary } = run('opens')
    expect(out).toContain('::add-mask::private-org/behind')
    expect(out).toContain('::add-mask::other-org/current')
    const unmasked = out.split('\n').filter(line => !line.startsWith('::add-mask::')).join('\n') + summary
    expect(unmasked).not.toMatch(/private-org|other-org|secret-owner|ghs_|github\.com\/private/)
    expect(summary).toContain('- repository 2: left alone')
  })

  it('moves the open bump pull request to a new release: the branch from main, a new title, a line added, the red label off', () => {
    const { code, writes, summary, heads } = run('rolling')
    expect(code).toBe(0)
    expect(whats(writes)).toEqual([
      'POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/desk-bump', 'PATCH /pulls/7',
      'DELETE /issues/7/labels/desk-bump-failed', 'POST /graphql', 'POST /issues/5/comments', 'PATCH /pulls/5',
    ])
    expect(writes[1]!.body.parents).toEqual([heads['private-org/behind']])
    expect(writes[2]!.body).toEqual({ sha: 'commit1', force: true })
    const retitled = writes[3]!.body
    expect(retitled.title).toBe('Bump Desk to 0.64.0')
    // The body keeps what it said, a line for each release.
    expect(retitled.body).toMatch(/^Bumps it\.\n\n- 0\.63\.0 .*\n- 0\.64\.0 \(https:\/\/github\.com\/liberation-data\/desk\/releases\/tag\/v0\.64\.0\): `package\.json`, and the lock that records each\.$/)
    expect(writes[5]!.body.variables).toEqual({ id: 'PR_7' })
    expect(summary).toContain('- repository 1: moved its bump pull request to this version; auto-merge is on, and closed 1 older one')
  })

  it("closes the app's leftover pull request from an earlier desk-bump/<version> branch, pointing to the rolling one, and no one else's", () => {
    const { writes } = run('rolling')
    expect(writes.find(w => w.what === 'POST /issues/5/comments')!.body.body).toContain('Replaced by #7')
    expect(writes.find(w => w.what === 'PATCH /pulls/5')!.body).toEqual({ state: 'closed' })
    // A newer release's (#6), a person's (#4), and one from a fork (#3) stay open; no branch but desk-bump is written.
    expect(writes.filter(w => /\/(3|4|6)(\/|$)/.test(w.what))).toEqual([])
    expect(writes.filter(w => BRANCH_WRITES.test(w.what)).map(w => w.what)).toEqual(['PATCH /git/refs/heads/desk-bump'])
  })

  it('closes the bump pull request, and the leftovers, when main is on the version already, and opens nothing', () => {
    const { code, writes, summary } = run('ahead')
    expect(code).toBe(0)
    expect(whats(writes)).toEqual(['POST /issues/7/comments', 'PATCH /pulls/7', 'POST /issues/5/comments', 'PATCH /pulls/5'])
    expect(writes[0]!.body.body).toContain('main pins nothing of @liberation-data/desk below 0.64.0 any more')
    expect(summary).toContain('- repository 1: left alone: nothing pins @liberation-data/desk below 0.64.0; closed its bump pull request, and closed 1 older one')
  })

  it("leaves open a bump or leftover pull request with a person's commit, when main is on the version: closed, it would pass as decided", () => {
    const { code, writes, out, summary } = run('aheadShared')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain("- NOTE: repository 1: left alone: nothing pins @liberation-data/desk below 0.64.0; left its bump pull request open: it has commits the app didn't make")
    expect(out).toContain('::warning::repository 1: left alone')
  })

  it('compares versions as semver: main on 0.100.0 is past 0.64.0', () => {
    const { code, writes } = run('past')
    expect(code).toBe(0)
    expect(whats(writes)).toEqual(['POST /issues/7/comments', 'PATCH /pulls/7'])
  })

  it('leaves the branch and pull request as they are on a rerun for the version they are on', () => {
    const { code, writes, summary } = run('rerun')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain('- repository 1: left alone: its bump pull request is on this version already; auto-merge is on')
  })

  it("leaves auto-merge alone on a rerun whose pull request holds a person's commit", () => {
    const { code, writes, summary } = run('rerunShared')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain("- NOTE: repository 1: left alone: its bump pull request is on this version already; auto-merge left as it is")
  })

  it('says what to do where GitHub refuses to move the branch past a workflow change', () => {
    const { code, writes, summary } = run('workflows')
    expect(code).toBe(1)
    expect(whats(writes)).toEqual(['POST /git/trees', 'POST /git/commits'])
    expect(summary).toContain('- FAILED: repository 1: GitHub refused to move desk-bump past a change to .github/workflows')
  })

  it("leaves a bump pull request on a newer release: an older release's job a moment after the newer one's", () => {
    const { code, writes, summary } = run('newer')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain('- repository 1: left alone: its bump pull request is for a newer release, 0.65.0')
  })

  it("leaves a bump pull request with a person's commit on it: moving the branch would drop their work", () => {
    const { code, writes, summary } = run('fixed')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain("- FAILED: repository 1: its bump pull request has commits the app didn't make: left as it is.")
  })

  it('finishes a bump a run left with its branch and no pull request: bumps again, moves the branch, opens it', () => {
    const { code, writes, summary } = run('orphan')
    expect(code).toBe(0)
    expect(whats(writes)).toEqual(['POST /git/trees', 'POST /git/commits', 'PATCH /git/refs/heads/desk-bump', 'POST /pulls', 'POST /graphql'])
    expect(summary).toContain('- repository 1: opened its bump pull request')
  })

  it("leaves a branch with no pull request that has a person's commit on it", () => {
    const { code, writes, summary } = run('taken')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain("- FAILED: repository 1: desk-bump has commits the app didn't make and no pull request: left as it is.")
  })

  it("moves a branch whose pull request was merged or closed at its tip, a person's commits and all: that work is decided", () => {
    const { code, writes } = run('merged')
    expect(code).toBe(0)
    expect(whats(writes)).toContain('PATCH /git/refs/heads/desk-bump')
    expect(whats(writes)).toContain('POST /pulls')
  })

  it("takes a commit as the app's only when it is verified and complete in what compare lists: an unverified one, or one unseen, is not", () => {
    for (const scenario of ['unverified', 'crowded']) {
      const { code, writes, summary } = run(scenario)
      expect(code).toBe(1)
      expect(writes).toEqual([])
      expect(summary).toContain("- FAILED: repository 1: its bump pull request has commits the app didn't make: left as it is.")
    }
  })

  it("leaves desk-bump alone while a pull request from it, from another repository of the owner's, is open", () => {
    const { code, writes, summary } = run('forked')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain("- FAILED: repository 1: a pull request from desk-bump that isn't the bump is open: left as it is")
  })

  it("leaves desk-bump alone while a pull request from it that isn't the app's is open", () => {
    const { code, writes, summary } = run('theirs')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain("- FAILED: repository 1: a pull request from desk-bump that isn't the bump is open: left as it is")
  })

  it("deletes an earlier script's desk-bump/<version> branches, which leave git no room for desk-bump, closing their pull requests first", () => {
    const { code, writes, summary } = run('blocked')
    expect(code).toBe(0)
    expect(whats(writes)).toEqual([
      'POST /git/trees', 'POST /git/commits',
      'POST /issues/5/comments', 'PATCH /pulls/5', 'DELETE /git/refs/heads/desk-bump/0.62.0', 'DELETE /git/refs/heads/desk-bump/0.61.0',
      'POST /git/refs', 'POST /pulls', 'POST /graphql',
    ])
    expect(writes[2]!.body.body).toContain('This branch is deleted to make room for it.')
    // desk-bump/0.61.0 has a person's commit, but its tip is its closed pull request's head: decided work.
    expect(summary).toContain('- repository 1: opened its bump pull request; auto-merge is on, and closed 1 older one')
  })

  it("writes nothing where an earlier desk-bump/<version> branch holds a person's work, or a pull request that isn't a leftover", () => {
    // blockedBase: a person's pull request into the branch, which deleting it would close.
    for (const scenario of ['blockedTaken', 'blockedNewer', 'blockedShared', 'blockedBase']) {
      const { code, writes, summary } = run(scenario)
      expect(code).toBe(1)
      expect(writes).toEqual([])
      expect(summary).toContain("- FAILED: repository 1: a branch desk-bump/<version> holds work the app didn't make, or a pull request this doesn't close, and git can't have desk-bump beside it: left as it is.")
    }
  })

  it('deletes no branch under desk-bump/ but an earlier bump\'s desk-bump/<version>: another is a person\'s, even with nothing on it', () => {
    const { code, writes, summary } = run('blockedOther')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain("- FAILED: repository 1: a branch under desk-bump/ that isn't an earlier bump's is there, and git can't have desk-bump beside it: left as it is.")
  })

  it("leaves desk-bump alone while the app's pull request from it is open into a branch other than the default one", () => {
    const { code, writes, summary } = run('otherBase')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain("- FAILED: repository 1: a pull request from desk-bump that isn't the bump is open: left as it is")
  })

  it("says what GitHub said, and carries on, where auto-merge is refused for any other reason", () => {
    const { code, summary } = run('nosquash')
    expect(code).toBe(0)
    expect(summary).toContain("- NOTE: repository 1: opened its bump pull request; auto-merge couldn't be turned on (Merge method squash merging is not allowed on this repository): merge it by hand once green")
  })

  it('keeps auto-merge as a person set it: a method they chose stays theirs', () => {
    const { code, writes, summary } = run('chosen')
    expect(code).toBe(0)
    expect(whats(writes)).not.toContain('POST /graphql')
    expect(summary).toContain('- repository 1: moved its bump pull request to this version; auto-merge is on')
  })

  it("says so, and carries on, where the repository doesn't allow auto-merge", () => {
    const { code, out, summary } = run('noauto')
    expect(code).toBe(0)
    expect(summary).toContain('- NOTE: repository 1: opened its bump pull request; auto-merge is not allowed in its settings')
    expect(out).toContain('::warning::repository 1: opened its bump pull request; auto-merge is not allowed')
  })

  it("says so where the default branch requires no checks, rather than merging before they run", () => {
    const { code, writes, summary } = run('unprotected')
    expect(code).toBe(0)
    expect(whats(writes)).not.toContain('PUT /pulls/50/merge')
    expect(summary).toContain('- NOTE: repository 1: opened its bump pull request; auto-merge needs a required check on its default branch')
  })

  it("bumps nothing when npm's latest is a newer release: an older release's job run again", () => {
    const { code, writes, out, summary } = run('stale')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(out).toContain("::notice::npm's latest is 0.65.0, not 0.64.0: nothing to bump.")
    expect(summary).toContain('nothing to bump')
  })

  it('bumps the rest when one fails, then fails, saying which by its number', () => {
    const { code, writes, out, summary } = run('fails')
    expect(code).toBe(1)
    expect(writes.filter(w => w.what === 'POST /pulls').map(w => w.repo)).toEqual(['private-org/behind'])
    expect(summary).toMatch(/- FAILED: repository 1: POST \/repos\/repository 1\/git\/trees: 500/)
    expect(summary).toContain('- repository 2: opened its bump pull request')
    expect(out).toContain('::error::repository 1:')
    expect(summary).not.toContain('private-org')
  })

  it("names no owner when GitHub's error says it alone", () => {
    const { code, out, summary } = run('named')
    expect(code).toBe(1)
    expect(out).toContain('::add-mask::secret-owner')
    expect(summary).toContain('- FAILED: repository 1: POST /repos/repository 1/pulls: 422')
    const unmasked = out.split('\n').filter(line => !line.startsWith('::add-mask::')).join('\n') + summary
    expect(unmasked).not.toMatch(/private-org|secret-owner/)
  })

  it("fails when an installation's repositories can't be listed, rather than finding none", () => {
    const { code, summary } = run('unlisted')
    expect(code).toBe(1)
    expect(summary).toMatch(/- FAILED: installation 1: GET \/installation\/repositories\S*: 404/)
  })

  it("waits for the registry, through a missing version, a dropped request, a cut-off answer and a latest that isn't it yet", () => {
    const { code, summary, asked, tagsAsked } = run('late')
    expect(asked).toBe(4)
    expect(tagsAsked).toBe(2)
    expect(code).toBe(0)
    expect(summary).toContain('- repository 1: opened its bump pull request')
  })

  it("bumps a workspace member in the root's lock, and a project no lock records alone", () => {
    const { code, writes } = run('workspaces')
    expect(code).toBe(0)
    const tree = writes.find(w => w.what === 'POST /git/trees')!.body.tree!
    // The root's lock once, with the root's pin and the member's; a broken package.json that doesn't name Desk is passed by.
    expect(tree.map(f => f.path).sort()).toEqual(['package-lock.json', 'package.json', 'packages/my ui/package.json', 'tools/alone/package.json'])
    const lock = JSON.parse(tree.find(f => f.path === 'package-lock.json')!.content)
    expect(lock.packages['packages/my ui'].devDependencies['@liberation-data/desk']).toBe('0.64.0')
    expect(lock.packages['node_modules/@liberation-data/desk'].version).toBe('0.64.0')
    expect(lock.packages['']).toEqual({ name: 'mono', workspaces: ['packages/*'], devDependencies: { '@liberation-data/desk': '0.64.0' } })
  })

  it('fails a package an override holds to Desk, its own or its workspaces root', () => {
    const { code, writes, summary } = run('overridden')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain('- FAILED: repository 1: an override names Desk: bump it by hand')
    expect(summary).toContain('- FAILED: repository 2: an override names Desk: bump it by hand')
  })

  it("fails a workspace member under a lockfileVersion 1 root, which can't say whether it records the member", () => {
    const { code, writes, summary } = run('oldroot')
    expect(code).toBe(1)
    expect(writes).toEqual([])
    expect(summary).toContain('- FAILED: repository 1: the lock is lockfileVersion 1, not 3: bump it by hand')
  })
})

describe('a sweep', () => {
  it('labels a bump pull request whose checks failed desk-bump-failed, names it by number, and fails the first time', () => {
    const { code, writes, out, summary } = run('red')
    expect(code).toBe(1)
    expect(writes.map(w => [w.what, w.body])).toEqual([['POST /issues/7/labels', { labels: ['desk-bump-failed'] }]])
    expect(summary).toContain('- RED: repository 1: its bump pull request is red: labelled desk-bump-failed')
    expect(summary).toContain('- repository 2: no bump pull request open')
    expect(out).toContain('::error::repository 1: its bump pull request is red')
    // Its token reads checks, and writes no contents.
    expect(writes[0]!.permissions).toEqual({ contents: 'read', pull_requests: 'write', checks: 'read', statuses: 'read', metadata: 'read' })
    const unmasked = out.split('\n').filter(line => !line.startsWith('::add-mask::')).join('\n') + summary
    expect(unmasked).not.toMatch(/private-org|secret-owner|ghs_/)
  })

  it('counts a failed commit status as red too', () => {
    const { code, writes } = run('redStatus')
    expect(code).toBe(1)
    expect(whats(writes)).toEqual(['POST /issues/7/labels'])
  })

  it("gives a new head time: the repository's own automation may still finish the bump", () => {
    const { code, writes, summary } = run('young')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain('failed checks on a head under 3 hours old')
  })

  it('keeps the label on one still red, without failing again', () => {
    const { code, writes, out, summary } = run('stillRed')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain('- RED: repository 1: its bump pull request is still red, labelled desk-bump-failed')
    expect(out).toContain('::warning::repository 1: its bump pull request is still red')
  })

  it('takes the label off once the checks no longer fail', () => {
    const { code, writes } = run('recovered')
    expect(code).toBe(0)
    expect(whats(writes)).toEqual(['DELETE /issues/7/labels/desk-bump-failed'])
  })

  it('labels nothing when a release moved the branch while it looked', () => {
    const { code, writes } = run('movedRed')
    expect(code).toBe(0)
    expect(writes).toEqual([])
  })

  it('takes a cancelled check run as no verdict', () => {
    const { code, writes, summary } = run('cancelled')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain('- repository 1: its bump pull request is green or still running')
  })

  it("leaves a pull request from desk-bump that isn't the app's", () => {
    const { code, writes, summary } = run('theirsRed')
    expect(code).toBe(0)
    expect(writes).toEqual([])
    expect(summary).toContain('- repository 1: no bump pull request open')
  })
})
