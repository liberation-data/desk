#!/usr/bin/env node
// Runs scripts/bump-downstream.mjs against stand-ins, for test/scripts/bump-downstream.test.ts: GitHub's API and npm's
// registry served from here, and bare git repositories in a throwaway folder. Prints, as JSON, what the script said,
// its exit code, and every write it asked GitHub for.
//
//   node bump-downstream-fixture.mjs <scenario>     scenario: one of SCENARIOS' keys
import { execFileSync, spawn } from 'node:child_process'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('../../scripts/bump-downstream.mjs', import.meta.url))
const APP_ID = '12345'
const DESK = '@liberation-data/desk'

const pkg = pin => `{\n  "name": "app",\n  "version": "1.0.0",\n  "devDependencies": {\n    "${DESK}": "${pin}",\n    "vite": "^7.0.0"\n  }\n}\n`
const lock = version => JSON.stringify({
  name: 'app', version: '1.0.0', lockfileVersion: 3, requires: true,
  packages: {
    '': { name: 'app', version: '1.0.0', devDependencies: { [DESK]: version, vite: '^7.0.0' } },
    [`node_modules/${DESK}`]: { version, resolved: `https://registry.npmjs.org/${DESK}/-/desk-${version}.tgz`, integrity: 'sha512-old', dev: true, license: 'Apache-2.0' },
  },
}, null, 2) + '\n'

/** Each scenario's repositories, by installation, and what the stand-in GitHub does differently. */
const SCENARIOS = {
  // One behind, at the root and in a folder; one already on the version.
  opens: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0'), 'web/package.json': pkg('^0.63.0'), 'web/package-lock.json': lock('0.63.0') } }, 2: { 'other-org/current': { 'package.json': pkg('0.64.0'), 'package-lock.json': lock('0.64.0') } } } },
  // The branch is there already: a rerun.
  rerun: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, branches: ['private-org/behind'], pulls: ['private-org/behind'] },
  // The branch is there but its pull request isn't: an earlier run stopped between them.
  orphan: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, branches: ['private-org/behind'] },
  // The branch is there with no pull request, and a person's commit on it.
  taken: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, branches: ['private-org/behind'], branchTip: { message: 'Fix the tests for 0.64.0', verification: { verified: false } } },
  // The first repository's commit fails; the second is bumped all the same.
  fails: { installations: { 1: { 'private-org/broken': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') }, 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, failTrees: ['private-org/broken'] },
  // GitHub refuses the pull request with an error that names the owner alone.
  named: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, pullError: 'A pull request already exists for secret-owner:desk-bump/0.64.0.' },
  // The installation's repositories can't be listed: a 404, which is no empty list.
  unlisted: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, unlisted: true },
  // Workspaces: the root and a member (in a folder with a space) recorded by the root's lock, a project of its own with
  // no lock, and a test's broken package.json that names no Desk.
  workspaces: { installations: { 1: { 'private-org/mono': {
    'package.json': `{\n  "name": "mono",\n  "workspaces": ["packages/*"],\n  "devDependencies": {\n    "${DESK}": "0.63.0"\n  }\n}\n`,
    'package-lock.json': JSON.stringify({ name: 'mono', lockfileVersion: 3, requires: true, packages: {
      '': { name: 'mono', workspaces: ['packages/*'], devDependencies: { [DESK]: '0.63.0' } },
      'packages/my ui': { name: 'ui', devDependencies: { [DESK]: '0.63.0' } },
      'node_modules/ui': { resolved: 'packages/my ui', link: true },
      [`node_modules/${DESK}`]: { version: '0.63.0', resolved: 'x', integrity: 'y', dev: true, license: 'Apache-2.0' },
    } }, null, 2) + '\n',
    'packages/my ui/package.json': pkg('0.63.0'),
    'tools/alone/package.json': pkg('0.63.0'),
    'test/broken/package.json': '{ "name": oops',
  } } } },
  // A member of a root whose lock is lockfileVersion 1, which has no packages to say it records the member.
  oldroot: { installations: { 1: { 'private-org/mono': {
    'package.json': `{\n  "name": "mono",\n  "workspaces": ["packages/*"]\n}\n`,
    'package-lock.json': JSON.stringify({ name: 'mono', lockfileVersion: 1, requires: true, dependencies: { [DESK]: { version: '0.63.0' } } }, null, 2) + '\n',
    'packages/ui/package.json': pkg('0.63.0'),
  } } } },
  // An override names Desk: in the package itself, and in a workspaces root for its member.
  overridden: { installations: { 1: {
    'private-org/own': { 'package.json': pkg('0.63.0').replace('{\n', `{\n  "overrides": { "${DESK}": "0.63.0" },\n`), 'package-lock.json': lock('0.63.0') },
    'private-org/mono': {
      'package.json': `{\n  "name": "mono",\n  "workspaces": ["packages/*"],\n  "overrides": { "${DESK}": "0.63.0" }\n}\n`,
      'package-lock.json': JSON.stringify({ name: 'mono', lockfileVersion: 3, requires: true, packages: {
        '': { name: 'mono', workspaces: ['packages/*'] },
        'packages/ui': { name: 'ui', devDependencies: { [DESK]: '0.63.0' } },
        'node_modules/ui': { resolved: 'packages/ui', link: true },
        [`node_modules/${DESK}`]: { version: '0.63.0', resolved: 'x', integrity: 'y', dev: true, license: 'Apache-2.0' },
      } }, null, 2) + '\n',
      'packages/ui/package.json': pkg('0.63.0'),
    },
  } } },
  // A newer release is out: this one's job, run again, bumps nothing.
  stale: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, latest: '0.65.0' },
  // The registry doesn't have the version at first, then drops a request, then cuts its answer off, then has it; and its
  // latest is the release before until it is asked again.
  late: { installations: { 1: { 'private-org/behind': { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') } } }, late: true },
}

async function main(name) {
  const scenario = SCENARIOS[name]
  if (!scenario) throw new Error(`no scenario ${name}`)
  const root = mkdtempSync(join(tmpdir(), 'desk-bump-fixture-'))
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
  const writes = []
  const denied = []
  const tokens = new Map() // token -> { installation, repos }
  const repos = []
  let asked = 0
  let tagsAsked = 0
  try {
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    for (const [installation, byName] of Object.entries(scenario.installations)) {
      for (const [full, files] of Object.entries(byName)) {
        const work = join(root, 'work', full)
        mkdirSync(work, { recursive: true })
        git(work, 'init', '-q', '-b', 'main')
        for (const [path, text] of Object.entries(files)) {
          mkdirSync(join(work, path, '..'), { recursive: true })
          writeFileSync(join(work, path), text)
        }
        git(work, 'add', '.')
        git(work, '-c', 'user.name=t', '-c', 'user.email=t@example.com', 'commit', '-q', '-m', 'start')
        const bare = join(root, 'git', `${full}.git`)
        mkdirSync(join(bare, '..'), { recursive: true })
        git(root, 'clone', '-q', '--bare', work, bare)
        git(bare, 'config', 'uploadpack.allowFilter', 'true')
        git(bare, 'config', 'uploadpack.allowAnySHA1InWant', 'true')
        repos.push({ id: repos.length + 100, full_name: full, installation: Number(installation), head: git(work, 'rev-parse', 'HEAD').trim() })
      }
    }
    const json = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(body === undefined ? '' : JSON.stringify(body)) }
    const server = createServer((req, res) => {
      let raw = ''
      req.on('data', chunk => { raw += chunk })
      req.on('end', () => {
        const url = new URL(req.url, 'http://x')
        const path = url.pathname
        const body = raw ? JSON.parse(raw) : undefined
        const auth = (req.headers.authorization ?? '').replace(/^Bearer /, '')
        // The registry: Desk's manifest of 0.64.0.
        if (path === `/registry/-/package/${DESK.replace('/', '%2F')}/dist-tags`) {
          tagsAsked++
          if (scenario.late && tagsAsked === 1) return json(res, 200, { latest: '0.63.0' })
          return json(res, 200, { latest: scenario.latest ?? '0.64.0' })
        }
        if (path === `/registry/${DESK.replace('/', '%2F')}/0.64.0`) {
          asked++
          if (scenario.late && asked === 1) return json(res, 404, { error: 'Not found' })
          if (scenario.late && asked === 2) return req.socket.destroy()
          if (scenario.late && asked === 3) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end('{"name": "@liberation-') }
          return json(res, 200, { name: DESK, version: '0.64.0', license: 'Apache-2.0', dist: { tarball: `https://registry.npmjs.org/${DESK}/-/desk-0.64.0.tgz`, integrity: 'sha512-new' } })
        }
        // The app's own endpoints take its JWT, checked against its public key.
        if (path.startsWith('/app/')) {
          const [h, p, sig] = auth.split('.')
          const ok = sig && createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, sig, 'base64url') && JSON.parse(Buffer.from(p, 'base64url')).iss === APP_ID
          if (!ok) { denied.push(path); return json(res, 401, { message: 'bad JWT' }) }
          if (path === '/app/installations') {
            const page = Number(url.searchParams.get('page') ?? 1)
            return json(res, 200, page === 1 ? Object.keys(scenario.installations).map(id => ({ id: Number(id), account: { login: 'secret-owner' } })) : [])
          }
          const m = /^\/app\/installations\/(\d+)\/access_tokens$/.exec(path)
          if (m && req.method === 'POST') {
            const installation = Number(m[1])
            const mine = repos.filter(r => r.installation === installation)
            const scoped = body.repository_ids ? mine.filter(r => body.repository_ids.includes(r.id)) : mine
            const token = `ghs_token_${tokens.size + 1}`
            tokens.set(token, { installation, repos: scoped.map(r => r.full_name), permissions: body.permissions })
            return json(res, 201, { token })
          }
        }
        const holder = tokens.get(auth)
        if (!holder) { denied.push(path); return json(res, 401, { message: 'no token' }) }
        if (path === '/installation/repositories') {
          if (scenario.unlisted) return json(res, 404, { message: 'Not Found' })
          const page = Number(url.searchParams.get('page') ?? 1)
          return json(res, 200, { repositories: page === 1 ? repos.filter(r => r.installation === holder.installation).map(({ id, full_name }) => ({ id, full_name })) : [] })
        }
        const r = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path)
        if (!r) return json(res, 404, { message: 'not found' })
        const [, full, rest = ''] = r
        // A token for one repository reaches only that one.
        if (!holder.repos.includes(full)) { denied.push(`${req.method} ${path}`); return json(res, 404, { message: 'not found' }) }
        const repo = repos.find(x => x.full_name === full)
        if (req.method === 'GET' && rest === '') return json(res, 200, { full_name: full, default_branch: 'main' })
        if (req.method === 'GET' && rest.startsWith('/git/ref/heads/')) {
          return (scenario.branches ?? []).includes(full) ? json(res, 200, { ref: 'x', object: { sha: 'tip1' } }) : json(res, 404, { message: 'Not Found' })
        }
        // The branch's tip: an earlier run's commit, unless the scenario says whose else.
        if (req.method === 'GET' && rest === '/git/commits/tip1') {
          return json(res, 200, { message: 'Bump Desk to 0.64.0\n\n- package.json', parents: [{ sha: repo.head }], verification: { verified: true }, ...scenario.branchTip })
        }
        if (req.method === 'GET' && rest === '/pulls') {
          const asked = url.searchParams.get('head') === `${full.split('/')[0]}:desk-bump/0.64.0` && url.searchParams.get('state') === 'all'
          return json(res, 200, asked && (scenario.pulls ?? []).includes(full) ? [{ number: 7 }] : [])
        }
        if (req.method === 'PATCH' && rest.startsWith('/git/refs/heads/')) {
          writes.push({ repo: full, what: `PATCH ${decodeURIComponent(rest)}`, body, permissions: holder.permissions })
          return json(res, 200, { ref: rest })
        }
        if (req.method === 'POST') {
          writes.push({ repo: full, what: rest, body, permissions: holder.permissions })
          if (rest === '/git/trees') {
            if ((scenario.failTrees ?? []).includes(full)) return json(res, 500, { message: `server error for /repos/${full}` })
            return json(res, 201, { sha: 'tree1' })
          }
          if (rest === '/git/commits') return json(res, 201, { sha: 'commit1', parents: body.parents, head: repo.head })
          if (rest === '/git/refs') return json(res, 201, { ref: body.ref })
          if (rest === '/pulls' && scenario.pullError) return json(res, 422, { message: 'Validation Failed', errors: [{ message: scenario.pullError }] })
          if (rest === '/pulls') return json(res, 201, { html_url: `https://github.com/${full}/pull/7` })
        }
        return json(res, 404, { message: 'not found' })
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const run = await new Promise(resolve => {
      const child = spawn(process.execPath, [SCRIPT, '0.64.0'], {
        env: {
          PATH: process.env.PATH,
          HOME: root,
          GIT_CONFIG_NOSYSTEM: '1',
          GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
          DESK_BUMP_APP_ID: APP_ID,
          DESK_BUMP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
          DESK_BUMP_TEST_API: base,
          DESK_BUMP_TEST_REGISTRY: `${base}/registry`,
          DESK_BUMP_TEST_GIT: `file://${join(root, 'git')}`,
          DESK_BUMP_TEST_RETRY_MS: '10',
        },
      })
      let out = '', err = ''
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { err += d })
      child.on('close', code => resolve({ code, out, err }))
    })
    server.close()
    let summary = ''
    try { summary = (await import('node:fs')).readFileSync(join(root, 'summary.md'), 'utf8') } catch {}
    const heads = Object.fromEntries(repos.map(r => [r.full_name, r.head]))
    process.stdout.write(JSON.stringify({ ...run, summary, writes, denied, heads, asked, tagsAsked }))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

main(process.argv[2]).catch(error => {
  process.stderr.write(String(error.stack ?? error))
  process.exitCode = 1
})
