#!/usr/bin/env node
// Keeps one "Bump Desk to <version>" pull request in each repository the desk-bump GitHub App is installed on, moved to
// each release once it is on npm (publish.yml's bump job), and labels one whose checks fail (desk-bump-sweep.yml). See
// RELEASING.md.
//
//   node scripts/bump-downstream.mjs <version>      the release's bump
//   node scripts/bump-downstream.mjs --sweep        label the bump pull requests whose checks failed
//
// Both take DESK_BUMP_APP_ID and DESK_BUMP_PRIVATE_KEY from the environment.
//
// No repository is named here: the app's installations say which take part, so one opts in or out by installing or
// removing the app. It bumps only to npm's `latest`: run for any other version (an older release's job run again after
// a newer release), it does nothing and says so.
//
// It makes only the plain change, the one it can prove right, and leaves anything else to be bumped by hand, failing
// that repository so the run shows red (the release itself is done by then). Every tracked package.json that pins
// @liberation-data/desk below the version, in dependencies or devDependencies, gets the version with the range operator
// it had (`0.63.0` becomes `0.64.0`, `^0.63.0` becomes `^0.64.0`). The package-lock.json that records it, beside it or a
// workspaces root's above it, gets Desk's entry from npm's manifest, with no install, so a repository's private
// dependencies need no credentials here. That is all a release of Desk changes in a lock when the lock is
// lockfileVersion 3, Desk is hoisted to its root with no installed package needing that copy, no other package of the
// lock's own pins it otherwise, no override names it, and the release adds no dependency or required peer: any other
// lock fails that repository.
//
// One pull request per repository, from the branch desk-bump. The change is committed through GitHub's API, so the
// commit is the app's and verified, on the default branch's newest commit; the branch is moved there (force), and the
// app's open pull request from it is retitled to the version with a line added to its body, or one is opened. Auto-merge
// (squash) is turned on, so it merges once its required checks pass; a repository that doesn't allow it is named in
// the summary, and its pull request is merged by hand. The app's open pull requests from an earlier script's
// desk-bump/<version> branches are closed, pointing to the rolling one. Git can't have desk-bump beside those branches,
// so before making it each is deleted, when it holds nothing of a person's (judged as desk-bump is, below) and no pull
// request but a leftover is open from it or into it; one that does, or has, fails that repository, with nothing
// written. A default branch
// already on the version or past it gets no pull request, and the open one is closed with a note. A pull request with
// a person's commit on it is never closed.
//
// It writes no branch but desk-bump, deletes none but desk-bump/<version>, and touches no pull request but the app's
// own from desk-bump or desk-bump/<version>. A branch moves, or is deleted, only when nothing on it is a person's: every
// commit past the default branch is the app's (this script's, or a downstream repository's own automation finishing the
// bump as the app), or its tip is the head of a pull request already merged or closed. A rerun for the version its pull
// request is on leaves the branch as it is. Each repository gets a token for itself alone. One that fails doesn't stop
// the others; the run fails at the end.
//
// The release's run can't wait for downstream checks, so a sweep, every hour, looks at each open bump pull request: one
// whose head has failed checks and is over three hours old (a downstream repository's own automation may still be
// finishing it) is labelled desk-bump-failed, and the sweep that first finds it fails, so it shows on the Actions tab.
// The label comes off once the checks don't fail, or a release moves the branch.
//
// This repository is public, and so are its runs' logs and summaries, while a repository the app is installed on may
// not be: the run names none. Each is "repository N", in the order the app lists them, and its name, its pull
// request's address and its tokens are masked in the log. The pull request is found on the repository's side: the
// app's, from desk-bump, labelled desk-bump-failed when red.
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
 * [text], a package-lock.json, with Desk at [published]'s version: the pins of [dir]'s package (the lock's key for it,
 * '' for the lock's own) as [manifest], its package.json now, and Desk's copy at the lock's root as npm's manifest of the
 * version. Only the plain shape, which is all this proves right: lockfileVersion 3, Desk hoisted to the lock's root, no
 * installed package that needs that copy, the lock's other own packages pinning it as this run leaves it, and a release that changes nothing in the lock but its own entry. Anything else throws, for the bump to be made by hand,
 * with npm. A copy installed under another package is left: that package's range chose it.
 */
export function bumpLock(text, dir, manifest, published) {
  const lock = parseJson(text, 'a package-lock.json')
  if (lock.lockfileVersion !== 3 || !lock.packages) throw new Error(`the lock is lockfileVersion ${lock.lockfileVersion}, not 3: bump it by hand`)
  for (const field of ['dependencies', 'optionalDependencies']) {
    if (Object.keys(published[field] ?? {}).length) throw new Error(`Desk ${published.version} has ${field}: bump it by hand`)
  }
  const own = lock.packages[dir]
  if (!own) throw new Error(`the lock has no package at '${dir}': bump it by hand`)
  if (dir !== '' && lock.packages[posix.join(dir, 'node_modules', DESK)]) throw new Error(`'${dir}' installs a Desk of its own: bump it by hand`)
  const old = lock.packages[`node_modules/${DESK}`]
  if (!old) throw new Error("the lock has no Desk at its root: bump it by hand")
  // An installed package that needs Desk and has no copy nearer it takes the root's, which its own range chose: npm would
  // refuse the version there or nest the old one, so the lock is more than Desk's entry. Its name may be private: unsaid.
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (!key.includes('node_modules/') || key.endsWith(`node_modules/${DESK}`)) continue
    if (!['dependencies', 'optionalDependencies', 'peerDependencies'].some(s => entry[s]?.[DESK] !== undefined)) continue
    let at = key, nearer = false
    while (!nearer) {
      nearer = Boolean(lock.packages[`${at}/node_modules/${DESK}`])
      const up = at.lastIndexOf('/node_modules/')
      if (up < 0) break
      at = at.slice(0, up)
    }
    if (!nearer) throw new Error('an installed package needs Desk too: bump it by hand')
  }
  // The lock's other own packages (its root, workspace members) that take the root's copy must pin it as this run leaves
  // it: at the version, or below it in a section a package.json's bump moves. Any other range may refuse the version.
  for (const [key, entry] of Object.entries(lock.packages)) {
    if (key.includes('node_modules/') || key === dir || (key !== '' && lock.packages[posix.join(key, 'node_modules', DESK)])) continue
    for (const section of [...SECTIONS, 'optionalDependencies']) {
      const pin = entry[section]?.[DESK]
      if (pin === undefined) continue
      const order = PIN.test(pin) ? compare(parse(pin.replace(PIN, '$2')), parse(published.version)) : 1
      if (order > 0 || (order < 0 && !SECTIONS.includes(section))) throw new Error("another package in the lock pins Desk as this can't move: bump it by hand")
    }
  }
  for (const section of SECTIONS) if (own[section]?.[DESK] !== undefined && manifest[section]?.[DESK] !== undefined) own[section][DESK] = manifest[section][DESK]
  // Already moved: by this run, for another package that shares the lock.
  if (old.version === published.version) return write(lock, text)
  if (!PIN.test(old.version ?? '') || compare(parse(old.version), parse(published.version)) > 0) {
    throw new Error(`the lock's Desk is ${old.version}, past ${published.version}: bump it by hand`)
  }
  const required = name => !published.peerDependenciesMeta?.[name]?.optional
  const missing = Object.keys(published.peerDependencies ?? {}).filter(name => required(name) && !old.peerDependencies?.[name])
  if (missing.length) throw new Error(`Desk ${published.version} adds the peer ${missing.join(', ')}: bump it by hand`)
  const entry = { version: published.version, resolved: published.dist.tarball, integrity: published.dist.integrity }
  for (const flag of FLAGS) if (old[flag] !== undefined) entry[flag] = old[flag]
  for (const field of FROM_MANIFEST) if (published[field] !== undefined) entry[field] = published[field]
  lock.packages[`node_modules/${DESK}`] = entry
  return write(lock, text)
}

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

const overridesDesk = json => JSON.stringify(json.overrides ?? {}).includes(`"${DESK}`)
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

/**
 * npm's `latest` for Desk, once it is [version] or past it. One below it is the registry not showing the publish yet
 * (its answers are cached apart), so it is asked again, up to [waitMs]: taken as it is, it would skip this release.
 */
async function latestVersion(version, waitMs = 10 * 60_000) {
  const until = Date.now() + waitMs
  for (;;) {
    const response = await fetch(`${REGISTRY}/-/package/${DESK.replace('/', '%2F')}/dist-tags`, { signal: AbortSignal.timeout(30_000) }).catch(() => null)
    const tags = response?.ok ? await response.json().catch(() => null) : null
    if (VERSION.test(tags?.latest ?? '') && compare(parse(tags.latest), parse(version)) >= 0) return tags.latest
    if (Date.now() > until) throw new Error(`npm's latest for ${DESK} isn't ${version} or past it after ${waitMs / 60_000} minutes`)
    await new Promise(resolve => setTimeout(resolve, REGISTRY_RETRY_MS))
  }
}

/**
 * Runs git with [token] as the credential of its requests, never on its command line or in a remote's URL. With no
 * auto maintenance: the fetch of each file read from the clone starts one, which detaches and runs on in the clone
 * as it is removed (desk#542).
 */
function git(args, { cwd, token }) {
  const auth = Buffer.from(`x-access-token:${token}`).toString('base64')
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
    stdio: ['ignore', 'pipe', 'pipe'],
    env: {
      ...process.env,
      GIT_TERMINAL_PROMPT: '0',
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'http.https://github.com/.extraheader',
      GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${auth}`,
      GIT_CONFIG_KEY_1: 'maintenance.auto',
      GIT_CONFIG_VALUE_1: 'false',
    },
  })
}

/** The branch of the one bump pull request in each repository, moved to each release. */
export const BRANCH = 'desk-bump'
/** The label a sweep puts on a bump pull request whose checks failed, and takes off once they don't. */
export const FAILED_LABEL = 'desk-bump-failed'
/** An earlier script's branch, one per release: their pull requests are closed for the rolling one. */
const OLD_BRANCH = /^desk-bump\/(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/
const TITLE = /^Bump Desk to (\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)$/
/**
 * How long a sweep gives a bump pull request's head before it calls it red: a downstream repository's own automation
 * may finish a bump with a commit of its own (one may wait for another repository's image), and its checks fail until
 * then. A head older than this whose checks failed is one a person must look at.
 */
const GRACE_MS = Number(process.env.DESK_BUMP_TEST_GRACE_MS ?? 3 * 60 * 60_000)
/** A check run's conclusions that make it red. A cancelled run is no verdict: it was replaced, or stopped by a person. */
const RED_RUNS = ['failure', 'timed_out', 'startup_failure']
const RED_STATUSES = ['failure', 'error']
const ENABLE_AUTO_MERGE = 'mutation($id: ID!) { enablePullRequestAutoMerge(input: { pullRequestId: $id, mergeMethod: SQUASH }) { clientMutationId } }'

/** A pull request in [repo] this script may touch: the app's ([bot]'s), from a branch of [repo] itself. */
const isOwn = (pull, repo, bot) => pull.user?.login === bot && pull.head?.repo?.full_name === repo
/** [repo]'s pull requests in [state] from its own branch [branch], every page of them. */
const pullsFrom = (all, repo, branch, state) => all(`/repos/${repo}/pulls?state=${state}&head=${encodeURIComponent(`${repo.split('/')[0]}:${branch}`)}`)

/** The version [pattern] finds in [text], parsed, or null. */
function versionIn(text, pattern) {
  const match = pattern.exec(text ?? '')
  if (!match) return null
  try {
    return parse(match[1])
  } catch {
    return null
  }
}

/**
 * The files [repo]'s default branch, at its newest commit, needs changed to pin Desk at [published]'s version: none when
 * nothing pins it below that. Throws for a repository this can't bump plainly, to be bumped by hand.
 */
async function bumpedFiles(repo, token, base, published) {
  const version = published.version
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
      // npm holds Desk to an override of it (one that differs from a direct pin is refused, EOVERRIDE), so a pin moved
      // past one installs nothing new. It counts in the package itself, and in a workspaces root for its members.
      if (overridesDesk(JSON.parse(next))) throw new Error('an override names Desk: bump it by hand')
      files.push({ path, content: next })
      // The lock that records it: the one beside it, else the nearest above it that has it as a package (a workspaces
      // root's). A package.json no lock records changes alone.
      for (let at = posix.dirname(path); ; at = posix.dirname(at)) {
        const lockPath = posix.join(at, 'package-lock.json')
        if (has.has(lockPath)) {
          const known = files.find(f => f.path === lockPath)
          const lockText = known?.content ?? show(lockPath)
          const key = posix.relative(at, posix.dirname(path))
          // A lock with no packages (lockfileVersion 1) can't say whether it records this one: bumpLock refuses it.
          const packages = parseJson(lockText, 'a package-lock.json').packages
          if (key === '' || !packages || packages[key]) {
            const rootPath = posix.join(at, 'package.json')
            if (key !== '' && has.has(rootPath) && overridesDesk(parseJson(show(rootPath), 'a package.json'))) {
              throw new Error('an override names Desk: bump it by hand')
            }
            const content = bumpLock(lockText, key, JSON.parse(next), published)
            if (known) known.content = content
            else files.push({ path: lockPath, content })
            break
          }
        }
        if (at === '.') break
      }
    }
    return { head, files }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 3 })
  }
}

/**
 * Whether the bump branch, at [sha], holds nothing a person would lose by its being moved: its tip is the head a pull
 * request from it had when it was merged or closed ([done]), or every commit it has past [base] is [bot]'s, verified
 * (made through GitHub's API: this script's, or a downstream repository's own automation finishing the bump as the app).
 */
async function ownBranch(call, repo, base, sha, bot, done) {
  if (done.some(pull => pull.head?.sha === sha)) return true
  const compared = await call('GET', `/repos/${repo}/compare/${encodeURIComponent(base)}...${encodeURIComponent(sha)}`)
  const commits = compared.commits ?? []
  return compared.ahead_by === commits.length
    && commits.every(c => c.author?.login === bot && c.commit?.verification?.verified === true)
}

/**
 * Auto-merge (squash) on [pull], so it merges once its required checks pass: a line saying so, and whether it is on.
 * Never a failure of the repository: one that doesn't allow it has its pull request merged by hand.
 */
async function autoMerge(call, pull) {
  // On already: squash, or a method a person chose for it, which stays theirs.
  if (pull.auto_merge) return { on: true, text: 'auto-merge is on' }
  let said
  try {
    const answer = await call('POST', '/graphql', { query: ENABLE_AUTO_MERGE, variables: { id: pull.node_id } })
    said = answer?.errors?.map(e => e.message).join('; ')
  } catch (error) {
    said = String(error.message ?? error)
  }
  if (!said) return { on: true, text: 'auto-merge is on' }
  if (/auto.?merge is not allowed/i.test(said)) {
    return { on: false, text: "auto-merge is not allowed in its settings (Settings, General, \"Allow auto-merge\"): merge it by hand once green, or allow it" }
  }
  // GitHub enables auto-merge only where checks are required: on a branch that requires none it says the pull request
  // is in "clean status", or that the branch isn't protected. Merging it now would merge it before its checks ran.
  if (/clean status|protected branch|branch protection/i.test(said)) {
    return { on: false, text: 'auto-merge needs a required check on its default branch, and it has none: merge it by hand once green' }
  }
  return { on: false, text: `auto-merge couldn't be turned on (${said}): merge it by hand once green` }
}

/**
 * Bumps [repo] (owner/name) to [published]'s version as [token], a token for it alone, with [bot] the app's login: one
 * pull request from the branch desk-bump, moved to each release. What happened, in a line, and a warning if any.
 */
async function bumpRepository(repo, token, published, bot) {
  const version = published.version
  const target = parse(version)
  const { call, all } = github(token)
  const about = await call('GET', `/repos/${repo}`)
  const base = about.default_branch
  const ours = pull => isOwn(pull, repo, bot)
  const fromBranch = await pullsFrom(all, repo, BRANCH, 'all')
  const open = fromBranch.filter(p => p.state === 'open')
  // Only the app's, into the default branch, is the bump: the branch is moved under any other open from it, so with one
  // the branch is left as it is.
  if (open.some(p => !ours(p) || p.base?.ref !== base)) throw new Error(`a pull request from ${BRANCH} that isn't the bump is open: left as it is`)
  const pull = open[0]
  const pulled = pull ? versionIn(pull.title, TITLE) : null
  // Two releases' jobs a moment apart: the older one leaves the newer one's pull request as it is.
  if (pulled && compare(pulled, target) > 0) return { line: `left alone: its bump pull request is for a newer release, ${pull.title.replace(TITLE, '$1')}` }
  // A pull request this closes is one whose head holds nothing of a person's: closed at a person's commit, it would pass
  // as decided work (ownBranch's [done]) and its branch could be moved or deleted after. One with a person's commit stays
  // open, theirs to merge or close.
  const unshared = async p => ownBranch(call, repo, base, p.head.sha, bot, [])
  const leftovers = []
  for (const p of await all(`/repos/${repo}/pulls?state=open`)) {
    const old = ours(p) ? versionIn(p.head?.ref, OLD_BRANCH) : null
    if (old && compare(old, target) <= 0 && await unshared(p)) leftovers.push(p)
  }
  const close = async (number, why) => {
    await call('POST', `/repos/${repo}/issues/${number}/comments`, { body: why })
    await call('PATCH', `/repos/${repo}/pulls/${number}`, { state: 'closed' })
  }
  let closed = 0
  /** Closes the leftovers not closed yet: a part of the report's line saying how many this run closed. */
  const closeLeftovers = async why => {
    for (const old of leftovers.splice(0)) {
      await close(old.number, why)
      closed++
    }
    return closed ? `, and closed ${closed} older one${closed > 1 ? 's' : ''}` : ''
  }

  const { head, files } = await bumpedFiles(repo, token, base, published)
  if (!files.length) {
    const why = `${base} pins nothing of ${DESK} below ${version} any more, so this has nothing left to do. Closed by Desk's release; the next release ${base} is behind opens a bump again.`
    let line = `left alone: nothing pins ${DESK} below ${version}`
    let warning = false
    if (pull && await unshared(pull)) {
      await close(pull.number, why)
      line += '; closed its bump pull request'
    } else if (pull) {
      line += "; left its bump pull request open: it has commits the app didn't make, so it is theirs to merge or close"
      warning = true
    }
    return { line: line + await closeLeftovers(why), warning }
  }

  let current = pull
  let line
  if (pulled && compare(pulled, target) === 0) {
    // A rerun: the pull request is on this version already, with any commit since left as it is.
    line = 'left alone: its bump pull request is on this version already'
  } else {
    const ref = await call('GET', `/repos/${repo}/git/ref/heads/${BRANCH}`, undefined, true)
    /** The bump's commit on the default branch's head, through the API: the app's, verified. Reachable from no branch until a ref points at it. */
    const makeCommit = async () => {
      const tree = await call('POST', `/repos/${repo}/git/trees`, {
        base_tree: head,
        tree: files.map(({ path, content }) => ({ path, mode: '100644', type: 'blob', content })),
      })
      const message = `Bump Desk to ${version}\n\n${files.map(f => `- ${f.path}`).join('\n')}`
      return call('POST', `/repos/${repo}/git/commits`, { message, tree: tree.sha, parents: [head] })
    }
    let commit
    if (ref) {
      // Moving the branch drops what it has: it moves only when nothing on it is a person's, still to be merged.
      const done = pull ? [] : fromBranch.filter(p => p.state === 'closed')
      if (!await ownBranch(call, repo, base, ref.object.sha, bot, done)) {
        throw new Error(pull
          ? `its bump pull request has commits the app didn't make: left as it is. Merge or close it, then run the bump again`
          : `${BRANCH} has commits the app didn't make and no pull request: left as it is. Delete or rename it, then run the bump again`)
      }
    } else {
      // Git can't hold a branch desk-bump beside desk-bump/<version>, a name it is the folder of, so an earlier script's
      // branches have GitHub refuse it. Each is deleted, its open pull request (a leftover) closed first, if it holds
      // nothing of a person's, as desk-bump itself is judged; with one that does, nothing is written, for a person to
      // clear the way.
      const inTheWay = await call('GET', `/repos/${repo}/git/matching-refs/heads/${BRANCH}/`)
      const doomed = []
      for (const old of inTheWay) {
        const name = old.ref.replace(/^refs\/heads\//, '')
        // Only an earlier script's branch is deleted: any other under desk-bump/ is a person's name for their own.
        if (!OLD_BRANCH.test(name)) throw new Error(`a branch under ${BRANCH}/ that isn't an earlier bump's is there, and git can't have ${BRANCH} beside it: left as it is. Rename or delete it, then run the bump again`)
        const from = await pullsFrom(all, repo, name, 'all')
        // An open pull request into it is closed by GitHub when it is deleted: a person's, which this never closes.
        const into = await all(`/repos/${repo}/pulls?state=open&base=${encodeURIComponent(name)}`)
        const others = [...from.filter(p => p.state === 'open' && !leftovers.some(l => l.number === p.number)), ...into]
        if (others.length || !await ownBranch(call, repo, base, old.object.sha, bot, from.filter(p => p.state === 'closed'))) {
          throw new Error(`a branch ${BRANCH}/<version> holds work the app didn't make, or a pull request this doesn't close, and git can't have ${BRANCH} beside it: left as it is. Merge, close or delete it, then run the bump again`)
        }
        doomed.push(name)
      }
      // The commit first, so a run that can't make it has closed and deleted nothing.
      commit = await makeCommit()
      if (doomed.length) {
        // Closed with a note first: a pull request whose branch is deleted closes without one.
        await closeLeftovers(`Replaced by the one pull request from \`${BRANCH}\` that bumps Desk here, moved to each release. This branch is deleted to make room for it.`)
        for (const name of doomed) await call('DELETE', `/repos/${repo}/git/refs/heads/${name.split('/').map(encodeURIComponent).join('/')}`)
      }
    }
    commit ??= await makeCommit()
    // Moved, the branch takes every change the default branch made since: GitHub refuses that from an app without the
    // Workflows permission when one of them is to .github/workflows.
    if (ref) {
      await call('PATCH', `/repos/${repo}/git/refs/heads/${BRANCH}`, { sha: commit.sha, force: true }).catch(error => {
        if (!/workflow/i.test(String(error.message))) throw error
        throw new Error(`GitHub refused to move ${BRANCH} past a change to .github/workflows, which the app may not make without the Workflows permission: give it that, or delete ${BRANCH} (its pull request closes) and run the bump again. ${error.message}`)
      })
    }
    else await call('POST', `/repos/${repo}/git/refs`, { ref: `refs/heads/${BRANCH}`, sha: commit.sha })
    const manifests = files.filter(f => posix.basename(f.path) === 'package.json').map(f => `\`${f.path}\``).join(', ')
    const entry = `- ${version} (https://github.com/liberation-data/desk/releases/tag/v${version}): ${manifests}, and the lock that records each.`
    if (pull) {
      current = await call('PATCH', `/repos/${repo}/pulls/${pull.number}`, { title: `Bump Desk to ${version}`, body: `${pull.body ?? ''}\n${entry}` })
      // The label was for the commit just replaced: the next sweep judges the new one.
      if (pull.labels?.some(l => l.name === FAILED_LABEL)) {
        await call('DELETE', `/repos/${repo}/issues/${pull.number}/labels/${FAILED_LABEL}`, undefined, true)
      }
      line = 'moved its bump pull request to this version'
    } else {
      current = await call('POST', `/repos/${repo}/pulls`, {
        title: `Bump Desk to ${version}`,
        head: BRANCH,
        base,
        body: [
          `Bumps ${DESK} to npm's latest. Desk's release keeps this one pull request: each release moves the branch \`${BRANCH}\` to ${base} with the new version, retitles it and adds a line below. It merges on its own (auto-merge, squash) once its required checks pass; if they fail, it stays open, labelled \`${FAILED_LABEL}\`, for this repository to fix.`,
          '',
          entry,
        ].join('\n'),
      })
      line = 'opened its bump pull request'
    }
  }
  // A rerun's pull request may hold a person's commit, and auto-merge off by their choice: it stays theirs.
  const merge = current === pull && !pull.auto_merge && !await unshared(pull)
    ? { on: false, text: "auto-merge left as it is: the pull request has commits the app didn't make" }
    : await autoMerge(call, current)
  line += `; ${merge.text}`
  line += await closeLeftovers(`Replaced by #${current.number}, the one pull request that bumps Desk here, moved to each release.`)
  return { line, warning: !merge.on }
}

/**
 * Looks at [repo]'s bump pull request, as [token], with [bot] the app's login: labels it desk-bump-failed once its head
 * has failed checks and is past the grace period, and takes the label off once it hasn't. What happened, in a line;
 * [fresh] when this sweep is the first to find it red.
 */
async function sweepRepository(repo, token, bot, now = Date.now()) {
  const { call, all } = github(token)
  const pulls = (await pullsFrom(all, repo, BRANCH, 'open')).filter(p => isOwn(p, repo, bot))
  const pull = pulls[0]
  if (!pull) return { line: 'no bump pull request open' }
  const sha = pull.head.sha
  const labelled = pull.labels?.some(l => l.name === FAILED_LABEL)
  const runs = await all(`/repos/${repo}/commits/${sha}/check-runs`, page => page.check_runs ?? [])
  const status = await call('GET', `/repos/${repo}/commits/${sha}/status?per_page=100`)
  const failed = runs.filter(r => r.status === 'completed' && RED_RUNS.includes(r.conclusion)).length
    + (status.statuses ?? []).filter(s => RED_STATUSES.includes(s.state)).length
  if (!failed) {
    if (!labelled) return { line: 'its bump pull request is green or still running' }
    await call('DELETE', `/repos/${repo}/issues/${pull.number}/labels/${FAILED_LABEL}`, undefined, true)
    return { line: `its bump pull request is no longer red: took ${FAILED_LABEL} off` }
  }
  if (labelled) return { line: `its bump pull request is still red, labelled ${FAILED_LABEL}`, red: true }
  const commit = await call('GET', `/repos/${repo}/git/commits/${sha}`)
  if (now - Date.parse(commit.committer?.date) < GRACE_MS) {
    return { line: `its bump pull request has failed checks on a head under ${GRACE_MS / 3_600_000} hours old: the next sweep looks again` }
  }
  // Labelled only if the head is still the one judged: a release that moved it meanwhile left a commit to be judged anew.
  if ((await call('GET', `/repos/${repo}/pulls/${pull.number}`)).head?.sha !== sha) return { line: 'its bump pull request moved during the sweep: the next sweep looks again' }
  await call('POST', `/repos/${repo}/issues/${pull.number}/labels`, { labels: [FAILED_LABEL] })
  return { line: `its bump pull request is red: labelled ${FAILED_LABEL}, to be fixed there`, red: true, fresh: true }
}

/** The permissions of a token for one repository: a bump writes its contents and pull requests; a sweep reads checks too. */
const BUMP_PERMISSIONS = { contents: 'write', pull_requests: 'write', metadata: 'read' }
const SWEEP_PERMISSIONS = { contents: 'read', pull_requests: 'write', checks: 'read', statuses: 'read', metadata: 'read' }

/**
 * Runs [each] on every repository the app is installed on, with a token for it alone with [permissions], and the app's
 * bot login: the report's results, each line naming its repository by number alone.
 */
async function forEachRepository(appId, key, permissions, each) {
  // Signed afresh for each request: one JWT lasts nine minutes, and a run through many repositories can take longer.
  const app = () => github(appJwt(appId, key))
  const bot = `${(await app().call('GET', '/app')).slug}[bot]`
  const results = []
  /** A line of the report: [label] for the repository, [text] with its [names] (its own, its owner's) put as the label. */
  const report = (label, names, result) =>
    results.push({ ...result, line: `${label}: ${names.filter(Boolean).reduce((said, name) => said.replaceAll(name, label), result.line)}` })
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
      report(owner, [login], { failed: true, line: String(error.message ?? error) })
      continue
    }
    for (const repo of repos) {
      const label = `repository ${results.length + 1}`
      console.log(`::add-mask::${repo.full_name}`)
      try {
        const scoped = await app().call('POST', `/app/installations/${installation.id}/access_tokens`, { repository_ids: [repo.id], permissions })
        console.log(`::add-mask::${scoped.token}`)
        report(label, [repo.full_name, login], await each(repo.full_name, scoped.token, bot))
      } catch (error) {
        report(label, [repo.full_name, login], { failed: true, line: String(error.message ?? error) })
      }
    }
  }
  return results
}

/** Writes [title] and [results] to the log and the run's summary, with an annotation for each that needs a look. */
function summarise(title, results) {
  const lines = results.length
    ? results.map(r => `- ${r.failed ? 'FAILED: ' : r.red ? 'RED: ' : r.warning ? 'NOTE: ' : ''}${r.line}`)
    : ['- No repository has the app installed.']
  const summary = [`### ${title}`, '', ...lines].join('\n')
  console.log(summary)
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${summary}\n`)
  for (const r of results) {
    if (r.failed || r.fresh) console.log(`::error::${r.line}`)
    else if (r.red || r.warning) console.log(`::warning::${r.line}`)
  }
}

async function main(args) {
  const sweep = args[0] === '--sweep'
  const version = args[0]
  if (!sweep && !VERSION.test(version ?? '')) {
    throw new Error('usage: bump-downstream.mjs <version>, a release version such as 0.64.0; or bump-downstream.mjs --sweep')
  }
  const appId = process.env.DESK_BUMP_APP_ID
  const key = process.env.DESK_BUMP_PRIVATE_KEY
  if (!appId || !key) throw new Error('DESK_BUMP_APP_ID and DESK_BUMP_PRIVATE_KEY must be set')
  if (sweep) {
    const results = await forEachRepository(appId, key, SWEEP_PERMISSIONS, sweepRepository)
    summarise('Desk bump pull requests downstream', results)
    // Red the first time a bump is found red, so it shows on the Actions tab once; the label keeps it in sight after.
    return results.some(r => r.failed || r.fresh) ? 1 : 0
  }
  const published = await publishedManifest(version)
  const latest = await latestVersion(version)
  if (latest !== version) {
    const said = `npm's latest is ${latest}, not ${version}: nothing to bump. ${latest}'s own run bumps to it.`
    console.log(`::notice::${said}`)
    if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Bump Desk to ${version} downstream\n\n${said}\n`)
    return 0
  }
  const results = await forEachRepository(appId, key, BUMP_PERMISSIONS, (repo, token, bot) => bumpRepository(repo, token, published, bot))
  summarise(`Bump Desk to ${version} downstream`, results)
  return results.some(r => r.failed) ? 1 : 0
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then(code => { process.exitCode = code }, error => {
    console.error(`::error::${error.message ?? error}`)
    process.exitCode = 1
  })
}
