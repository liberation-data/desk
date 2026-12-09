#!/usr/bin/env node
// Opens a "Bump Desk to <version>" pull request in each repository the desk-bump GitHub App is installed on, once a
// release is on npm (publish.yml's bump job). See RELEASING.md.
//
//   node scripts/bump-downstream.mjs <version>      DESK_BUMP_APP_ID and DESK_BUMP_PRIVATE_KEY in the environment
//
// No repository is named here: the app's installations say which take part, so one opts in or out by installing or
// removing the app. In each, every tracked package.json that pins @liberation-data/desk in dependencies or
// devDependencies gets the new version, with the range operator it had (`0.63.0` becomes `0.64.0`, `^0.63.0` becomes
// `^0.64.0`), and the package-lock.json that records it (beside it, or a workspaces root's above it) gets the new
// version's entry from npm's manifest. Desk has no dependencies of its own, so that entry is the whole change to the lock, and no install runs: a repository's private
// dependencies need no credentials here. A release that adds a dependency, or a peer the lock doesn't have, is refused
// for that repository, to be bumped by hand.
//
// The change is committed through GitHub's API, so the commit is the app's and verified, on a branch desk-bump/<version>.
// A repository already on the version or past it, or with that branch and a pull request from it already (a rerun), is
// left alone; the branch with no pull request (a run that stopped between them) is bumped again and moved, unless a
// person's commit is on it. Each repository gets a token for itself alone. One that fails doesn't stop the others; the run fails at the end.
//
// This repository is public, and so are its runs' logs and summaries, while a repository the app is installed on may
// not be: the run names none. Each is "repository N", in the order the app lists them, and its name, its pull
// request's address and its tokens are masked in the log. The pull request is found on the repository's side.
import { execFileSync } from 'node:child_process'
import { createSign } from 'node:crypto'
import { appendFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { fileURLToPath } from 'node:url'
import { compare, parse } from './release-version.mjs'

export const DESK = '@liberation-data/desk'
/*
 * Where GitHub's API, npm's registry and the repositories' git are: these, except in this script's own test
 * (test/scripts/bump-downstream.test.ts), which points them at stand-ins.
 */
const API = process.env.DESK_BUMP_TEST_API ?? 'https://api.github.com'
const REGISTRY = process.env.DESK_BUMP_TEST_REGISTRY ?? 'https://registry.npmjs.org'
const GIT = process.env.DESK_BUMP_TEST_GIT ?? 'https://github.com'
/** How long to wait between asks of a registry that doesn't have the version yet. */
const REGISTRY_RETRY_MS = Number(process.env.DESK_BUMP_TEST_RETRY_MS ?? 15_000)
const VERSION = /^\d+\.\d+\.\d+$/
/** A pin this bumps: an exact version, or one with ^ or ~. Anything else (a tag, a URL, `workspace:`) is left as it is. */
const PIN = /^([~^]?)(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/
/** The package.json sections whose pin moves. A peer range is the package's promise to its users, so it stays. */
export const SECTIONS = ['dependencies', 'devDependencies']
/** A lock entry's fields, in the order npm writes them, so the lock's diff is the version's lines alone. */
const FLAGS = ['dev', 'optional', 'devOptional', 'peer']
const FROM_MANIFEST = ['license', 'peerDependencies', 'peerDependenciesMeta', 'bin', 'engines', 'funding']

/**
 * [text], a package.json, with Desk pinned at [version] in each section that pins it, written as it was otherwise.
 * Null when no section pins Desk with a version below [version]. A pin at it or past it (a prerelease of the next, or a
 * later release when an older one's bump is run again) stays.
 */
export function bumpManifest(text, version) {
  const json = parseJson(text, 'a package.json')
  const pins = SECTIONS.filter(s => typeof json[s]?.[DESK] === 'string' && PIN.test(json[s][DESK])
    && compare(parse(json[s][DESK].replace(PIN, '$2')), parse(version)) < 0)
  if (!pins.length) return null
  let out = text
  for (const section of pins) {
    const old = json[section][DESK]
    const next = old.replace(PIN, `$1${version}`)
    // The section's own text, from its key to its closing brace: Desk's line inside it, and nowhere else.
    const at = sectionAt(out, section)
    const line = new RegExp(`("${escape(DESK)}"\\s*:\\s*)"${escape(old)}"`)
    const body = out.slice(at.start, at.end)
    if (!line.test(body)) throw new Error(`can't find ${section}'s ${DESK} line`)
    out = out.slice(0, at.start) + body.replace(line, `$1"${next}"`) + out.slice(at.end)
    json[section][DESK] = next
  }
  if (JSON.stringify(parseJson(out, 'the bumped package.json')) !== JSON.stringify(json)) throw new Error('the edit changed more than the pins')
  return out
}

/**
 * [text], a package-lock.json (lockfileVersion 2 or 3), with Desk at [version]: the pins of [dir]'s package (the lock's
 * key for it, '' for the lock's own) as [manifest], its package.json now, and the copy of Desk it installs as
 * [published], npm's manifest of the version, unless that copy is at the version or past it. A copy installed under
 * another package is left: it is there because that package's range didn't take the pinned one. Throws when the
 * version needs more than its own entry changed.
 */
export function bumpLock(text, dir, manifest, published) {
  const lock = parseJson(text, 'a package-lock.json')
  if (!(lock.lockfileVersion >= 2) || !lock.packages) throw new Error('the lock predates lockfileVersion 2: bump it with npm')
  for (const field of ['dependencies', 'optionalDependencies']) {
    if (Object.keys(published[field] ?? {}).length) throw new Error(`Desk ${published.version} has ${field}: bump it with npm`)
  }
  const own = lock.packages[dir]
  if (!own) throw new Error(`the lock has no package at '${dir}'`)
  for (const section of SECTIONS) if (own[section]?.[DESK] !== undefined && manifest[section]?.[DESK] !== undefined) own[section][DESK] = manifest[section][DESK]
  // The package's own copy, or the one hoisted to the lock's root that it shares.
  const key = [posix.join(dir, 'node_modules', DESK), `node_modules/${DESK}`].find(k => lock.packages[k])
  if (!key) throw new Error('the lock has no installed Desk')
  const old = lock.packages[key]
  // A copy at the version or past it (an older release's bump run again, a package beside pinning a later one) stays:
  // the new pin's range takes it, as the old one did, and moving it back would break the pin that chose it.
  if (PIN.test(old.version ?? '') && compare(parse(old.version), parse(published.version)) >= 0) return write(lock, text)
  const required = name => !published.peerDependenciesMeta?.[name]?.optional
  const missing = Object.keys(published.peerDependencies ?? {}).filter(name => required(name) && !old.peerDependencies?.[name])
  if (missing.length) throw new Error(`Desk ${published.version} adds the peer ${missing.join(', ')}: bump it with npm`)
  const entry = { version: published.version, resolved: published.dist.tarball, integrity: published.dist.integrity }
  for (const flag of FLAGS) if (old[flag] !== undefined) entry[flag] = old[flag]
  for (const field of FROM_MANIFEST) if (published[field] !== undefined) entry[field] = published[field]
  lock.packages[key] = entry
  // A lockfileVersion 2 lock keeps npm 6's tree too, with the root's copy at the top: it moves with the entry, or the
  // next install rewrites it. A copy of a workspace's own is nested there in a way this doesn't follow.
  if (lock.dependencies?.[DESK]) {
    if (key !== `node_modules/${DESK}`) throw new Error(`the lockfileVersion 2 lock has Desk under '${dir}': bump it with npm`)
    Object.assign(lock.dependencies[DESK], { version: entry.version, resolved: entry.resolved, integrity: entry.integrity })
  }
  return write(lock, text)
}

/** [lock] written as [text], the lock it was read from, is. */
function write(lock, text) {
  const out = JSON.stringify(lock, null, indentOf(text)) + (text.endsWith('\n') ? '\n' : '')
  // npm keeps a lock's line endings, so a CRLF lock stays CRLF and its diff is the version's lines alone.
  return text.includes('\r\n') ? out.replaceAll('\n', '\r\n') : out
}

/** Where [section]'s object is in [text]: from its key to just past its closing brace. */
function sectionAt(text, section) {
  const key = new RegExp(`"${section}"\\s*:\\s*\\{`).exec(text)
  if (!key) throw new Error(`no ${section} in package.json`)
  let depth = 0, inString = false
  for (let i = key.index + key[0].length - 1; i < text.length; i++) {
    const c = text[i]
    if (inString) { if (c === '\\') i++; else if (c === '"') inString = false; continue }
    if (c === '"') inString = true
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return { start: key.index, end: i + 1 }
  }
  throw new Error(`${section} doesn't close`)
}

/**
 * [text] parsed, or an error naming [what] alone: JSON.parse's own quotes the text, which here is a private
 * repository's, into the public log.
 */
function parseJson(text, what) {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`${what} isn't valid JSON`)
  }
}

const escape = s => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
const indentOf = text => /\n([ \t]+)"/.exec(text)?.[1] ?? 2

/** A JWT that says it is the app, for its own endpoints, good for nine minutes. */
export function appJwt(appId, privateKey, now = Math.floor(Date.now() / 1000)) {
  const part = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const unsigned = `${part({ alg: 'RS256', typ: 'JWT' })}.${part({ iat: now - 60, exp: now + 540, iss: String(appId) })}`
  return `${unsigned}.${createSign('RSA-SHA256').update(unsigned).sign(privateKey, 'base64url')}`
}

/**
 * GitHub's API as [token] (a JWT or an installation token): the answer's JSON, or an Error naming its status. A 404 is
 * an error too, unless [orNull] says it means "there is none".
 */
function github(token) {
  const call = async (method, path, body, orNull = false) => {
    const response = await fetch(path.startsWith('https:') ? path : API + path, {
      method,
      headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${token}`, 'x-github-api-version': '2022-11-28' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(30_000),
    })
    if (response.status === 404 && orNull) return null
    if (!response.ok) throw new Error(`${method} ${path.replace(API, '')}: ${response.status} ${(await response.text()).slice(0, 300)}`)
    return response.status === 204 ? null : response.json()
  }
  /** Every page of a list, [pick] taking the items from each answer. */
  const all = async (path, pick = page => page) => {
    const items = []
    for (let page = 1; ; page++) {
      const answer = await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`)
      const got = pick(answer)
      items.push(...got)
      if (got.length < 100) return items
    }
  }
  return { call, all }
}

/** npm's manifest of Desk [version], waiting up to [waitMs] for the registry to have it: a publish takes a moment to show. */
async function publishedManifest(version, waitMs = 10 * 60_000) {
  const until = Date.now() + waitMs
  for (;;) {
    // A request that fails outright (the network, a timeout) is asked again too, like a registry without the version.
    const response = await fetch(`${REGISTRY}/${DESK.replace('/', '%2F')}/${version}`, { signal: AbortSignal.timeout(30_000) }).catch(() => null)
    if (response?.ok) {
      // A body cut off midway is asked again too.
      const manifest = await response.json().catch(() => null)
      if (manifest?.version === version && manifest.dist?.tarball && manifest.dist?.integrity) return manifest
    }
    if (Date.now() > until) throw new Error(`npm doesn't have ${DESK}@${version} after ${waitMs / 60_000} minutes`)
    await new Promise(resolve => setTimeout(resolve, REGISTRY_RETRY_MS))
  }
}

/** Runs git with [token] as the credential of its requests, never on its command line or in a remote's URL. */
function git(args, { cwd, token }) {
  const auth = Buffer.from(`x-access-token:${token}`).toString('base64')
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader', GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${auth}` },
  })
}

/** Bumps [repo] (owner/name) to [published]'s version as [token], a token for it alone: what happened, in a line. */
async function bumpRepository(repo, token, published) {
  const version = published.version
  const branch = `desk-bump/${version}`
  const { call } = github(token)
  const about = await call('GET', `/repos/${repo}`)
  // The branch with a pull request from it (open, merged or closed) is a bump done. With none, a run stopped between the
  // two: this one bumps again, on the default branch as it is now, and moves the branch there.
  const ref = await call('GET', `/repos/${repo}/git/ref/heads/${encodeURIComponent(branch)}`, undefined, true)
  const leftover = Boolean(ref)
  if (leftover) {
    const pulls = await call('GET', `/repos/${repo}/pulls?state=all&head=${encodeURIComponent(`${repo.split('/')[0]}:${branch}`)}`)
    if (pulls.length) return `left alone: ${branch} is there already`
    // Moving it drops what it has, so it moves only when it holds this script's commit alone: one made through the API
    // (verified), with its message, on one parent. A person's commit on it, or a branch they made, stays theirs.
    const tip = await call('GET', `/repos/${repo}/git/commits/${ref.object.sha}`)
    if (!tip.verification?.verified || tip.parents.length !== 1 || !tip.message.startsWith(`Bump Desk to ${version}\n\n`)) {
      throw new Error(`${branch} has commits this didn't make and no pull request: bump it by hand`)
    }
  }
  const base = about.default_branch
  const dir = mkdtempSync(join(tmpdir(), 'desk-bump-'))
  try {
    // The default branch's newest commit, its files fetched only as read.
    git(['clone', '--quiet', '--depth', '1', '--filter=blob:none', '--no-checkout', '--branch', base, `${GIT}/${repo}.git`, dir], { token })
    const head = git(['rev-parse', 'HEAD'], { cwd: dir, token }).trim()
    // NUL-separated, so a path git would quote (one with a space or a non-ASCII letter) comes back as it is.
    const tracked = git(['ls-tree', '-r', '-z', '--name-only', 'HEAD'], { cwd: dir, token }).split('\0').filter(Boolean)
    const has = new Set(tracked)
    const show = path => git(['show', `HEAD:${path}`], { cwd: dir, token })
    const files = []
    for (const path of tracked.filter(p => posix.basename(p) === 'package.json' && !p.split('/').includes('node_modules'))) {
      const text = show(path)
      // One that doesn't name Desk is no concern of this, even when it isn't JSON (a test's broken fixture).
      if (!text.includes(DESK)) continue
      const next = bumpManifest(text, version)
      if (next === null) continue
      files.push({ path, content: next })
      // The lock that records it: the one beside it, else the nearest above it that has it as a package (a workspaces
      // root's). A package.json no lock records changes alone.
      for (let at = posix.dirname(path); ; at = posix.dirname(at)) {
        const lockPath = posix.join(at, 'package-lock.json')
        if (has.has(lockPath)) {
          const known = files.find(f => f.path === lockPath)
          const lockText = known?.content ?? show(lockPath)
          const key = posix.relative(at, posix.dirname(path))
          if (key === '' || parseJson(lockText, 'a package-lock.json').packages?.[key]) {
            const content = bumpLock(lockText, key, JSON.parse(next), published)
            if (known) known.content = content
            else files.push({ path: lockPath, content })
            break
          }
        }
        if (at === '.') break
      }
    }
    if (!files.length) return `left alone: nothing pins ${DESK} below ${version}`
    const tree = await call('POST', `/repos/${repo}/git/trees`, {
      base_tree: head,
      tree: files.map(({ path, content }) => ({ path, mode: '100644', type: 'blob', content })),
    })
    const message = `Bump Desk to ${version}\n\n${files.map(f => `- ${f.path}`).join('\n')}`
    const commit = await call('POST', `/repos/${repo}/git/commits`, { message, tree: tree.sha, parents: [head] })
    if (leftover) await call('PATCH', `/repos/${repo}/git/refs/heads/${encodeURIComponent(branch)}`, { sha: commit.sha, force: true })
    else await call('POST', `/repos/${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: commit.sha })
    const pull = await call('POST', `/repos/${repo}/pulls`, {
      title: `Bump Desk to ${version}`,
      head: branch,
      base,
      body: [
        `${DESK} ${version} is on npm: https://github.com/liberation-data/desk/releases/tag/v${version}`,
        '',
        `This sets it in ${files.filter(f => posix.basename(f.path) === 'package.json').map(f => `\`${f.path}\``).join(', ')}, and the lock that records each. Opened by Desk's release.`,
      ].join('\n'),
    })
    return `opened ${pull.html_url}`
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

async function main([version]) {
  if (!VERSION.test(version ?? '')) throw new Error('usage: bump-downstream.mjs <version>, a release version such as 0.64.0')
  const appId = process.env.DESK_BUMP_APP_ID
  const key = process.env.DESK_BUMP_PRIVATE_KEY
  if (!appId || !key) throw new Error('DESK_BUMP_APP_ID and DESK_BUMP_PRIVATE_KEY must be set')
  const published = await publishedManifest(version)
  // Signed afresh for each request: one JWT lasts nine minutes, and a run through many repositories can take longer.
  const app = () => github(appJwt(appId, key))
  const results = []
  /** A line of the report: [label] for the repository, [text] with its [names] (its own, its owner's) put as the label. */
  const report = (label, names, ok, text) =>
    results.push({ ok, line: `${label}: ${names.filter(Boolean).reduce((said, name) => said.replaceAll(name, label), text)}` })
  for (const installation of await app().all('/app/installations')) {
    const owner = `installation ${installation.id}`
    // The owner alone shows in some of GitHub's errors ("a pull request already exists for <owner>:<branch>").
    const login = installation.account?.login
    if (login) console.log(`::add-mask::${login}`)
    let repos
    try {
      const listing = await app().call('POST', `/app/installations/${installation.id}/access_tokens`, { permissions: { metadata: 'read' } })
      console.log(`::add-mask::${listing.token}`)
      repos = await github(listing.token).all('/installation/repositories', page => page.repositories ?? [])
    } catch (error) {
      report(owner, [login], false, String(error.message ?? error))
      continue
    }
    for (const repo of repos) {
      const label = `repository ${results.length + 1}`
      console.log(`::add-mask::${repo.full_name}`)
      try {
        const scoped = await app().call('POST', `/app/installations/${installation.id}/access_tokens`, {
          repository_ids: [repo.id],
          permissions: { contents: 'write', pull_requests: 'write', metadata: 'read' },
        })
        console.log(`::add-mask::${scoped.token}`)
        const what = await bumpRepository(repo.full_name, scoped.token, published)
        report(label, [repo.full_name, login], true, what.replace(/^opened https:\/\/\S+/, 'opened its pull request'))
      } catch (error) {
        report(label, [repo.full_name, login], false, String(error.message ?? error))
      }
    }
  }
  const lines = results.length ? results.map(r => `- ${r.ok ? '' : 'FAILED: '}${r.line}`) : ['- No repository has the app installed.']
  const summary = [`### Bump Desk to ${version} downstream`, '', ...lines].join('\n')
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  for (const failed of results.filter(r => !r.ok)) console.log(`::error::${failed.line}`)
  return results.every(r => r.ok) ? 0 : 1
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code }, error => {
    console.error(`::error::${error.message ?? error}`)
    process.exitCode = 1
  })
}
