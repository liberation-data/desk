#!/usr/bin/env node
// Runs scripts/bump-downstream.mjs against stand-ins, for test/scripts/bump-downstream.test.ts: GitHub's API and npm's
// registry served from here, and bare git repositories in a throwaway folder. Prints, as JSON, what the script said,
// its exit code, and every write it asked GitHub for. Nothing here reaches the real GitHub or npm.
//
//   node bump-downstream-fixture.mjs <scenario>     scenario: one of SCENARIOS' keys
import { execFileSync, spawn } from 'node:child_process'
import { createVerify, generateKeyPairSync } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT = fileURLToPath(new URL('../../scripts/bump-downstream.mjs', import.meta.url))
const APP_ID = '12345'
const DESK = '@liberation-data/desk'
/** The app's bot, as GitHub names it from the app's slug. */
const BOT = 'desk-bump[bot]'
const HOUR = 3_600_000

const pkg = pin => `{\n  "name": "app",\n  "version": "1.0.0",\n  "devDependencies": {\n    "${DESK}": "${pin}",\n    "vite": "^7.0.0"\n  }\n}\n`
const lock = version => JSON.stringify({
  name: 'app', version: '1.0.0', lockfileVersion: 3, requires: true,
  packages: {
    '': { name: 'app', version: '1.0.0', devDependencies: { [DESK]: version, vite: '^7.0.0' } },
    [`node_modules/${DESK}`]: { version, resolved: `https://registry.npmjs.org/${DESK}/-/desk-${version}.tgz`, integrity: 'sha512-old', dev: true, license: 'Apache-2.0' },
  },
}, null, 2) + '\n'
const behind = { 'package.json': pkg('0.63.0'), 'package-lock.json': lock('0.63.0') }
const one = files => ({ 1: { 'private-org/behind': files } })

/** A pull request in private-org/behind: the app's rolling bump at 0.63.0 unless [over] says otherwise. */
const pr = (number, over = {}) => ({
  number,
  state: 'open',
  title: 'Bump Desk to 0.63.0',
  body: 'Bumps it.\n\n- 0.63.0 (https://github.com/liberation-data/desk/releases/tag/v0.63.0): `package.json`, and the lock that records each.',
  user: { login: BOT },
  head: { ref: 'desk-bump', sha: 'tip1', repo: { full_name: 'private-org/behind' } },
  base: { ref: 'main' },
  labels: [],
  auto_merge: null,
  node_id: `PR_${number}`,
  ...over,
})
/** A commit past main on the branch, as GitHub's compare lists it: the app's (verified), unless [over] says whose. */
const ahead = (...commits) => ({ ahead_by: commits.length, commits: commits.map(over => ({ author: { login: BOT }, commit: { verification: { verified: true } }, ...over })) })
const person = { author: { login: 'someone' }, commit: { verification: { verified: true } } }
const red = [{ name: 'build', status: 'completed', conclusion: 'success' }, { name: 'test', status: 'completed', conclusion: 'failure' }]
const green = [{ name: 'build', status: 'completed', conclusion: 'success' }, { name: 'e2e', status: 'in_progress', conclusion: null }]

/**
 * Each scenario's repositories, by installation, and what the stand-in GitHub holds for them: [repos] by name, with its
 * pull requests, its desk-bump branch's tip, what compare says is on that branch past main, whether auto-merge can be
 * turned on, and its head's checks.
 */
const SCENARIOS = {
  // One behind, at the root and in a folder; one already on the version.
  opens: { installations: { 1: { 'private-org/behind': { ...behind, 'web/package.json': pkg('^0.63.0'), 'web/package-lock.json': lock('0.63.0') } }, 2: { 'other-org/current': { 'package.json': pkg('0.64.0'), 'package-lock.json': lock('0.64.0') } } } },
  // The rolling pull request is open on the release before, labelled red, and the app's pull requests from an earlier
  // script's branches are open too: one older, one newer (two jobs a moment apart). A person's from such a branch, and
  // one from a fork, are theirs.
  rolling: {
    installations: one(behind),
    repos: { 'private-org/behind': {
      branch: 'tip1',
      compare: ahead({}, {}),
      pulls: [
        pr(7, { labels: [{ name: 'desk-bump-failed' }] }),
        pr(5, { title: 'Bump Desk to 0.62.0', head: { ref: 'desk-bump/0.62.0', sha: 'old5', repo: { full_name: 'private-org/behind' } } }),
        pr(6, { title: 'Bump Desk to 0.65.0', head: { ref: 'desk-bump/0.65.0', sha: 'old6', repo: { full_name: 'private-org/behind' } } }),
        pr(4, { user: { login: 'someone' }, head: { ref: 'desk-bump/0.61.0', sha: 'old4', repo: { full_name: 'private-org/behind' } } }),
        pr(3, { head: { ref: 'desk-bump/0.60.0', sha: 'old3', repo: { full_name: 'someone/behind-fork' } } }),
      ],
    } },
  },
  // Main is on the version already: by hand, while the rolling pull request waited.
  ahead: {
    installations: one({ 'package.json': pkg('0.64.0'), 'package-lock.json': lock('0.64.0') }),
    repos: { 'private-org/behind': { branch: 'tip1', pulls: [pr(7), pr(5, { title: 'Bump Desk to 0.62.0', head: { ref: 'desk-bump/0.62.0', sha: 'old5', repo: { full_name: 'private-org/behind' } } })] } },
  },
  // Main is on the version, and a person's commit is on the bump pull request and on a leftover's branch: neither is closed.
  aheadShared: {
    installations: one({ 'package.json': pkg('0.64.0'), 'package-lock.json': lock('0.64.0') }),
    repos: { 'private-org/behind': {
      branch: 'tip1', compare: ahead({}, person), compares: { old5: ahead(person) },
      pulls: [pr(7), pr(5, { title: 'Bump Desk to 0.62.0', head: { ref: 'desk-bump/0.62.0', sha: 'old5', repo: { full_name: 'private-org/behind' } } })],
    } },
  },
  // Main is past the version, by semver: 0.100.0 sorts before 0.64.0 as a string.
  past: { installations: one({ 'package.json': pkg('0.100.0'), 'package-lock.json': lock('0.100.0') }), repos: { 'private-org/behind': { pulls: [pr(7)] } } },
  // A rerun: the rolling pull request is on this version already, auto-merge on.
  rerun: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}, person), pulls: [pr(7, { title: 'Bump Desk to 0.64.0', auto_merge: { merge_method: 'squash' } })] } } },
  // The rolling pull request is on a newer release: an older release's job ran a moment after the newer one's.
  newer: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', pulls: [pr(7, { title: 'Bump Desk to 0.65.0' })] } } },
  // A rerun, with a person's commit on the pull request and auto-merge off.
  rerunShared: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}, person), pulls: [pr(7, { title: 'Bump Desk to 0.64.0' })] } } },
  // Main changed a workflow since the branch was made, and the app has no Workflows permission.
  workflows: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}), pulls: [pr(7)], refusePatch: 'refusing to allow a GitHub App to create or update workflow `.github/workflows/ci.yml` without `workflows` permission' } } },
  // The rolling pull request has a person's commit: their fix for the release before.
  fixed: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}, person), pulls: [pr(7)] } } },
  // The branch is there with no pull request: an earlier run stopped between them.
  orphan: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}) } } },
  // The branch is there with no pull request, and a person's commit on it.
  taken: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead(person) } } },
  // A person's commit on the branch whose pull request was merged since: its tip is that pull request's head.
  merged: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}, person), pulls: [pr(7, { state: 'closed', merged_at: '2026-01-01T00:00:00Z' })] } } },
  // The app's commit, but not verified (not made through GitHub's API): the app's name alone doesn't make it the app's.
  unverified: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({ commit: { verification: { verified: false } } }), pulls: [pr(7)] } } },
  // Compare lists fewer commits than the branch is ahead by (it lists 250 at most): the rest are unseen, so not the app's.
  crowded: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: { ...ahead({}), ahead_by: 300 }, pulls: [pr(7)] } } },
  // An open pull request from a branch desk-bump of another repository of the same owner (a fork): not the app's bump.
  forked: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}), pulls: [pr(7, { head: { ref: 'desk-bump', sha: 'tip1', repo: { full_name: 'private-org/behind-fork' } } })] } } },
  // A pull request from desk-bump that a person opened.
  theirs: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}), pulls: [pr(7, { user: { login: 'someone' } })] } } },
  // An earlier script's desk-bump/<version> branches are still there, and no desk-bump: git can't have both.
  // Each is deleted, its open pull request closed first, when it holds nothing of a person's.
  blocked: { installations: one(behind), repos: { 'private-org/behind': {
    oldBranches: { 'desk-bump/0.62.0': 'old5', 'desk-bump/0.61.0': 'old4' },
    compares: { old5: ahead({}), old4: ahead({}, person) },
    pulls: [
      pr(5, { title: 'Bump Desk to 0.62.0', head: { ref: 'desk-bump/0.62.0', sha: 'old5', repo: { full_name: 'private-org/behind' } } }),
      pr(4, { state: 'closed', title: 'Bump Desk to 0.61.0', head: { ref: 'desk-bump/0.61.0', sha: 'old4', repo: { full_name: 'private-org/behind' } } }),
    ],
  } } },
  // One holds a person's commit, with no pull request: nothing is written.
  blockedTaken: { installations: one(behind), repos: { 'private-org/behind': { oldBranches: { 'desk-bump/0.62.0': 'old5', 'desk-bump/0.61.0': 'old4' }, compares: { old5: ahead({}), old4: ahead(person) } } } },
  // One has an open pull request of a newer release: not a leftover, so nothing is written.
  blockedNewer: { installations: one(behind), repos: { 'private-org/behind': {
    oldBranches: { 'desk-bump/0.65.0': 'old6' }, compares: { old6: ahead({}) },
    pulls: [pr(6, { title: 'Bump Desk to 0.65.0', head: { ref: 'desk-bump/0.65.0', sha: 'old6', repo: { full_name: 'private-org/behind' } } })],
  } } },
  // The app's open pull request from an earlier bump's branch, with a person's commit on it: no leftover, so it stays
  // open, and nothing is written.
  blockedShared: { installations: one(behind), repos: { 'private-org/behind': {
    oldBranches: { 'desk-bump/0.62.0': 'old5' }, compares: { old5: ahead({}, person) },
    pulls: [pr(5, { title: 'Bump Desk to 0.62.0', head: { ref: 'desk-bump/0.62.0', sha: 'old5', repo: { full_name: 'private-org/behind' } } })],
  } } },
  // A person's pull request into an earlier bump's branch: deleting the branch would close it, so nothing is written.
  blockedBase: { installations: one(behind), repos: { 'private-org/behind': {
    oldBranches: { 'desk-bump/0.62.0': 'old5' }, compares: { old5: ahead({}) },
    pulls: [
      pr(5, { title: 'Bump Desk to 0.62.0', head: { ref: 'desk-bump/0.62.0', sha: 'old5', repo: { full_name: 'private-org/behind' } } }),
      pr(8, { title: 'Fix the bump', user: { login: 'someone' }, head: { ref: 'fix', sha: 'fix8', repo: { full_name: 'private-org/behind' } }, base: { ref: 'desk-bump/0.62.0' } }),
    ],
  } } },
  // A person's own branch under desk-bump/, with nothing past main: not an earlier bump's, so it isn't deleted.
  blockedOther: { installations: one(behind), repos: { 'private-org/behind': { oldBranches: { 'desk-bump/0.62.0': 'old5', 'desk-bump/wip': 'wip1' }, compares: { old5: ahead({}), wip1: ahead() } } } },
  // An open pull request of the app's from desk-bump into a branch other than the default one.
  otherBase: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}), pulls: [pr(7, { base: { ref: 'release' } })] } } },
  // Auto-merge refused for another reason: the repository allows no squash merges.
  nosquash: { installations: one(behind), repos: { 'private-org/behind': { autoMerge: 'Merge method squash merging is not allowed on this repository' } } },
  // Auto-merge is on already, with a method a person chose.
  chosen: { installations: one(behind), repos: { 'private-org/behind': { branch: 'tip1', compare: ahead({}), pulls: [pr(7, { auto_merge: { merge_method: 'rebase' } })] } } },
  // The repository doesn't allow auto-merge.
  noauto: { installations: one(behind), repos: { 'private-org/behind': { autoMerge: 'Pull request Auto merge is not allowed for this repository' } } },
  // Its default branch requires no checks, so GitHub won't hold a merge for them.
  unprotected: { installations: one(behind), repos: { 'private-org/behind': { autoMerge: 'Pull request is in clean status' } } },
  // The first repository's commit fails; the second is bumped all the same.
  fails: { installations: { 1: { 'private-org/broken': behind, 'private-org/behind': behind } }, failTrees: ['private-org/broken'] },
  // GitHub refuses the pull request with an error that names the owner alone.
  named: { installations: one(behind), pullError: 'A pull request already exists for secret-owner:desk-bump.' },
  // The installation's repositories can't be listed: a 404, which is no empty list.
  unlisted: { installations: one(behind), unlisted: true },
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
  stale: { installations: one(behind), latest: '0.65.0' },
  // The registry doesn't have the version at first, then drops a request, then cuts its answer off, then has it; and its
  // latest is the release before until it is asked again.
  late: { installations: one(behind), late: true },

  // The sweep. A bump whose head failed a check five hours ago, beside a repository with no bump open.
  red: { sweep: true, installations: { 1: { 'private-org/behind': behind, 'private-org/quiet': behind } }, repos: { 'private-org/behind': { pulls: [pr(7)], runs: red, age: 5 * HOUR } } },
  // A failed commit status, rather than a check run.
  redStatus: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7)], runs: green, statuses: [{ context: 'ci', state: 'error' }], age: 5 * HOUR } } },
  // Failed, but its head is new: the repository's own automation may still finish the bump.
  young: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7)], runs: red, age: HOUR / 6 } } },
  // Labelled by an earlier sweep, and still red.
  stillRed: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7, { labels: [{ name: 'desk-bump-failed' }] })], runs: red, age: 5 * HOUR } } },
  // Labelled by an earlier sweep, and fixed since.
  recovered: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7, { labels: [{ name: 'desk-bump-failed' }] })], runs: green, age: 5 * HOUR } } },
  // A release moved the branch while the sweep looked.
  movedRed: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7)], runs: red, age: 5 * HOUR, movedTo: 'tip2' } } },
  // A check run cancelled (replaced, or stopped by a person) beside passing ones: no verdict, so not red.
  cancelled: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7)], runs: [...green, { name: 'test', status: 'completed', conclusion: 'cancelled' }], age: 5 * HOUR } } },
  // A person's pull request from desk-bump, red: not the app's, so not the sweep's.
  theirsRed: { sweep: true, installations: one(behind), repos: { 'private-org/behind': { pulls: [pr(7, { user: { login: 'someone' } })], runs: red, age: 5 * HOUR } } },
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
    // No user or system config, as for the script below: one that signs commits fails here when gpg does.
    const gitEnv = { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1' }
    const git = (cwd, ...args) => execFileSync('git', args, { cwd, env: gitEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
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
        const state = structuredClone(scenario.repos?.[full] ?? {})
        repos.push({ id: repos.length + 100, full_name: full, installation: Number(installation), head: git(work, 'rev-parse', 'HEAD').trim(), pulls: state.pulls ?? [], ...state })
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
        if (path === '/app' || path.startsWith('/app/')) {
          const [h, p, sig] = auth.split('.')
          const ok = sig && createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, sig, 'base64url') && JSON.parse(Buffer.from(p, 'base64url')).iss === APP_ID
          if (!ok) { denied.push(path); return json(res, 401, { message: 'bad JWT' }) }
          if (path === '/app') return json(res, 200, { slug: 'desk-bump' })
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
        // GraphQL: auto-merge, on the pull request its node id names, in a repository the token reaches.
        if (path === '/graphql' && req.method === 'POST') {
          const repo = repos.find(x => x.pulls.some(p => p.node_id === body.variables?.id))
          if (!repo || !holder.repos.includes(repo.full_name)) return json(res, 200, { errors: [{ message: 'Could not resolve to a node' }] })
          writes.push({ repo: repo.full_name, what: 'POST /graphql', body, permissions: holder.permissions })
          if (repo.autoMerge) return json(res, 200, { data: null, errors: [{ type: 'UNPROCESSABLE', message: repo.autoMerge }] })
          return json(res, 200, { data: { enablePullRequestAutoMerge: { clientMutationId: null } } })
        }
        const r = /^\/repos\/([^/]+\/[^/]+)(\/.*)?$/.exec(path)
        if (!r) return json(res, 404, { message: 'not found' })
        const [, full, rest = ''] = r
        // A token for one repository reaches only that one.
        if (!holder.repos.includes(full)) { denied.push(`${req.method} ${path}`); return json(res, 404, { message: 'not found' }) }
        const repo = repos.find(x => x.full_name === full)
        const write = () => writes.push({ repo: full, what: `${req.method} ${decodeURIComponent(rest)}`, body, permissions: holder.permissions })
        if (req.method === 'GET' && rest === '') return json(res, 200, { full_name: full, default_branch: 'main' })
        if (req.method === 'GET' && rest === '/git/ref/heads/desk-bump') {
          return repo.branch ? json(res, 200, { ref: 'refs/heads/desk-bump', object: { sha: repo.branch } }) : json(res, 404, { message: 'Not Found' })
        }
        if (req.method === 'GET' && rest === '/git/matching-refs/heads/desk-bump/') {
          return json(res, 200, Object.entries(repo.oldBranches ?? {}).map(([name, sha]) => ({ ref: `refs/heads/${name}`, object: { sha } })))
        }
        if (req.method === 'GET' && rest.startsWith('/compare/')) {
          const sha = decodeURIComponent(rest).replace(/^\/compare\/main\.\.\./, '')
          // Any other head is the app's alone: nothing past main.
          if (repo.compares?.[sha]) return json(res, 200, repo.compares[sha])
          return json(res, 200, (sha === repo.branch && repo.compare) || { ahead_by: 0, commits: [] })
        }
        if (req.method === 'GET' && rest.startsWith('/git/commits/')) {
          return json(res, 200, { sha: rest.slice('/git/commits/'.length), committer: { date: new Date(Date.now() - (repo.age ?? 0)).toISOString() } })
        }
        if (req.method === 'GET' && rest === '/pulls') {
          const state = url.searchParams.get('state') ?? 'open'
          const head = url.searchParams.get('head')
          const into = url.searchParams.get('base')
          const page = Number(url.searchParams.get('page') ?? 1)
          const found = repo.pulls.filter(p => (state === 'all' || p.state === state)
            && (!head || `${p.head.repo.full_name.split('/')[0]}:${p.head.ref}` === head) && (!into || p.base.ref === into))
          return json(res, 200, page === 1 ? found : [])
        }
        const one = /^\/pulls\/(\d+)$/.exec(rest)
        if (req.method === 'GET' && one) {
          const pull = repo.pulls.find(p => p.number === Number(one[1]))
          return json(res, 200, repo.movedTo ? { ...pull, head: { ...pull.head, sha: repo.movedTo } } : pull)
        }
        if (req.method === 'PATCH' && one) {
          write()
          const pull = repo.pulls.find(p => p.number === Number(one[1]))
          Object.assign(pull, body)
          return json(res, 200, pull)
        }
        const checks = /^\/commits\/([^/]+)\/(check-runs|status)$/.exec(rest)
        if (req.method === 'GET' && checks) {
          if (checks[2] === 'status') return json(res, 200, { state: 'pending', statuses: repo.statuses ?? [] })
          const page = Number(url.searchParams.get('page') ?? 1)
          return json(res, 200, { total_count: (repo.runs ?? []).length, check_runs: page === 1 ? repo.runs ?? [] : [] })
        }
        if (req.method === 'PATCH' && rest.startsWith('/git/refs/heads/')) {
          if (repo.refusePatch) return json(res, 422, { message: repo.refusePatch })
          write()
          return json(res, 200, { ref: rest })
        }
        if (req.method === 'DELETE' && rest.startsWith('/git/refs/heads/')) {
          write()
          delete repo.oldBranches?.[decodeURIComponent(rest.slice('/git/refs/heads/'.length))]
          return json(res, 204)
        }
        if (req.method === 'DELETE' && rest.startsWith('/issues/')) {
          write()
          return json(res, 200, [])
        }
        if (req.method === 'POST') {
          write()
          if (rest === '/git/trees') {
            if ((scenario.failTrees ?? []).includes(full)) return json(res, 500, { message: `server error for /repos/${full}` })
            return json(res, 201, { sha: 'tree1' })
          }
          if (rest === '/git/commits') return json(res, 201, { sha: 'commit1', parents: body.parents, head: repo.head })
          // Git keeps no branch beside one that its name is a folder of: desk-bump and desk-bump/0.62.0 can't both be.
          if (rest === '/git/refs' && Object.keys(repo.oldBranches ?? {}).some(name => name.startsWith(`${body.ref.replace('refs/heads/', '')}/`))) {
            return json(res, 422, { message: 'Reference cannot be created' })
          }
          if (rest === '/git/refs') return json(res, 201, { ref: body.ref })
          if (rest === '/pulls' && scenario.pullError) return json(res, 422, { message: 'Validation Failed', errors: [{ message: scenario.pullError }] })
          if (rest === '/pulls') {
            const pull = { number: 50, node_id: 'PR_50', html_url: `https://github.com/${full}/pull/50`, auto_merge: null, labels: [], ...body }
            repo.pulls.push(pull)
            return json(res, 201, pull)
          }
          if (/^\/issues\/\d+\/(comments|labels)$/.test(rest)) return json(res, 201, {})
        }
        return json(res, 404, { message: 'not found' })
      })
    })
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    const base = `http://127.0.0.1:${server.address().port}`
    const run = await new Promise(resolve => {
      const child = spawn(process.execPath, [SCRIPT, scenario.sweep ? '--sweep' : '0.64.0'], {
        env: {
          PATH: process.env.PATH,
          // The run's own temp folder (desk#393): the script's scratch goes there, not in the machine's.
          TMPDIR: process.env.TMPDIR,
          HOME: root,
          GIT_CONFIG_NOSYSTEM: '1',
          GITHUB_STEP_SUMMARY: join(root, 'summary.md'),
          DESK_BUMP_APP_ID: APP_ID,
          DESK_BUMP_PRIVATE_KEY: privateKey.export({ type: 'pkcs1', format: 'pem' }).toString(),
          DESK_BUMP_TEST_API: base,
          DESK_BUMP_TEST_REGISTRY: `${base}/registry`,
          DESK_BUMP_TEST_GIT: `file://${join(root, 'git')}`,
          DESK_BUMP_TEST_RETRY_MS: '10',
          // Every git the script starts, its children's children too, so a test can see none is left in the background.
          GIT_TRACE2_EVENT: join(root, 'git-trace.json'),
        },
      })
      let out = '', err = ''
      child.stdout.on('data', d => { out += d })
      child.stderr.on('data', d => { err += d })
      child.on('close', code => resolve({ code, out, err }))
    })
    server.close()
    let summary = ''
    try { summary = readFileSync(join(root, 'summary.md'), 'utf8') } catch {}
    const heads = Object.fromEntries(repos.map(r => [r.full_name, r.head]))
    // A git that detaches (auto maintenance after a fetch) runs on in the clone as the script removes it (desk#542).
    let gits = []
    try {
      gits = readFileSync(join(root, 'git-trace.json'), 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line))
        .filter(e => e.event === 'cmd_name').map(e => e.name)
    } catch {}
    process.stdout.write(JSON.stringify({ ...run, summary, writes, denied, heads, asked, tagsAsked, gits }))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

main(process.argv[2]).catch(error => {
  process.stderr.write(String(error.stack ?? error))
  process.exitCode = 1
})
